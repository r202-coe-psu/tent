import { queryView } from '$lib/db/couch-view';
import { getShelterDb } from '$lib/db/shelter';
import { IN_SHELTER_STATUSES, inShelterFromStatusCounts } from '$lib/features/shared';

/** The shelter's evacuees keyed by `current_stay.status`, the view the dashboard also counts from. */
const VIEW = 'occupancy';

/** How many evacuees are in the shelter, counted by CouchDB without reading any evacuee. */
export async function countInShelterEvacuees(shelterCode: string): Promise<number> {
	const rows = await queryView<string, number>(getShelterDb(shelterCode), VIEW, { group: true });
	return inShelterFromStatusCounts(Object.fromEntries(rows.map(({ key, value }) => [key, value])));
}

/** `_id` of every evacuee in the shelter; nothing else about them is read. */
export async function listInShelterEvacueeIds(shelterCode: string): Promise<string[]> {
	const rows = await queryView<string, number>(getShelterDb(shelterCode), VIEW, {
		reduce: false,
		keys: IN_SHELTER_STATUSES
	});
	return rows.flatMap(({ id }) => (id ? [id] : []));
}
