/**
 * application/live.ts — dashboard live invalidation
 *
 * The station queue counts come from the BFF, so they no longer ride the people roster query.
 * Refetch them when an evacuee or screening doc changes, as the roster did before.
 */
import type { QueryClient } from '@tanstack/svelte-query';
import { getShelterDb } from '$lib/db/shelter';
import {
	subscribeDataChanges,
	type SubscribeDataChangesHandle
} from '$lib/db/subscribe-data-changes';
import { dashboardKeys } from './queries';

export function startDashboardLiveQuery(queryClient: QueryClient): SubscribeDataChangesHandle {
	return subscribeDataChanges(queryClient, getShelterDb, (type) =>
		type === 'evacuee' || type === 'screening' ? [[...dashboardKeys.all, 'stationQueues']] : []
	);
}
