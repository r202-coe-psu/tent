// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { QueryClient } from '@tanstack/svelte-query';
import type { DeletedShelterSummary } from '../data/shelters.api';
import Harness from './__fixtures__/deleted-shelter-list-harness.svelte';

vi.mock('$lib/features/master-data', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/features/master-data')>()),
	useMasterData: () => ({ data: { items: [] } })
}));

const shelter: DeletedShelterSummary = {
	code: 'SH002',
	name: 'ศูนย์อพยพหาดใหญ่',
	site_kind: 'evacuation_center',
	operation_status: 'closed',
	is_external: false,
	capacity: null,
	province: 'สงขลา',
	district: 'หาดใหญ่',
	deleted_at: '2026-12-15T18:21:00.000Z',
	deleted_by: 'admin',
	deleted_by_name: 'admin'
};

let instance: ReturnType<typeof mount> | null = null;
let client: QueryClient;

afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	client.clear();
	document.body.innerHTML = '';
});

async function render() {
	const onopen = vi.fn();
	const onrestore = vi.fn();
	const onharddelete = vi.fn();
	client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	instance = mount(Harness, {
		target: document.body,
		props: { client, shelters: [shelter], onopen, onrestore, onharddelete }
	});
	flushSync();
	await tick();
	return { onopen, onrestore, onharddelete };
}

describe('DeletedShelterList — row actions (CR-277 FR-20, lead review on #1719)', () => {
	it('shows "ดูรายละเอียด" so users know the row opens the view page', async () => {
		const { onopen, onrestore } = await render();
		const view = document.body.querySelector<HTMLButtonElement>(
			'[data-testid="view-deleted-SH002"]'
		)!;

		expect(view.textContent).toContain('ดูรายละเอียด');
		view.click();

		// Opened once: the button does not also bubble to the row's own click.
		expect(onopen).toHaveBeenCalledTimes(1);
		expect(onopen).toHaveBeenCalledWith(shelter);
		expect(onrestore).not.toHaveBeenCalled();
	});

	it('keeps restore beside it, without opening the view', async () => {
		const { onopen, onrestore } = await render();
		const restore = [...document.body.querySelectorAll('button')].find((b) =>
			b.textContent?.includes('กู้คืน')
		)!;

		restore.click();

		expect(onrestore).toHaveBeenCalledWith(shelter);
		expect(onopen).not.toHaveBeenCalled();
	});

	it('offers "ลบถาวร" per row, without opening the view (FR-20)', async () => {
		const { onopen, onrestore, onharddelete } = await render();
		const hardDelete = document.body.querySelector<HTMLButtonElement>(
			'[data-testid="hard-delete-SH002"]'
		)!;

		expect(hardDelete.textContent).toContain('ลบถาวร');
		hardDelete.click();

		expect(onharddelete).toHaveBeenCalledWith(shelter);
		expect(onopen).not.toHaveBeenCalled();
		expect(onrestore).not.toHaveBeenCalled();
	});
});
