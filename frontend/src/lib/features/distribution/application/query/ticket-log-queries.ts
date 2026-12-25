/**
 * What the frontline desk reads about one ticket's distribution logs (CR-281 part A): the item
 * totals of the distribution cards, and the numbers and pages of the history panel.
 */

import {
	createInfiniteQuery,
	createQuery,
	useQueryClient,
	type InfiniteData
} from '@tanstack/svelte-query';
import { peopleRepository } from '$lib/features/people';
import { searchVolunteerIdsByName } from '$lib/features/volunteers';
import type {
	TicketHistoryPage,
	TicketHistoryQuery,
	TicketHistorySearch
} from '../../domain/food-supplies';
import { distributionKeys } from './keys';
import { distributionLogRepository } from './repositories';
import { resolveShelterCode } from './shared';

type ShelterGetter = () => string | undefined;

/** Most evacuees and most volunteers one search text may add to the selector. */
const NAME_SEARCH_LIMIT = 50;

/**
 * Quantity handed out per item of a ticket. No previous data is kept: another ticket's totals must
 * never stand in, and while `fetchStatus` is not `idle` the data may already be out of date.
 */
export const useTicketItemTotals = (ticketId: () => string, shelterCode: ShelterGetter) =>
	createQuery(() => {
		const code = resolveShelterCode(shelterCode());
		const id = ticketId();
		return {
			queryKey: distributionKeys.ticketItemTotals(code, id),
			queryFn: () => distributionLogRepository(code).sumTicketItems(id),
			enabled: Boolean(code && id),
			notifyOnChangeProps: 'all' as const
		};
	});

/** Chip numbers and handouts of a ticket. */
export const useTicketHistoryCounts = (ticketId: () => string, shelterCode: ShelterGetter) =>
	createQuery(() => {
		const code = resolveShelterCode(shelterCode());
		const id = ticketId();
		return {
			queryKey: distributionKeys.ticketHistoryCounts(code, id),
			queryFn: () => distributionLogRepository(code).countTicketHistory(id),
			enabled: Boolean(code && id),
			notifyOnChangeProps: 'all' as const
		};
	});

/** Distinct people a ticket was handed out to: one small row each, so only while it is shown. */
export const useTicketRecipientCount = (
	ticketId: () => string,
	shelterCode: ShelterGetter,
	enabled: () => boolean
) =>
	createQuery(() => {
		const code = resolveShelterCode(shelterCode());
		const id = ticketId();
		return {
			queryKey: distributionKeys.ticketRecipients(code, id),
			queryFn: () => distributionLogRepository(code).countTicketRecipients(id),
			enabled: Boolean(enabled() && code && id),
			notifyOnChangeProps: 'all' as const
		};
	});

/** Ids of the evacuees and volunteers a search text names. An empty text looks nothing up. */
export const useRecipientNameSearch = (text: () => string, shelterCode: ShelterGetter) =>
	createQuery(() => {
		const code = resolveShelterCode(shelterCode());
		const current = text();
		return {
			queryKey: distributionKeys.recipientNameSearch(code, current),
			queryFn: async (): Promise<string[]> => {
				const [evacuees, volunteerIds] = await Promise.all([
					peopleRepository(code).searchEvacueesPage(current, { pageSize: NAME_SEARCH_LIMIT }),
					searchVolunteerIdsByName(current, code)
				]);
				// The evacuee search runs once per name field, so one page can hold more than its size.
				const evacueeIds = evacuees.items.slice(0, NAME_SEARCH_LIMIT).map((e) => e._id);
				return [...evacueeIds, ...volunteerIds];
			},
			enabled: Boolean(code && current),
			notifyOnChangeProps: 'all' as const
		};
	});

/**
 * Pages of the history panel, each continuing from the bookmark of the one before. `search()` is
 * `undefined` while the names of a search text are still being looked up; nothing is read then.
 */
export const useTicketHistoryPages = (
	query: () => Omit<TicketHistoryQuery, 'search'> & {
		search: TicketHistorySearch | null | undefined;
	},
	shelterCode: ShelterGetter,
	enabled: () => boolean
) => {
	const queryClient = useQueryClient();
	const queryKey = () => {
		const { search, ...rest } = query();
		return distributionKeys.ticketHistoryPages(resolveShelterCode(shelterCode()), {
			...rest,
			search: search === undefined ? 'waiting' : search
		});
	};

	const pages = createInfiniteQuery(() => {
		const code = resolveShelterCode(shelterCode());
		const { search, ...rest } = query();
		return {
			queryKey: queryKey(),
			queryFn: ({ pageParam }: { pageParam: string | null }): Promise<TicketHistoryPage> =>
				distributionLogRepository(code).findTicketHistoryPage(
					{ ...rest, search: search ?? null },
					pageParam
				),
			initialPageParam: null as string | null,
			getNextPageParam: (last: TicketHistoryPage) => last.bookmark,
			enabled: Boolean(enabled() && code && rest.ticketId && search !== undefined),
			// A filter or search picked again starts from its first page, not from where it was left.
			gcTime: 0,
			notifyOnChangeProps: 'all' as const
		};
	});

	/** Drops every page but the first from the cache. */
	async function showFirstPage(): Promise<void> {
		const key = queryKey();
		const state = queryClient.getQueryState(key);
		const outdated = state?.isInvalidated || state?.fetchStatus !== 'idle';
		// A refetch under way would put every page back.
		await queryClient.cancelQueries({ queryKey: key, exact: true });
		queryClient.setQueryData<InfiniteData<TicketHistoryPage, string | null>>(
			key,
			(data) => data && { pages: data.pages.slice(0, 1), pageParams: data.pageParams.slice(0, 1) }
		);
		if (outdated) await queryClient.invalidateQueries({ queryKey: key, exact: true });
	}

	return { pages, showFirstPage };
};
