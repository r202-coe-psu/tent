/**
 * people-queries.svelte.ts — the paged roster behind "รายชื่อและการอนุมัติ" (CR-281 part E).
 *
 * Without other filters one page of ids comes straight from the view. With filters, the ids of the
 * tab are cut down to the ids matching every filter, in the view's order, and only the page's
 * people are read. Every key sits under `volunteersAll()`, so the mutations and the live query
 * refresh the roster like any other volunteer list. Nothing is written to web storage.
 */
import { createQuery } from '@tanstack/svelte-query';
import {
	peopleDocSelector,
	type PeopleDocFilter,
	type PeopleGroup
} from '../domain/volunteer-people';
import {
	findPeopleIds,
	PEOPLE_READ_CAP,
	readPeopleCounts,
	readPeopleGroupIds,
	readPeoplePageIds,
	readPeopleRows
} from '../data/volunteer-people.remote';
import { volunteerKeys } from './queries';

export const PEOPLE_PAGE_SIZE = 10;

const peopleKeys = {
	all: () => [...volunteerKeys.volunteersAll(), 'people'] as const,
	counts: () => [...peopleKeys.all(), 'counts'] as const,
	page: (group: PeopleGroup, page: number) => [...peopleKeys.all(), 'page', group, page] as const,
	groupIds: (group: PeopleGroup) => [...peopleKeys.all(), 'group-ids', group] as const,
	matches: (selector: Record<string, unknown> | null) =>
		[...peopleKeys.all(), 'matches', selector] as const,
	/** `view` names the filters and the page, so rows are only kept while neither changed. */
	rows: (view: string, ids: readonly string[]) => [...peopleKeys.all(), 'rows', view, ids] as const
};

/** Every number on the tabs and chips of the roster, from one request. */
export const usePeopleCounts = () =>
	createQuery(() => ({
		...ANNOUNCE_ALL,
		queryKey: peopleKeys.counts(),
		queryFn: () => readPeopleCounts()
	}));

/** A filter answered by another query (system account, today's shift): the ids it keeps. */
export interface PeopleIdFilter {
	/** `undefined` while the other query loads. */
	keep: ((volunteerId: string) => boolean) | undefined;
	error: Error | null;
}

export interface PeoplePageInput {
	group: PeopleGroup;
	docFilter: PeopleDocFilter;
	idFilters: readonly PeopleIdFilter[];
	/** The page asked for; the page shown is never past the last one. */
	page: number;
	/** Everything that makes this list a different one (shelter, tab, filters). */
	scope: string;
}

/**
 * By default a query only announces changes of the fields somebody has read. Here `error` is read
 * long before `data` (the search's ids matter only once the tab's ids are in), so a search that
 * finished first would never be seen and the list would load forever.
 */
const ANNOUNCE_ALL = { notifyOnChangeProps: 'all' } as const;

const lastPage = (total: number) => Math.max(1, Math.ceil(total / PEOPLE_PAGE_SIZE));

