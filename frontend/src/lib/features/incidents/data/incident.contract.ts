import { beforeEach, describe, expect, it } from 'vitest';
import { homeStaff, HOME, type ContractAccount } from '$lib/testing/contract/accounts';
import { storedDoc } from '$lib/testing/contract/couch';
import { signIn } from '$lib/testing/contract/session';
import { incidentCreateSchema, type ShelterIncident } from '../domain/incident';
import { addIncidentNote, changeIncidentStatus } from '../domain/incident.operations';
import type { IncidentActor } from '../domain/incident.policy';
import { IncidentRemoteRepository } from './incident.remote';

const officer = homeStaff.security_officer;
const manager = homeStaff.shelter_manager;
const actor = ({ name, roles }: ContractAccount): IncidentActor => ({
	name,
	roles,
	shelterCode: HOME.code
});
const report = () =>
	incidentCreateSchema.parse({
		title: 'ทะเลาะเรื่องคิวอาหาร',
		location_detail: 'หน้าโรงอาหาร',
		category: 'dispute',
		severity: 'low',
		occurred_at: new Date().toISOString(),
		description: 'ไม่มีผู้บาดเจ็บ',
		complainant: { type: 'anonymous' },
		respondent: { status: 'none' }
	});

describe('incidents', () => {
	const repo = new IncidentRemoteRepository();

	beforeEach(() => signIn(officer));

	it('records an incident that others can list and that is stored as returned', async () => {
		const created = await repo.create(report(), actor(officer));
		expect(created.incident_no).toMatch(/^INC-\d{8}-\d{3}$/);
		expect(await storedDoc(HOME.db, created._id)).toEqual({ ...created, updated_by: officer.name });

		await signIn(manager);
		expect((await repo.list()).map((i) => i._id)).toContain(created._id);
	});

	it('numbers the day in order', async () => {
		const [first, second] = [
			await repo.create(report(), actor(officer)),
			await repo.create(report(), actor(officer))
		];
		const serial = (i: ShelterIncident) => Number(i.incident_no.split('-').at(-1));
		expect(serial(second)).toBe(serial(first) + 1);
	});

	it('keeps both notes when two people add one at the same time', async () => {
		const { _id } = await repo.create(report(), actor(officer));
		await Promise.all(
			['ก', 'ข'].map((text) => repo.update(_id, (c) => addIncidentNote(c, text, actor(officer))))
		);
		const stored = await storedDoc<ShelterIncident>(HOME.db, _id);
		expect(stored!.timeline.map((t) => t.details)).toEqual(expect.arrayContaining(['ก', 'ข']));
	});

	it('moves an incident through its statuses across accounts', async () => {
		const { _id } = await repo.create(report(), actor(officer));
		await signIn(manager);
		await repo.update(_id, (c) =>
			changeIncidentStatus(c, 'action_in_progress', 'รับเรื่อง', actor(manager))
		);
		expect(await storedDoc(HOME.db, _id)).toMatchObject({
			current_status: 'action_in_progress',
			created_by: officer.name,
			updated_by: manager.name
		});
	});
});
