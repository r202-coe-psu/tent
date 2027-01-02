import { beforeEach, describe, expect, it } from 'vitest';
import { HOME, INCIDENT_ACCOUNTS } from '$lib/testing/contract/accounts';
import { arrangeDoc, storedDoc } from '$lib/testing/contract/couch';
import { appFetch, CONTRACT_API_URL, signIn } from '$lib/testing/contract/session';
import { INCIDENT_CASES, type PermissionAction } from '$lib/testing/incident-cases';
import { CannotConnectError } from '$lib/utils/errors';
import { incidentCreateSchema, type ShelterIncident } from '../domain/incident';
import { createIncident, type IncidentAction } from '../domain/incident.operations';
import type { IncidentActor } from '../domain/incident.policy';
import { incidentRepository } from './incident.adapter';
import { IncidentApiRepository } from './incident.api';
import type { IncidentRepository } from './incident.repository';

const { permissions, create, actions } = INCIDENT_CASES;
const ISO_UTC = expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);

const actor = (name: string): IncidentActor => ({
	name,
	roles: INCIDENT_ACCOUNTS.find((account) => account.name === name)!.roles,
	shelterCode: HOME.code
});
/** Sign in as this account and act as it. */
async function as(name: string): Promise<IncidentActor> {
	const who = actor(name);
	await signIn(who);
	return who;
}
const report = (input = {}) => incidentCreateSchema.parse({ ...create.base, ...input });
const asAction = ({ action, ...fields }: Record<string, unknown>) =>
	({ kind: action, ...fields }) as IncidentAction;

/** An incident that is already there, whatever the rules say about how it got there. */
const arrange = (state: Partial<ShelterIncident> = {}) =>
	arrangeDoc<ShelterIncident>(HOME.db, {
		...createIncident(report(), actor('inc_officer'), 'INC-20200101-001'),
		...actions.base,
		...state
	});
const stored = (id: string) => storedDoc<ShelterIncident>(HOME.db, id);

/**
 * One path per run, as in a deployment: a service that has `incidents` in FastAPI does not take
 * their documents through `/api/couch` (FR-25).
 */
const [path, repo]: [string, IncidentRepository] = CONTRACT_API_URL
	? ['FastAPI', new IncidentApiRepository(HOME.code, appFetch)]
	: ['CouchDB', incidentRepository('legacy', HOME.code)];

describe(`incidents through ${path}`, () => {
	let officer: IncidentActor;

	beforeEach(async () => {
		officer = await as('inc_officer');
	});

	it.each(create.accepted)('stores a new incident as returned: $input', async (row) => {
		const created = await repo.create(report(row.input), officer);

		expect(await stored(created._id)).toEqual(created);
		expect(created).toEqual({
			...create.accepted[0].stored,
			...row.stored,
			_id: expect.stringMatching(/^shelter_incident:[0-9A-HJKMNP-TV-Z]{26}$/),
			_rev: expect.stringMatching(/^1-/),
			type: 'shelter_incident',
			schema_v: 1,
			shelter_code: HOME.code,
			incident_no: expect.stringMatching(/^INC-\d{8}-\d{3}$/),
			reported_by: officer.name,
			assigned_to: officer.name,
			created_by: officer.name,
			updated_by: officer.name,
			created_at: ISO_UTC,
			updated_at: created.created_at
		});
	});

	it('lists it for others and finds it by id', async () => {
		const created = await repo.create(report(), officer);

		await as('inc_manager');
		expect(await repo.list()).toContainEqual(created);
		expect(await repo.get(created._id)).toEqual(created);
	});

	it('numbers the day in order', async () => {
		const first = await repo.create(report(), officer);
		const second = await repo.create(report(), officer);

		const serial = (i: ShelterIncident) => Number(i.incident_no.split('-').at(-1));
		expect(serial(second)).toBe(serial(first) + 1);
	});

	it.each(actions.accepted)('$action', async ({ by, state, action, entry, changes }) => {
		const before = await arrange(state);
		const who = await as(by ?? 'inc_officer');

		const after = await repo.act(before._id, asAction(action), who);

		expect(await stored(before._id)).toEqual(after);
		expect(after).toEqual({
			...before,
			...changes,
			_rev: expect.stringMatching(/^2-/),
			updated_by: who.name,
			updated_at: after.timeline[0].timestamp,
			timeline: [{ timestamp: ISO_UTC, actor_id: who.name, ...entry }]
		});
	});

	it.each(actions.refused)('$action is refused: $message', async (row) => {
		const before = await arrange(row.state);
		const who = await as(row.by ?? 'inc_officer');

		await expect(repo.act(before._id, asAction(row.action), who)).rejects.toThrow(row.message);
		expect(await stored(before._id)).toEqual(before);
	});

	it('keeps both notes when two people add one at the same time', async () => {
		const { _id } = await repo.create(report(), officer);
		await Promise.all(
			['ก', 'ข'].map((text) => repo.act(_id, { kind: 'note', note: text }, officer))
		);
		const notes = (await stored(_id))!.timeline.map((entry) => entry.details);
		expect(notes.toSorted()).toEqual(['ก', 'ข']);
	});

	it('has no incident under an id nobody used', async () => {
		const id = `shelter_incident:${'0'.repeat(26)}`;

		expect(await repo.get(id)).toBeNull();
		await expect(repo.act(id, { kind: 'note', note: 'ก' }, officer)).rejects.toThrow(
			'ไม่พบบันทึกเหตุการณ์นี้'
		);
	});

	describe.each(permissions.accounts)('$name', (row) => {
		const ACTIONS: Record<PermissionAction, IncidentAction> = {
			note: { kind: 'note', note: 'ก' },
			status: { kind: 'status', to: 'action_in_progress', note: 'ก' },
			cancel: { kind: 'status', to: 'cancelled', note: 'ก' },
			reassign: { kind: 'reassign', to: 'somebody', note: 'ก' },
			identify: {
				kind: 'identify',
				respondent: { status: 'known_external', name_or_detail: 'ก' },
				note: 'ก'
			}
		};

		/** Whether it went through. A server that cannot be reached is no refusal. */
		const allowed = (attempt: Promise<unknown>) =>
			attempt.then(
				() => true,
				(error) => {
					expect(error).not.toBeInstanceOf(CannotConnectError);
					expect(error).not.toBeInstanceOf(TypeError);
					return false;
				}
			);

		// CouchDB lets everyone of the shelter read, FastAPI only incident staff (CR-155 IL-P1).
		const reads = CONTRACT_API_URL ? row.create : row.read;

		it(`may ${reads ? '' : 'not '}read and ${row.create ? '' : 'not '}create`, async () => {
			const { _id } = await arrange();
			const who = await as(row.name);

			expect(await allowed(repo.list())).toBe(reads);
			expect(await allowed(repo.get(_id))).toBe(reads);
			expect(await allowed(repo.create(report(), who))).toBe(row.create);
		});

		it.each(['own', 'other'] as const)('acts within its rights (%s incident)', async (whose) => {
			const who = await as(row.name);
			const done: string[] = [];
			for (const [name, action] of Object.entries(ACTIONS)) {
				const assignee = whose === 'own' ? row.name : 'somebody_else';
				const before = await arrange({ assigned_to: assignee });
				const went = await allowed(repo.act(before._id, action, who));
				expect((await stored(before._id))!._rev !== before._rev, name).toBe(went);
				if (went) done.push(name);
			}
			expect(done).toEqual(row[whose]);
		});
	});
});