export function usePeoplePage(input: () => PeoplePageInput) {
	const counts = usePeopleCounts();
	const selector = $derived(peopleDocSelector(input().docFilter));
	const filtered = $derived(selector !== null || input().idFilters.length > 0);

	// -- no other filter: the view pages by itself -------------------------------------------------
	const groupTotal = $derived(counts.data?.[input().group]);
	const directPage = $derived(
		groupTotal === undefined ? input().page : Math.min(input().page, lastPage(groupTotal))
	);
	const direct = createQuery(() => {
		const { group } = input();
		const page = directPage;
		return {
			...ANNOUNCE_ALL,
			queryKey: peopleKeys.page(group, page),
			queryFn: async () => {
				const ids = await readPeoplePageIds(group, page, PEOPLE_PAGE_SIZE);
				return { ids, rows: await readPeopleRows(ids) };
			},
			enabled: !filtered
		};
	});

	// -- other filters: the tab's ids ∩ the ids each filter keeps -----------------------------------
	let groupRead = $state(0);
	let matchRead = $state(0);
	const groupIds = createQuery(() => {
		const { group } = input();
		return {
			...ANNOUNCE_ALL,
			queryKey: peopleKeys.groupIds(group),
			queryFn: () => {
				groupRead = 0;
				return readPeopleGroupIds(group, (count) => (groupRead = count));
			},
			enabled: filtered
		};
	});
	const matches = createQuery(() => {
		const wanted = selector;
		return {
			...ANNOUNCE_ALL,
			queryKey: peopleKeys.matches(wanted),
			queryFn: () => {
				matchRead = 0;
				return findPeopleIds(wanted ?? {}, (count) => (matchRead = count));
			},
			enabled: wanted !== null
		};
	});
	// Rebuilt whenever the ids change and never mutated.
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const matchSet = $derived(new Set(matches.data?.ids));
	/** `undefined` until every part is read: a missing part must not look like "nobody matches". */
	const filteredIds = $derived.by<string[] | undefined>(() => {
		const { idFilters } = input();
		if (!filtered || !groupIds.data) return undefined;
		if (selector !== null && !matches.data) return undefined;
		if (idFilters.some((filter) => !filter.keep)) return undefined;
		return groupIds.data.ids.filter(
			(id) =>
				(selector === null || matchSet.has(id)) && idFilters.every((filter) => filter.keep?.(id))
		);
	});
	const filteredPage = $derived(Math.min(input().page, lastPage(filteredIds?.length ?? 0)));
	const pageIds = $derived(
		filteredIds?.slice((filteredPage - 1) * PEOPLE_PAGE_SIZE, filteredPage * PEOPLE_PAGE_SIZE) ?? []
	);
	const filteredRows = createQuery(() => {
		const ids = pageIds;
		const view = `${input().scope}|${filteredPage}`;
		return {
			...ANNOUNCE_ALL,
			queryKey: peopleKeys.rows(view, ids),
			queryFn: () => readPeopleRows(ids),
			enabled: ids.length > 0,
			// After an edit the same page may hold other ids: keep it on screen until they load.
			placeholderData: (previous, previousQuery) =>
				previousQuery?.queryKey.at(-2) === view ? previous : undefined
		};
	});

	const page = $derived.by(() => {
		if (!filtered) return { ids: direct.data?.ids, rows: direct.data?.rows };
		if (!filteredIds) return { ids: undefined, rows: undefined };
		return { ids: pageIds, rows: pageIds.length === 0 ? [] : filteredRows.data };
	});
	const error = $derived(
		counts.error ??
			(filtered
				? (groupIds.error ??
					(selector !== null ? matches.error : null) ??
					input().idFilters.find((filter) => filter.error)?.error ??
					filteredRows.error)
				: direct.error)
	);

	return {
		get counts() {
			return counts.data;
		},
		get countsPending() {
			return counts.isPending;
		},
		/** People in the list, over all pages; `undefined` until known. */
		get total(): number | undefined {
			return filtered ? filteredIds?.length : groupTotal;
		},
		get page() {
			return filtered ? filteredPage : directPage;
		},
		get rows() {
			return page.rows;
		},
		/** People of this page whose document could not be shown (corrupt or just deleted). */
		get unreadable() {
			if (!page.rows || !page.ids || (filtered && filteredRows.isPlaceholderData)) return 0;
			return Math.max(page.ids.length - page.rows.length, 0);
		},
		get error(): Error | null {
			return error ?? null;
		},
		/** Rows read so far by the filters' id loops. */
		get readCount() {
			return filtered ? groupRead + matchRead : 0;
		},
		/** The filters stopped at the cap: people past it are missing from the list. */
		get truncated() {
			return (
				filtered && (!!groupIds.data?.truncated || (selector !== null && !!matches.data?.truncated))
			);
		},
		cap: PEOPLE_READ_CAP,
		refetch() {
			void counts.refetch();
			if (!filtered) void direct.refetch();
			else {
				void groupIds.refetch();
				if (selector !== null) void matches.refetch();
				if (pageIds.length > 0) void filteredRows.refetch();
			}
		}
	};
}
