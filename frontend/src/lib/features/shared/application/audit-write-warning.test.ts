// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createInMemoryRepository } from '$lib/db/in-memory-repository';

vi.mock('$lib/db/shelter', () => ({ getShelterCode: () => 'SH001' }));
vi.mock('$lib/stores/auth.svelte', () => ({ authStore: { user: { name: 'staff01' } } }));
vi.mock('svelte-sonner', () => ({ toast: { warning: vi.fn() } }));

import { toast } from 'svelte-sonner';
// The browser entry registers the warning itself: importing it is all a feature does.
import { createAuditedRepository } from '../client';

describe('audit write warning', () => {
	beforeEach(() => {
		vi.mocked(toast.warning).mockClear();
		vi.spyOn(console, 'error').mockImplementation(() => undefined);
	});

	it('warns staff in Thai, under one toast id, when an entry still fails after its retries', async () => {
		const memory = createInMemoryRepository();
		const put = memory.put.bind(memory);
		vi.spyOn(memory, 'put').mockImplementation(async (doc) => {
			if (doc._id.startsWith('audit:')) throw new Error('cannot connect');
			return put(doc);
		});
		const repo = createAuditedRepository(memory, { types: ['zone'] });

		await repo.put({ _id: 'zone:A', type: 'zone', shelter_code: 'SH001' });
		await repo.put({ _id: 'zone:B', type: 'zone', shelter_code: 'SH001' });

		expect(await memory.get('zone:A')).not.toBeNull();
		expect(toast.warning).toHaveBeenCalledTimes(2);
		expect(vi.mocked(toast.warning).mock.calls[0][0]).toContain('บันทึกประวัติการแก้ไขไม่สำเร็จ');
		expect(vi.mocked(toast.warning).mock.calls[0][1]).toEqual({ id: 'audit-write-warning' });
		expect(console.error).toHaveBeenCalled();
	});
});
