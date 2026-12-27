import {
	createInfiniteQuery,
	createMutation,
	createQuery,
	useQueryClient
} from '@tanstack/svelte-query';
import {
	fetchDonationQueue,
	fetchDonorContact,
	fetchReceivedDonationsPage,
	searchReceivedDonations,
	type BackOfficeDonationChannel,
	type ReceivedSearchPage
} from '../data/back-office-queue';
import type { ReceivedSearchBy } from '../domain/received-search';
import {
	cancelDonation,
	fetchDonationTracking,
	lookupDonationsByPhone,
	searchDonationTracking,
	updateCourierTracking,
	updateDonationItems,
	type DonationItemEdit
} from '../data/public-tracking';
import { fetchShelterNeeds } from '../data/public-needs';
import { fetchDonationSlots } from '../data/public-slots';
import { fetchDonationOverview } from '../data/donation-overview';
import type { DayRange, DonationOverview } from '../domain/donation-overview';
import type { DonationSlotMode } from '$lib/features/operations';

export const donationTrackingKeys = {
	all: ['donations', 'tracking'] as const,
	detail: (token: string) => [...donationTrackingKeys.all, token] as const
};

export function useDonationTracking(token: () => string) {
	return createQuery(() => ({
		queryKey: donationTrackingKeys.detail(token()),
		queryFn: () => fetchDonationTracking(token()),
		enabled: Boolean(token().trim()),
		retry: false
	}));
}

export function useDonationTrackSearch() {
	return createMutation(() => ({
		mutationFn: (input: { bookingRef: string; phone: string }) => searchDonationTracking(input)
	}));
}

/** Phone number alone → the bookings of it (CR-173). A mutation: it is a POST, never cached. */
export function useDonationPhoneLookup() {
	return createMutation(() => ({
		mutationFn: (input: { phone: string; captchaToken?: string }) => lookupDonationsByPhone(input)
	}));
}

export function useUpdateCourierTracking() {
	return createMutation(() => ({
		mutationFn: (input: { token: string; courierTrackingNo: string }) =>
			updateCourierTracking(input.token, input.courierTrackingNo)
	}));
}

export function useCancelDonation() {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: (input: { token: string }) => cancelDonation(input.token),
		onSuccess: (_data, input) =>
			queryClient.invalidateQueries({ queryKey: donationTrackingKeys.detail(input.token) })
	}));
}

/**
 * Open needs of the shelter a booking belongs to — what the donor may add to it.
 *
 * Separate key space from the tracking detail: the board moves as other donors book,
 * and an edit dialog opening later should see the current list rather than a snapshot
 * taken with the booking.
 */
export function usePublicShelterNeeds(shelterCode: () => string) {
	return createQuery(() => ({
		queryKey: ['public-needs', shelterCode()],
		queryFn: () => fetchShelterNeeds(shelterCode()),
		enabled: !!shelterCode()
	}));
}

export function useUpdateDonationItems() {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: (input: { token: string; items: DonationItemEdit[] }) =>
			updateDonationItems(input.token, input.items),
		// Refetch rather than patch the cache: the service decides the stored shape
		// (reserved_qty per item, the revision entry), and guessing it here is how the
		// two drift apart.
		onSuccess: (_data, input) =>
			queryClient.invalidateQueries({ queryKey: donationTrackingKeys.detail(input.token) })
	}));
}

/**
 * Queue windows for one shelter + date + queue (schema.md §2.13).
 *
 * The queue is part of the key because drop-off and pickup are different boards:
 * switching delivery method has to re-ask, not reuse the other queue's answer.
 *
 * Keyed on both, because capacity is per window per day: switching the date or the
 * shelter must show that day's board, not the one the wizard opened with. Kept
 * short-lived — other donors book while this form is open, and a window that filled
 * meanwhile should grey out before the donor submits into a SLOT_FULL.
 */
export function useDonationSlots(
	shelterCode: () => string,
	date: () => string,
	mode: () => DonationSlotMode | null
) {
	return createQuery(() => ({
		queryKey: ['public-donation-slots', shelterCode(), date(), mode()],
		queryFn: () => fetchDonationSlots(shelterCode(), date(), mode() ?? 'dropoff'),
		enabled: Boolean(shelterCode() && date() && mode()),
		staleTime: 30_000,
		// svelte-query v6 only notifies for props it has seen read ("tracked props"), and
		// reads are lazy. A consumer that gates UI on `isSuccess` / `isError` inside a
		// conditional block can read a prop for the first time AFTER the transition, and
		// is then handed a stale snapshot that never refreshes. Track every prop (the slot
		// picker reads isLoading / isError only once a shelter is chosen).
		notifyOnChangeProps: 'all'
	}));
}

