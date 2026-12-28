// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInMemoryRepository } from '$lib/db/in-memory-repository';
import type { Repository } from '$lib/db/repository';
import { isAuditEntry, type AuditEntry } from '../domain/audit';

vi.mock('$lib/db/shelter', () => ({ getShelterCode: () => 'SH001' }));
vi.mock('$lib/stores/auth.svelte', () => ({ authStore: { user: { name: 'staff01' } } }));

import { createAuditedRepository, onAuditWriteError } from './audited-repository';

let memory: Repository;
const audits = (): Promise<AuditEntry[]> => memory.allByType('audit', isAuditEntry);

/** Makes the next `failures` writes of an audit entry fail, keeping the `_id` of each try. */
function failAuditPuts(failures: number): string[] {
	const tried: string[] = [];
	const put = memory.put.bind(memory);
	vi.spyOn(memory, 'put').mockImplementation(async (doc) => {
		if (doc._id.startsWith('audit:')) {
			tried.push(doc._id);
			if (tried.length <= failures) throw new Error('cannot connect');
		}
		return put(doc);
	});
	return tried;
}

const shelter = { _id: 'zone:A', type: 'zone', shelter_code: 'SH001', name: 'A' };

describe('createAuditedRepository', () => {
	beforeEach(() => {
		memory = createInMemoryRepository();
		onAuditWriteError(() => undefined);
	});
	afterEach(() => vi.restoreAllMocks());

	function audited() {
		return createAuditedRepository(memory, { types: ['zone'] });
	}

	it('logs a write of a listed type for the signed-in user', async () => {
		const repo = audited();
		const created = await repo.put(shelter);
		await repo.put({ ...created, name: 'B' });
		const entries = await audits();
		expect(entries.map((a) => [a.action, a.target_type, a.created_by])).toEqual([
			['created', 'zone', 'staff01'],
			['update', 'zone', 'staff01']
		]);
		expect(entries[1].changes).toEqual([{ field: 'name', from: 'A', to: 'B' }]);
	});

	it('leaves a type that is not listed unlogged', async () => {
		await audited().put({ _id: 'note:1', type: 'note', shelter_code: 'SH001' });
		expect(await audits()).toEqual([]);
	});

	it('retries a failed entry twice with the same _id and reports nothing when it lands', async () => {
		const report = vi.fn();
		onAuditWriteError(report);
		const tried = failAuditPuts(2);
		await audited().put(shelter);
		expect(tried).toHaveLength(3);
		expect(new Set(tried).size).toBe(1);
		expect(await audits()).toHaveLength(1);
		expect(report).not.toHaveBeenCalled();
	});

	it('reports once after three failed tries and still returns the saved data', async () => {
		const report = vi.fn();
		onAuditWriteError(report);
		const tried = failAuditPuts(3);
		const saved = await audited().put(shelter);
		expect(saved).toMatchObject({ _id: 'zone:A' });
		expect(await memory.get('zone:A')).not.toBeNull();
		expect(tried).toHaveLength(3);
		expect(await audits()).toEqual([]);
		expect(report).toHaveBeenCalledTimes(1);
	});

	describe('maskValuesOf', () => {
		const lookup = (mask: boolean | (() => Promise<boolean>)) =>
			vi.fn(typeof mask === 'function' ? mask : async () => mask);

		it('names each changed field without values when it answers true', async () => {
			const maskValuesOf = lookup(true);
			const repo = createAuditedRepository(memory, { types: ['zone'], maskValuesOf });
			const created = await repo.put(shelter);
			await repo.put({ ...created, name: 'B' });
			const [, update] = await audits();
			expect(update.changes).toEqual([{ field: 'name', masked: true }]);
			expect(maskValuesOf).toHaveBeenCalledWith(expect.objectContaining({ _id: 'zone:A' }));
		});

		it('keeps the values when it answers false', async () => {
			const repo = createAuditedRepository(memory, {
				types: ['zone'],
				maskValuesOf: lookup(false)
			});
			const created = await repo.put(shelter);
			await repo.put({ ...created, name: 'B' });
			const [, update] = await audits();
			expect(update.changes).toEqual([{ field: 'name', from: 'A', to: 'B' }]);
		});

		it('waits for an async answer', async () => {
			const maskValuesOf = lookup(async () => {
				await Promise.resolve();
				return true;
			});
			const repo = createAuditedRepository(memory, { types: ['zone'], maskValuesOf });
			const created = await repo.put(shelter);
			await repo.put({ ...created, name: 'B' });
			expect((await audits())[1].changes).toEqual([{ field: 'name', masked: true }]);
		});

		it('masks, saves and reports nothing when the lookup throws', async () => {
			const report = vi.fn();
			onAuditWriteError(report);
			const maskValuesOf = lookup(async () => {
				throw new Error('boom');
			});
			const repo = createAuditedRepository(memory, { types: ['zone'], maskValuesOf });
			const created = await repo.put(shelter);
			const saved = await repo.put({ ...created, name: 'B' });
			expect(saved).toMatchObject({ name: 'B' });
			expect(await memory.get('zone:A')).toMatchObject({ name: 'B' });
			expect((await audits())[1].changes).toEqual([{ field: 'name', masked: true }]);
			expect(report).not.toHaveBeenCalled();
		});
	});
});
