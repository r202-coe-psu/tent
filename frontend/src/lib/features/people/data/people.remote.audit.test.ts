// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createInMemoryRepository } from '$lib/db/in-memory-repository';
import { isAuditEntry, type AuditEntry } from '$lib/features/shared';

let memoryRepo = createInMemoryRepository();

vi.mock('$lib/db/shelter', () => ({
	getShelterCode: () => 'SH001',
	getShelterDb: () => 'shelter_sh001'
}));
vi.mock('$lib/stores/auth.svelte', () => ({ authStore: { user: { name: 'staff01' } } }));
vi.mock('$lib/db/repository', async (importOriginal) => {
	const actual = await importOriginal<typeof import('$lib/db/repository')>();
	return { ...actual, createRemoteRepository: () => memoryRepo };
});
vi.mock('svelte-sonner', () => ({ toast: { warning: vi.fn() } }));

import { toast } from 'svelte-sonner';
import { PeopleRemoteRepository } from './people.remote';
import { onAuditWriteError, warnAuditWriteFailed } from '$lib/features/shared/client';
import type { Evacuee, EvacueeInput } from '../domain/people';

const ctx = { shelterCode: 'SH001', createdBy: 'form-ctx' };
const evInput = (over: Partial<EvacueeInput> = {}): EvacueeInput => ({
	first_name: 'Somchai',
	last_name: 'Jaidee',
	gender: 'male',
	phone: '0812345678',
	...over
});

const audits = (): Promise<AuditEntry[]> => memoryRepo.allByType('audit', isAuditEntry);
const browserAudits = async () => (await audits()).filter((a) => a.source === 'browser');

