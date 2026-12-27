/**
 * Live refetch of the "ของบริจาค" overview tab (CONTRIBUTING §4: no polling).
 *
 * One read of the tab scans the shelter's bookings and ledger, and receiving one booking writes a
 * doc per line. So changes are gathered for a few seconds and answered with a single refetch.
 */
import type { QueryClient } from '@tanstack/svelte-query';
import { eventChannel } from '$lib/db/event-channel';
import { getShelterDb } from '$lib/db/shelter';
import type { SubscribeDataChangesHandle } from '$lib/db/subscribe-data-changes';
import { donationOverviewKeys } from './queries';

export const OVERVIEW_REFRESH_DELAY_MS = 5_000;

const SOURCES = new Set(['donation', 'donation_campaign', 'stock_ledger']);

export function startDonationOverviewLiveQuery(
	queryClient: QueryClient
): SubscribeDataChangesHandle {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const unsubscribe = eventChannel.subscribe(({ db, docType }) => {
		if (timer !== undefined || !SOURCES.has(docType) || db !== getShelterDb()) return;
		timer = setTimeout(() => {
			timer = undefined;
			void queryClient.invalidateQueries({ queryKey: donationOverviewKeys.all });
		}, OVERVIEW_REFRESH_DELAY_MS);
	});
	return {
		stop() {
			unsubscribe();
			clearTimeout(timer);
		}
	};
}
