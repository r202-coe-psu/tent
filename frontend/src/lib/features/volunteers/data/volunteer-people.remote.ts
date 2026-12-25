/**
 * volunteer-people.remote.ts — the reads behind the "รายชื่อและการอนุมัติ" tab (CR-281 part E).
 *
 * Counts, order and pages come from the view `volunteer_people`, whose rows hold a group, a rank
 * and the `_id` only. Personal data leaves the database for the people on the page, nobody else.
 */
import { couchDbFetch, findDocs, findDocsPage } from '$lib/db/couch-db';
import { getShelterDb } from '$lib/db/shelter';
import { NotFoundError } from '$lib/utils/errors';
import {
	peopleCountsFromRows,
	VOLUNTEER_LIST_FIELDS,
	volunteerNameSelector,
	type PeopleCounts,
	type PeopleGroup,
	type VolunteerListItem
} from '../domain/volunteer-people';
import { isVolunteer } from '../domain/volunteer.schema';

const VIEW_PATH = '/_design/app/_view/volunteer_people';
export const PEOPLE_VIEW_MISSING_MESSAGE =
	'ฐานข้อมูลของศูนย์นี้ยังไม่มีตัวนับรายชื่ออาสา (เวอร์ชัน view ไม่ตรง) กรุณาแจ้งผู้ดูแลระบบ';

/** Rows per request and the most people one read loops over ("การอ่านที่ต้องครบ"). */
export const PEOPLE_READ_PAGE = 1000;
export const PEOPLE_READ_CAP = 20_000;

/** Ids read by a loop; `truncated` when the cap stopped it before the end. */
export interface PeopleIds {
	ids: string[];
	truncated: boolean;
}
type OnRead = (count: number) => void;

interface ViewRow {
	id: string;
	key: [string, number, string];
}

async function readView<T>(dbName: string, params: Record<string, unknown>): Promise<T[]> {
	const query = new URLSearchParams(
		Object.entries(params).map(([name, value]) => [name, JSON.stringify(value)])
	);
	try {
		return (await couchDbFetch<{ rows: T[] }>(dbName, `${VIEW_PATH}?${query}`)).rows;
	} catch (err) {
		// A missing view must not read as "nobody here".
		if (err instanceof NotFoundError) throw new Error(PEOPLE_VIEW_MISSING_MESSAGE, { cause: err });
		throw err;
	}
}

/** Every number on the tabs and the chips, in one request. */
export async function readPeopleCounts(dbName = getShelterDb()): Promise<PeopleCounts> {
	return peopleCountsFromRows(
		await readView<{ key: unknown[]; value: number }>(dbName, { group_level: 1 })
	);
}

const groupRange = (group: PeopleGroup) => ({
	reduce: false,
	startkey: [group],
	endkey: [group, {}]
});

/** Ids of one page of a group, in the view's order. `skip` walks index rows, not documents. */
export async function readPeoplePageIds(
	group: PeopleGroup,
	page: number,
	pageSize: number,
	dbName = getShelterDb()
): Promise<string[]> {
	const rows = await readView<ViewRow>(dbName, {
		...groupRange(group),
		limit: pageSize,
		skip: (page - 1) * pageSize
	});
	return rows.map((row) => row.id);
}

/** Every id of a group in the view's order, to intersect with the other filters. */
export async function readPeopleGroupIds(
	group: PeopleGroup,
	onRead?: OnRead,
	dbName = getShelterDb()
): Promise<PeopleIds> {
	const ids: string[] = [];
	let last: ViewRow | undefined;
	for (;;) {
		const rows = await readView<ViewRow>(dbName, {
			...groupRange(group),
			limit: PEOPLE_READ_PAGE,
			...(last ? { startkey: last.key, skip: 1 } : {})
		});
		ids.push(...rows.map((row) => row.id));
		onRead?.(ids.length);
		last = rows.at(-1);
		if (rows.length < PEOPLE_READ_PAGE || !last) return { ids, truncated: false };
		if (ids.length >= PEOPLE_READ_CAP) return { ids, truncated: true };
	}
}

/** Ids of the volunteers matching a document filter; only `_id` leaves the database. */
export async function findPeopleIds(
	selector: Record<string, unknown>,
	onRead?: OnRead,
	dbName = getShelterDb()
): Promise<PeopleIds> {
	const ids: string[] = [];
	let bookmark: string | null = null;
	for (;;) {
		const page: { docs: { _id: string }[]; bookmark: string | null } = await findDocsPage<{
			_id: string;
		}>(dbName, {
			selector,
			fields: ['_id'],
			limit: PEOPLE_READ_PAGE,
			...(bookmark ? { bookmark } : {})
		});
		ids.push(...page.docs.map((doc) => doc._id));
		onRead?.(ids.length);
		bookmark = page.bookmark;
		if (page.docs.length < PEOPLE_READ_PAGE || !bookmark) return { ids, truncated: false };
		if (ids.length >= PEOPLE_READ_CAP) return { ids, truncated: true };
	}
}

/**
 * The rows of one page, in the order of `ids`, without the private fields. Read with `_find` on
 * `_id`, because `_all_docs` cannot leave fields out.
 */
export async function readPeopleRows(
	ids: readonly string[],
	dbName = getShelterDb()
): Promise<VolunteerListItem[]> {
	if (ids.length === 0) return [];
	const sorted = [...ids].sort();
	const docs = await findDocs<unknown>(dbName, {
		// `$gte`/`$lte` bound the `_id` range; `$in` alone would scan from the start.
		selector: { _id: { $gte: sorted[0], $lte: sorted.at(-1), $in: sorted } },
		fields: [...VOLUNTEER_LIST_FIELDS],
		limit: sorted.length
	});
	const byId = new Map(docs.filter(isVolunteer).map((doc) => [doc._id, doc as VolunteerListItem]));
	return ids.flatMap((id) => byId.get(id) ?? []);
}

/** Most ids a name search returns, so they fit in another query's `$in`. */
export const VOLUNTEER_NAME_SEARCH_LIMIT = 50;

/**
 * Ids (at most {@link VOLUNTEER_NAME_SEARCH_LIMIT}) of the volunteers whose first name, last name,
 * full name or nickname contains `query`. A blank query finds nobody and sends no request.
 * `shelterCode` defaults to the active shelter.
 */
export async function searchVolunteerIdsByName(
	query: string,
	shelterCode?: string
): Promise<string[]> {
	const selector = volunteerNameSelector(query);
	if (!selector) return [];
	const docs = await findDocs<{ _id: string }>(getShelterDb(shelterCode), {
		selector,
		fields: ['_id'],
		limit: VOLUNTEER_NAME_SEARCH_LIMIT
	});
	return docs.map((doc) => doc._id);
}