describe('people repository audit log (#1693)', () => {
	let repo: PeopleRemoteRepository;
	/** Audit entries written by `run`, leaving out what the seed wrote. */
	async function auditsOf(run: () => Promise<unknown>): Promise<AuditEntry[]> {
		const before = new Set((await audits()).map((a) => a._id));
		await run();
		return (await audits()).filter((a) => !before.has(a._id));
	}

	beforeEach(() => {
		memoryRepo = createInMemoryRepository();
		repo = new PeopleRemoteRepository('shelter_sh001');
		vi.mocked(toast.warning).mockClear();
	});

	it('records a new evacuee and their medical record without field values', async () => {
		const ev = await repo.createEvacuee(evInput({ medical_conditions: ['diabetes'] }), ctx);

		const entries = await browserAudits();
		expect(entries).toHaveLength(2);
		const evacuee = entries.find((a) => a.target_type === 'evacuee');
		expect(evacuee).toMatchObject({
			schema_v: 2,
			action: 'created',
			event: 'evacuee.created',
			target_id: ev._id,
			created_by: 'staff01',
			shelter_code: 'SH001'
		});
		expect(evacuee).not.toHaveProperty('changes');
		expect(entries.find((a) => a.target_type === 'medical')).toMatchObject({
			action: 'created',
			event: 'medical.created',
			context: { evacuee_id: ev._id }
		});
	});

	it('records a changed evacuee field with its old and new value', async () => {
		const ev = await repo.createEvacuee(evInput(), ctx);
		const [entry, ...rest] = await auditsOf(() =>
			repo.patchEvacuee(ev._id, { first_name: 'Somsak' })
		);
		expect(rest).toEqual([]);
		expect(entry).toMatchObject({
			action: 'update',
			event: 'evacuee.updated'
		});
		expect(entry.changes).toEqual([{ field: 'first_name', from: ev.first_name, to: 'Somsak' }]);
	});

	it('writes nothing when the save changed no field', async () => {
		const ev = await repo.createEvacuee(evInput(), ctx);
		expect(await auditsOf(() => repo.updateEvacuee(ev))).toEqual([]);
	});

	it('records a stay status change as status_change', async () => {
		const ev = await repo.createEvacuee(evInput(), ctx);
		const entries = await auditsOf(() => repo.promoteReportIn(ev._id));
		expect(entries).toHaveLength(1);
		expect(entries[0]).toMatchObject({
			action: 'status_change',
			event: 'evacuee.status_changed',
			target_id: ev._id
		});
		expect(entries[0].changes?.map((c) => c.field)).toContain('current_stay');
	});

	/** Sets the evacuee's `consent` straight in the store, leaving no audit entry. */
	async function setConsent(evacueeId: string, consent: unknown): Promise<void> {
		const stored = await memoryRepo.get<Record<string, unknown> & { _id: string }>(evacueeId);
		await memoryRepo.put({ ...stored!, consent });
	}

	it('records medical update and delete against the evacuee', async () => {
		const ev = await repo.createEvacuee(evInput(), ctx);
		await setConsent(ev._id, { health: true });
		const medical = await repo.createMedical({ evacuee_id: ev._id, conditions: ['a'] }, ctx);
		const [updated] = await auditsOf(() => repo.patchMedical(medical._id, { conditions: ['b'] }));
		expect(updated).toMatchObject({
			action: 'update',
			event: 'medical.updated',
			context: { evacuee_id: ev._id },
			changes: [{ field: 'conditions', from: ['a'], to: ['b'] }]
		});
		const [deleted] = await auditsOf(() => repo.deleteMedical(medical._id));
		expect(deleted).toMatchObject({
			action: 'delete',
			event: 'medical.deleted',
			target_id: medical._id,
			context: { evacuee_id: ev._id }
		});
	});

	describe('medical values follow the evacuee health consent', () => {
		async function patchedMedical(consent: unknown) {
			const ev = await repo.createEvacuee(evInput(), ctx);
			if (consent !== undefined) await setConsent(ev._id, consent);
			const medical = await repo.createMedical({ evacuee_id: ev._id, conditions: ['a'] }, ctx);
			const [entry] = await auditsOf(() => repo.patchMedical(medical._id, { conditions: ['b'] }));
			return entry;
		}

		it('records the values with health consent', async () => {
			const entry = await patchedMedical({ health: true });
			expect(entry.changes).toEqual([{ field: 'conditions', from: ['a'], to: ['b'] }]);
		});

		it.each([
			['health consent is refused', { health: false }],
			['the consent has no health answer', {}],
			['the consent is null', null],
			['the evacuee has no consent (legacy)', undefined]
		])('names the field only when %s', async (_name, consent) => {
			const entry = await patchedMedical(consent);
			expect(entry).toMatchObject({ event: 'medical.updated' });
			expect(entry.changes).toEqual([{ field: 'conditions', masked: true }]);
		});

		it('names the field only when the evacuee cannot be read, and still saves', async () => {
			const ev = await repo.createEvacuee(evInput(), ctx);
			await setConsent(ev._id, { health: true });
			const medical = await repo.createMedical({ evacuee_id: ev._id, conditions: ['a'] }, ctx);
			const get = memoryRepo.get.bind(memoryRepo);
			vi.spyOn(memoryRepo, 'get').mockImplementation(async (id) => {
				if (id === ev._id) throw new Error('unreachable');
				return get(id);
			});
			const [entry] = await auditsOf(() => repo.patchMedical(medical._id, { conditions: ['b'] }));
			expect(entry.changes).toEqual([{ field: 'conditions', masked: true }]);
			expect(
				await memoryRepo.get<{ _id: string; conditions: string[] }>(medical._id)
			).toMatchObject({
				conditions: ['b']
			});
		});

		it('keeps the values of an evacuee change whatever the consent', async () => {
			const ev = await repo.createEvacuee(evInput(), ctx);
			const [entry] = await auditsOf(() => repo.patchEvacuee(ev._id, { first_name: 'Somsak' }));
			expect(entry.changes).toEqual([{ field: 'first_name', from: 'Somchai', to: 'Somsak' }]);
		});
	});

	describe('household edits (CR-112 A1-11)', () => {
		const family = (over = {}) =>
			repo.createHousehold(
				{ label: 'ครอบครัว', head_evacuee_id: null, status: 'pre_registered', ...over },
				ctx
			);
		const ofHousehold = (entries: AuditEntry[]) =>
			entries.filter((a) => a.target_type === 'household');

		it('records a new family without field values', async () => {
			const entries = await auditsOf(() => family());
			expect(entries).toHaveLength(1);
			expect(entries[0]).toMatchObject({ action: 'created', event: 'household.created' });
			expect(entries[0]).not.toHaveProperty('changes');
		});

		it('records an edited field with its old and new value', async () => {
			const hh = await family({ address_no: '1' });
			await repo.createEvacuee(evInput({ household_id: hh._id }), ctx);
			const entries = await auditsOf(() => repo.patchHousehold(hh._id, { address_no: '2' }));
			expect(entries).toHaveLength(1);
			expect(entries[0]).toMatchObject({
				action: 'update',
				event: 'household.updated',
				target_id: hh._id,
				created_by: 'staff01',
				source: 'browser',
				changes: [{ field: 'address_no', from: '1', to: '2' }]
			});
		});

		it('records the status a family gets from its members as status_change', async () => {
			const hh = await family();
			const ev = await repo.createEvacuee(evInput({ household_id: hh._id }), ctx);
			const entries = ofHousehold(await auditsOf(() => repo.promoteReportIn(ev._id)));
			expect(entries).toHaveLength(1);
			expect(entries[0]).toMatchObject({
				action: 'status_change',
				event: 'household.status_changed'
			});
			expect(entries[0].changes).toContainEqual({
				field: 'status',
				from: 'pre_registered',
				to: 'arriving'
			});
		});

		it('records a merge on both families', async () => {
			const [source, target] = [await family(), await family()];
			await repo.createEvacuee(evInput({ household_id: source._id }), ctx);
			const entries = ofHousehold(
				await auditsOf(() => repo.mergeHouseholds(source._id, target._id, ctx))
			);
			expect(entries.find((a) => a.target_id === source._id)?.changes).toContainEqual({
				field: 'status',
				from: 'pre_registered',
				to: 'merged'
			});
		});

		it('does not say the family was cancelled when someone had already checked out', async () => {
			const hh = await family();
			const left = await repo.createEvacuee(evInput({ household_id: hh._id }), ctx);
			await memoryRepo.put({
				...(await repo.getEvacuee(left._id))!,
				current_stay: { ...left.current_stay, status: 'checked_out' as const }
			});
			await repo.createEvacuee(evInput({ household_id: hh._id }), ctx);
			const entries = ofHousehold(await auditsOf(() => repo.cancelPreRegistration(hh._id, ctx)));
			expect(entries).toHaveLength(1);
			expect(entries[0]).toMatchObject({
				reason: 'ยกเลิกสมาชิกที่ลงทะเบียนล่วงหน้า',
				context: { next_status: 'checked_out' }
			});
		});

		it('keeps the single existing entry when the last person cancels', async () => {
			const hh = await family();
			const ev = await repo.createEvacuee(evInput({ household_id: hh._id }), ctx);
			const entries = ofHousehold(
				await auditsOf(() => repo.cancelEvacueePreRegistration(ev._id, ctx))
			);
			expect(entries.map((a) => a.action)).toEqual(['other']);
		});
	});

	it('records each member cancelled with a household', async () => {
		const hh = await repo.createHousehold(
			{ label: 'ครอบครัว', head_evacuee_id: null, status: 'pre_registered' },
			ctx
		);
		const ev = await repo.createEvacuee(evInput({ household_id: hh._id }), ctx);
		const entries = await auditsOf(() => repo.cancelPreRegistration(hh._id, ctx));
		expect(entries.map((a) => [a.target_id, a.action])).toEqual(
			expect.arrayContaining([
				[ev._id, 'status_change'],
				[hh._id, 'other']
			])
		);
		expect(entries).toHaveLength(2);
	});

	it('keeps the existing single entry when one pre-registration is cancelled', async () => {
		const ev = await repo.createEvacuee(evInput(), ctx);
		const entries = await auditsOf(() => repo.cancelEvacueePreRegistration(ev._id, ctx));
		expect(entries).toHaveLength(1);
		expect(entries[0]).toMatchObject({ action: 'other', target_id: ev._id });
	});

	it('records evacuees that landed in a bulk write which then failed', async () => {
		const original = memoryRepo.bulkDocs.bind(memoryRepo);
		vi.spyOn(memoryRepo, 'bulkDocs').mockImplementation(async (docs) => {
			await original(docs.slice(0, 1));
			throw new Error('bulkDocs: 1 doc(s) failed');
		});
		const audited = (repo as unknown as { repo: typeof memoryRepo }).repo;
		const at = '2026-12-15T00:00:00.000Z';
		const doc = (id: string) => ({ _id: `evacuee:${id}`, type: 'evacuee', updated_at: at });
		await expect(audited.bulkDocs([doc('A'), doc('B')])).rejects.toThrow('bulkDocs');
		expect((await browserAudits()).map((a) => a.target_id)).toEqual(['evacuee:A']);
	});

	const audited = () => (repo as unknown as { repo: typeof memoryRepo }).repo;

	it('saves and records a doc that still holds reactive proxies', async () => {
		const ev = await repo.createEvacuee(evInput(), ctx);
		// structuredClone refuses a Proxy, which is what a component's `$state` hands over.
		const special_needs = new Proxy(['wheelchair'], {});
		const [entry] = await auditsOf(() => repo.updateEvacuee({ ...ev, special_needs }));
		expect(entry.changes).toContainEqual({
			field: 'special_needs',
			from: ev.special_needs ?? null,
			to: ['wheelchair']
		});
		expect((await memoryRepo.get<Evacuee>(ev._id))?.special_needs).toEqual(['wheelchair']);
	});

	it('records a save that landed although its answer was lost', async () => {
		const ev = await repo.createEvacuee(evInput(), ctx);
		const put = memoryRepo.put.bind(memoryRepo);
		vi.spyOn(memoryRepo, 'put').mockImplementation(async (doc) => {
			const saved = await put(doc);
			if (doc._id === ev._id) throw new Error('409 after a retry');
			return saved;
		});
		const entries = await auditsOf(() =>
			repo.updateEvacuee({ ...ev, first_name: 'Somsak' }).catch(() => undefined)
		);
		expect(entries.map((a) => a.target_id)).toEqual([ev._id]);
	});

	it('records bulk docs that a retried request reports as conflicts', async () => {
		const bulk = memoryRepo.bulkDocs.bind(memoryRepo);
		vi.spyOn(memoryRepo, 'bulkDocs').mockImplementation(async (docs) => {
			await bulk(docs.slice(0, 1));
			return docs;
		});
		const doc = (id: string, at: string) => ({
			_id: `evacuee:${id}`,
			type: 'evacuee',
			updated_at: at
		});
		await audited().bulkDocs([doc('A', 't1'), doc('B', 't1')]);
		expect((await browserAudits()).map((a) => a.target_id)).toEqual(['evacuee:A']);
	});

	it('warns when it cannot tell whether a bulk doc was stored', async () => {
		onAuditWriteError(warnAuditWriteFailed);
		vi.spyOn(memoryRepo, 'bulkDocs').mockImplementation(async (docs) => docs);
		vi.spyOn(memoryRepo, 'get').mockRejectedValue(new Error('offline'));
		await audited().bulkDocs([{ _id: 'evacuee:A', type: 'evacuee', updated_at: 't1' }]);
		expect(toast.warning).toHaveBeenCalledTimes(1);
	});

	it('keeps the saved data and warns once when the log cannot be written', async () => {
		onAuditWriteError(warnAuditWriteFailed);
		const ev = await repo.createEvacuee(evInput(), ctx);
		const put = memoryRepo.put.bind(memoryRepo);
		vi.spyOn(memoryRepo, 'put').mockImplementation(async (doc) => {
			if (doc._id.startsWith('audit:')) throw new Error('cannot connect');
			return put(doc);
		});
		await repo.patchEvacuee(ev._id, { first_name: 'Somsak' });
		expect((await memoryRepo.get<Evacuee>(ev._id))?.first_name).toBe('Somsak');
		expect(toast.warning).toHaveBeenCalledTimes(1);
	});
});
