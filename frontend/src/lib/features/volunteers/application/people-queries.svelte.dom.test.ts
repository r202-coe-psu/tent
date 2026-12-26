// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { QueryClient } from '@tanstack/svelte-query';
import type { PeopleCounts } from '../domain/volunteer-people';
import type { PeoplePageInput } from './people-queries.svelte';

const data = vi.hoisted(() => ({
	readPeopleCounts: vi.fn(),
	readPeoplePageIds: vi.fn(),
	readPeopleGroupIds: vi.fn(),
	findPeopleIds: vi.fn(),
	readPeopleRows: vi.fn(),
	PEOPLE_READ_CAP: 20_000
}));
vi.mock('../data/volunteer-people.remote', () => data);
vi.mock('./queries', () => ({ volunteerKeys: { volunteersAll: () => ['v', 'SH001'] } }));

import Harness from '../ui/__fixtures__/query-provider-harness.svelte';
import Probe from '../ui/__fixtures__/people-page-probe.svelte';

const counts: PeopleCounts = {
	all: 34,
	pending: 12,
	ready: 22,
	'pending:identity': 9,
	'pending:skill': 4
};
const ids = (from: number, to: number) =>
	Array.from({ length: to - from + 1 }, (_, i) => `volunteer:${from + i}`);

type Page = ReturnType<(typeof import('./people-queries.svelte'))['usePeoplePage']>;
let instance: ReturnType<typeof mount> | null = null;
let client: QueryClient;

async function settle() {
	for (let i = 0; i < 5; i++) {
		await new Promise((resolve) => setTimeout(resolve, 5));
		flushSync();
	}
}
async function start(input: Partial<PeoplePageInput>) {
	const state = $state({
		input: { group: 'all', docFilter: {}, idFilters: [], page: 1, scope: 's', ...input }
	}) as { input: PeoplePageInput };
	let page!: Page;
	instance = mount(Harness, {
		target: document.body,
		props: {
			client,
			component: Probe as never,
			subjectProps: { state, onReady: (value: Page) => (page = value) }
		}
	});
	await settle();
	return { state, page };
}
const shown = (page: Page) => page.rows?.map((row) => row._id);

beforeEach(() => {
	vi.clearAllMocks();
	client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	data.readPeopleCounts.mockResolvedValue(counts);
	data.readPeoplePageIds.mockImplementation(async (_group: string, page: number) =>
		ids((page - 1) * 10 + 1, Math.min(page * 10, 34))
	);
	data.readPeopleGroupIds.mockResolvedValue({ ids: ids(1, 34), truncated: false });
	data.findPeopleIds.mockResolvedValue({ ids: [], truncated: false });
	data.readPeopleRows.mockImplementation(async (wanted: string[]) =>
		wanted.map((_id) => ({ _id }))
	);
});
afterEach(async () => {
	if (instance) await unmount(instance);
	instance = null;
	client.clear();
});

describe('usePeoplePage without filters', () => {
	it('reads the page from the view and the documents of that page only', async () => {
		const { page } = await start({ page: 4 });
		expect(data.readPeoplePageIds.mock.calls).toEqual([['all', 4, 10]]);
		expect(shown(page)).toEqual(ids(31, 34));
		expect(page.total).toBe(34);
		expect(data.readPeopleGroupIds).not.toHaveBeenCalled();
		expect(data.findPeopleIds).not.toHaveBeenCalled();
	});

	it('shows the last page when the one asked for is past it', async () => {
		const { page, state } = await start({ group: 'pending' });
		state.input = { ...state.input, page: 9 };
		await settle();
		expect(page.page).toBe(2);
		expect(data.readPeoplePageIds).toHaveBeenLastCalledWith('pending', 2, 10);
	});

	it('says how many people of the page could not be shown', async () => {
		data.readPeopleRows.mockResolvedValue([{ _id: 'volunteer:1' }]);
		const { page } = await start({});
		expect(page.unreadable).toBe(9);
	});

	it('has no total and no rows while the counts fail, only the error', async () => {
		data.readPeopleCounts.mockRejectedValue(new Error('view หาย'));
		const { page } = await start({});
		expect(page.error?.message).toBe('view หาย');
		expect(page.counts).toBeUndefined();
		expect(page.total).toBeUndefined();
	});
});

