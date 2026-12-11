/**
 * data/station-queues.api.ts — dashboard station queue now (CR-192 FR-STL-23)
 *
 * Client-side API caller for the back-office station-queues dashboard endpoint.
 * Never calls CouchDB directly from the browser.
 */
import type { StationQueuesPayload } from '../domain/station-queues.schema';
import { serviceFetch } from '$lib/api/service';

/**
 * Fetch the current queue per intake station for a shelter from the BFF.
 *
 * @param shelterCode  e.g. 'SH001'
 * @throws on network errors or non-OK HTTP responses
 */
export async function fetchStationQueues(shelterCode: string): Promise<StationQueuesPayload> {
	return serviceFetch<StationQueuesPayload>(
		`/api/back-office/shelter/${encodeURIComponent(shelterCode)}/dashboard/station-queues`
	);
}
