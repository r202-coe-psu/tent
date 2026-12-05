// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

let shelterCode = 'SH001';
vi.mock('$lib/db/shelter', () => ({
	getShelterDb: () => `shelter_${shelterCode.toLowerCase()}`,
	getShelterCode: () => shelterCode
}));

const { searchEvacueesPage } = vi.hoisted(() => ({ searchEvacueesPage: vi.fn() }));
vi.mock('../data/people.remote', () => ({
	peopleRepository: () => ({ searchEvacueesPage })
}));

vi.mock('$lib/stores/auth.svelte', () => ({ authStore: { user: { name: 'staff' } } }));
vi.mock('$lib/db/subscribe-data-changes', () => ({ subscribeDataChanges: vi.fn() }));
vi.mock('@tanstack/svelte-query', () => ({
	createQuery: (fn: () => unknown) => fn(),
	createInfiniteQuery: (fn: () => unknown) => fn(),
	createMutation: (fn: () => unknown) => fn(),
	keepPreviousData: undefined,
	useQueryClient: () => ({})
}));

import { peopleKeys, useEvacueeServerSearch } from './queries';
import type { EvacueeSearchCursor, EvacueeSearchPage } from '../domain/evacuee-search';

type InfiniteOptions = {
	queryKey: readonly unknown[];
	initialPageParam: EvacueeSearchCursor | null;
	queryFn: (ctx: { pageParam: EvacueeSearchCursor | null }) => Promise<EvacueeSearchPage>;
	getNextPageParam: (last: EvacueeSearchPage) => EvacueeSearchCursor | null;
	enabled: boolean;
};

const options = (query: string, pageSize?: number) =>
	useEvacueeServerSearch(
		() => query,
		pageSize === undefined ? undefined : () => pageSize
	) as unknown as InfiniteOptions;

beforeEach(() => {
	shelterCode = 'SH001';
	searchEvacueesPage.mockReset();
	searchEvacueesPage.mockResolvedValue({ items: [], nextCursor: null });
});

describe('useEvacueeServerSearch', () => {
	it('is disabled for a blank query and enabled otherwise', () => {
		expect(options('   ').enabled).toBe(false);
		expect(options('สม').enabled).toBe(true);
	});

	it('keys by active shelter and trimmed query, nested under the evacuees key', () => {
		const key = options('  สม  ').queryKey;
		expect(key).toEqual(peopleKeys.evacueeServerSearch('สม'));
		expect(key).toContain('SH001');
		expect(key.at(-1)).toBe('สม');

		shelterCode = 'SH002';
		expect(options('สม').queryKey).not.toEqual(key);
	});

	it('starts without a cursor and passes each page cursor and page size to the repository', async () => {
		const opts = options('สม', 10);
		expect(opts.initialPageParam).toBeNull();

		await opts.queryFn({ pageParam: null });
		await opts.queryFn({ pageParam: { first_name: 'bm1' } });

		expect(searchEvacueesPage.mock.calls).toEqual([
			['สม', { cursor: null, pageSize: 10 }],
			['สม', { cursor: { first_name: 'bm1' }, pageSize: 10 }]
		]);
	});

	it('continues while the last page has a cursor and stops when it is null', () => {
		const opts = options('สม');
		expect(opts.getNextPageParam({ items: [], nextCursor: { nickname: 'bm' } })).toEqual({
			nickname: 'bm'
		});
		expect(opts.getNextPageParam({ items: [], nextCursor: null })).toBeNull();
	});
});