describe('usePeoplePage with filters', () => {
	it('keeps the view order of the ids every filter matches and reads that page only', async () => {
		data.findPeopleIds.mockResolvedValue({
			ids: [...ids(1, 30), 'volunteer:elsewhere'].reverse(),
			truncated: false
		});
		const { page } = await start({
			docFilter: { source: 'walk_in' },
			idFilters: [{ keep: (id) => id !== 'volunteer:12', error: null }],
			page: 2
		});
		expect(page.total).toBe(29);
		expect(shown(page)).toEqual(['volunteer:11', ...ids(13, 21)]);
		expect(data.readPeopleRows).toHaveBeenCalledTimes(1);
		expect(data.readPeoplePageIds).not.toHaveBeenCalled();
	});

	it('sees a search that finished before the ids of the tab', async () => {
		data.findPeopleIds.mockResolvedValue({ ids: ids(3, 4), truncated: false });
		let finish!: (value: unknown) => void;
		data.readPeopleGroupIds.mockReturnValue(new Promise((resolve) => (finish = resolve)));
		const { page } = await start({ docFilter: { search: 'ก' } });
		expect(page.error).toBeNull();
		expect(page.rows).toBeUndefined();

		finish({ ids: ids(1, 34), truncated: false });
		await settle();
		expect(shown(page)).toEqual(ids(3, 4));
	});

	it('needs no document search for an account or shift filter', async () => {
		const { page } = await start({
			idFilters: [{ keep: (id) => id === 'volunteer:7', error: null }]
		});
		expect(shown(page)).toEqual(['volunteer:7']);
		expect(data.findPeopleIds).not.toHaveBeenCalled();
	});

	it('is still loading, not empty, while another filter has no answer', async () => {
		const { page } = await start({ idFilters: [{ keep: undefined, error: null }] });
		expect(page.rows).toBeUndefined();
		expect(page.total).toBeUndefined();
		expect(page.error).toBeNull();
	});

	it("reports the other filter's failure", async () => {
		const { page } = await start({
			idFilters: [{ keep: undefined, error: new Error('บัญชีล่ม') }]
		});
		expect(page.error?.message).toBe('บัญชีล่ม');
	});

	it('is empty only once everything was read, and says when the cap cut it short', async () => {
		data.findPeopleIds.mockResolvedValue({ ids: [], truncated: true });
		const { page } = await start({ docFilter: { search: 'ไม่มี' } });
		expect(page.rows).toEqual([]);
		expect(page.total).toBe(0);
		expect(page.truncated).toBe(true);
		expect(data.readPeopleRows).not.toHaveBeenCalled();
	});

	it('counts the rows read while the id loops run', async () => {
		data.findPeopleIds.mockImplementation((_selector, onRead) => {
			onRead(1000);
			return new Promise(() => {});
		});
		const { page } = await start({ docFilter: { search: 'ก' } });
		expect(page.readCount).toBe(1000);
		expect(page.rows).toBeUndefined();
	});

	it('keeps the page on screen when an edit changes its ids, but not for another filter', async () => {
		data.findPeopleIds.mockResolvedValue({ ids: ids(1, 3), truncated: false });
		const { page, state } = await start({ docFilter: { search: 'ก' }, scope: 'ก' });
		expect(shown(page)).toEqual(ids(1, 3));

		data.readPeopleRows.mockReturnValue(new Promise(() => {}));
		data.findPeopleIds.mockResolvedValue({ ids: ids(2, 3), truncated: false });
		void client.invalidateQueries({ queryKey: ['v'] });
		await settle();
		expect(shown(page)).toEqual(ids(1, 3));

		state.input = { ...state.input, docFilter: { search: 'ข' }, scope: 'ข' };
		await settle();
		expect(page.rows).toBeUndefined();
	});
});
