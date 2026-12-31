import { beforeEach, describe, expect, it } from 'vitest';
import type { AuthorContext } from '$lib/db/model';
import { createRemoteRepository } from '$lib/db/repository';
import { mintConsentStamp } from '$lib/features/consent/server';
import type { AuditEntry } from '$lib/features/shared';
import { homeStaff, HOME } from '$lib/testing/contract/accounts';
import { storedDoc } from '$lib/testing/contract/couch';
import { randomName, randomPhone } from '$lib/testing/contract/fixtures';
import { signIn } from '$lib/testing/contract/session';
import type { Evacuee, EvacueeInput } from '../domain/people';
import { PeopleRemoteRepository } from './people.remote';

const staff = homeStaff.registration_staff;
const ctx: AuthorContext = { shelterCode: HOME.code, createdBy: staff.name };

/** A name no other case uses, so a search meets only its own people. */
const person = (over: Partial<EvacueeInput> = {}): EvacueeInput => ({
	first_name: randomName(),
	last_name: 'ใจดี',
	gender: 'male',
	phone: '0812345678',
	...over
});

const auditOf = async (targetId: string) =>
	(
		await createRemoteRepository(HOME.db).find<AuditEntry>({
			selector: { type: 'audit', target_id: targetId },
			limit: 100
		})
	).sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));

const stored = (id: string) => storedDoc<Evacuee>(HOME.db, id);

describe('people', () => {
	const repo = new PeopleRemoteRepository(HOME.db);

	beforeEach(() => signIn(staff));

	it('registers a person, checks them in and out, and keeps the history', async () => {
		const registered = await repo.createEvacuee(person(), ctx);
		expect(await stored(registered._id)).toEqual({ ...registered, updated_by: staff.name });

		await repo.checkInEvacuee(registered, ctx, 'A1');
		expect((await stored(registered._id))!.current_stay).toMatchObject({
			status: 'active',
			zone: 'A1'
		});

		// The page still holds the first revision: check-out reads the latest one itself.
		await repo.checkOutEvacuee(registered, ctx, { reason: 'กลับบ้าน' });
		expect((await stored(registered._id))!.current_stay.status).toBe('checked_out');

		const movements = await repo.listMovementsByEvacuee(registered._id);
		expect(movements.map((m) => m.action).sort()).toEqual(['check_in', 'check_out']);
		expect((await auditOf(registered._id)).map((a) => a.event)).toEqual([
			'evacuee.created',
			'evacuee.status_changed',
			'evacuee.status_changed'
		]);
	});

	it('finds a person by the start of the name or phone, page by page', async () => {
		const key = randomName();
		const phone = randomPhone();
		const people = await Promise.all(
			[1, 2, 3].map((n) => repo.createEvacuee(person({ first_name: `${key}${n}`, phone }), ctx))
		);
		const ids = people.map((p) => p._id).sort();

		const seen: string[] = [];
		let cursor = null;
		do {
			const page = await repo.searchEvacueesPage(key, { pageSize: 2, cursor });
			seen.push(...page.items.map((p) => p._id));
			cursor = page.nextCursor;
		} while (cursor);
		expect(seen.sort()).toEqual(ids);

		const byPhone = await repo.searchEvacueesPage(phone);
		expect(byPhone.items.map((p) => p._id).sort()).toEqual(ids);
		expect((await repo.searchEvacueesPage(`${key}4`)).items).toEqual([]);
	});

	it('keeps health values out of the audit log without consent, and records them with it', async () => {
		const edit = async (health: boolean) => {
			const evacuee = await repo.createEvacuee(person(), ctx);
			const consent = {
				mode: 'full',
				health,
				...mintConsentStamp(),
				given_by: 'self',
				giver_evacuee_id: null,
				recorded_verbally_by: null,
				channel: 'staff'
			};
			await createRemoteRepository(HOME.db).put({ ...evacuee, consent });
			const medical = await repo.createMedical(
				{
					evacuee_id: evacuee._id,
					conditions: ['asthma'],
					medications: [],
					allergies: [],
					track: 'normal'
				},
				ctx
			);
			await repo.updateMedical({ ...medical, conditions: ['asthma', 'diabetes'] });
			return (await auditOf(medical._id)).at(-1);
		};

		const masked = await edit(false);
		expect(masked!.changes).toEqual([{ field: 'conditions', masked: true }]);
		expect(JSON.stringify(masked)).not.toContain('diabetes');
		expect((await edit(true))!.changes).toEqual([
			{ field: 'conditions', from: ['asthma'], to: ['asthma', 'diabetes'] }
		]);
	});

	it('hides a person from the relatives search and records who did it', async () => {
		const evacuee = await repo.createEvacuee(person(), ctx);
		const hidden = await repo.setSearchVisibility(evacuee._id, false, ctx);
		expect(await stored(evacuee._id)).toMatchObject({
			_rev: hidden!._rev,
			privacy: { search_excluded: true }
		});
		expect((await auditOf(evacuee._id)).at(-1)).toMatchObject({
			action: 'privacy_change',
			created_by: staff.name
		});
	});

	it('undoes a registration whose screening cannot be saved', async () => {
		const input = person();
		await expect(
			repo.createEvacueeWithScreening(input, { track: 'not-a-track' as never }, ctx)
		).rejects.toThrow();
		expect(await repo.searchEvacuees(input.first_name!)).toEqual([]);
	});

	it('lets only one of two desks assign the zone of an arriving person', async () => {
		const evacuee = await repo.createEvacuee(person(), ctx);
		const outcomes = await Promise.allSettled(
			['A1', 'B2'].map((zone) => repo.checkInEvacuee(evacuee, ctx, zone))
		);
		const [won, ...others] = outcomes.filter((o) => o.status === 'fulfilled');
		expect(others).toEqual([]);
		expect((await stored(evacuee._id))!.current_stay.zone).toBe(won.value.current_stay.zone);
	});
});