export const donationQueueKeys = {
	all: ['donations', 'back-office-queue'] as const
};

/** The back-office "รายการของบริจาค" list (#617) — review and drop-off in one query. */
export function useDonationQueue(channel?: BackOfficeDonationChannel) {
	return createQuery(() => ({
		// Same prefix for both channels, so invalidating `donationQueueKeys.all` refreshes both.
		queryKey: [...donationQueueKeys.all, 'open', channel ?? 'default'] as const,
		queryFn: () => fetchDonationQueue(channel)
	}));
}

/**
 * The "รับแล้ว" list (#821) — one shelter, paged by CouchDB bookmark. Only runs while that
 * filter is open; `useDonationQueue` above never reads `received`.
 */
export function useReceivedDonations(
	shelterCode: () => string,
	enabled: () => boolean,
	channel?: BackOfficeDonationChannel
) {
	return createInfiniteQuery(() => ({
		queryKey: [...donationQueueKeys.all, 'received', shelterCode(), channel ?? 'default'] as const,
		queryFn: ({ pageParam }) => fetchReceivedDonationsPage(shelterCode(), pageParam, channel),
		initialPageParam: null as string | null,
		getNextPageParam: (last) => (last.hasMore ? (last.bookmark ?? undefined) : undefined),
		enabled: enabled()
	}));
}

/** What the search box asked for: one type, one exact value (#821 FR-8). */
export type ReceivedSearchTerm = { by: ReceivedSearchBy; q: string };

/**
 * Server-side search of the "รับแล้ว" list (#821 FR-8), paged by the cursor the server hands
 * out. Runs only for a submitted term (`term()` non-null): typing alone asks nothing. The term
 * is in the key, so a new search starts at the first page, and an old one is not served again as
 * fresh — a stale list of names is the thing this screen must not show.
 */
export function useReceivedSearch(
	shelterCode: () => string,
	term: () => ReceivedSearchTerm | null,
	channel?: BackOfficeDonationChannel
) {
	return createInfiniteQuery(() => {
		const current = term();
		return {
			queryKey: [
				...donationQueueKeys.all,
				'received-search',
				shelterCode(),
				channel ?? 'default',
				current?.by ?? '',
				current?.q ?? ''
			] as const,
			queryFn: ({ pageParam }: { pageParam: string | null }) =>
				searchReceivedDonations({
					shelterCode: shelterCode(),
					by: current!.by,
					q: current!.q,
					cursor: pageParam,
					channel
				}),
			initialPageParam: null as string | null,
			getNextPageParam: (last: ReceivedSearchPage) =>
				last.hasMore ? (last.cursor ?? undefined) : undefined,
			enabled: current !== null,
			retry: false,
			gcTime: 0
		};
	});
}

/**
 * Full donor contact of one donation (#821 FR-10a). A mutation, not a query: every call writes
 * an audit row on the server, so it must run on a press, never on render, a refocus or a retry,
 * and the answer is not kept in the query cache.
 */
export function useRevealDonorContact() {
	return createMutation(() => ({
		mutationFn: (ref: string) => fetchDonorContact(ref),
		retry: false
	}));
}

export const donationOverviewKeys = {
	all: ['donations', 'overview'] as const,
	range: (shelterCode: string, range: DayRange | null) =>
		[...donationOverviewKeys.all, shelterCode, range?.from, range?.to] as const
};

/**
 * The "ของบริจาค" overview tab. Refetched on document changes (`live.ts`) and, by the panel, when
 * a window ends. While another range loads, the last answer for the same shelter stays on screen.
 */
export function useDonationOverview(shelterCode: () => string, range: () => DayRange | null) {
	return createQuery(() => {
		const code = shelterCode();
		const days = range();
		return {
			queryKey: donationOverviewKeys.range(code, days),
			queryFn: () => fetchDonationOverview(code, days!),
			enabled: Boolean(code) && days !== null,
			placeholderData: (previous: DonationOverview | undefined) =>
				previous?.shelterCode === code ? previous : undefined
		};
	});
}
