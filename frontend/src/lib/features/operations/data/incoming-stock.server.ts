import { adminRaw } from '$lib/server/couch-admin';
import { fetchDocs } from '$lib/server/donation-docs';
import { listShelterCodes, shelterDb } from '$lib/server/donation-intake';
import { CATALOG_DB } from '$lib/features/supply/server';
import type { PackagingSource } from '$lib/features/catalog/server';
import {
	DONATION_NOT_INCOMING_STATUSES,
	deriveDonationIncoming,
	deriveTransferIncoming,
	type IncomingCatalog,
	type IncomingDonationDoc,
	type IncomingStockResult,
	type IncomingTransferDoc
} from '../domain/incoming-stock';
import { donationStatusSchema } from '../domain/operations';

/**
 * Server-only read model behind `GET /api/back-office/stock/incoming` (#1153).
 *
 * Reads donations from the shelter DB(s) and shipped transfers from `central_ops`, then runs the
 * pure derivation in `domain/incoming-stock.ts`. Nothing here is persisted.
 */

/** Page size of the `central_ops` transfer `_find`; the loop below reads every page (FR-11). */
export const INCOMING_TRANSFER_PAGE_SIZE = 200;
/** Safety bound on the transfer bookmark loop (200 x 500 = 100k shipped transfers). */
const MAX_TRANSFER_PAGES = 500;

/** Only what the derivation needs — driver name / plate never leave CouchDB. */
const TRANSFER_FIELDS = ['_id', 'type', 'status', 'to_shelter', 'items', 'timeline'];

/** Page size of the per-shelter donation `_find`; the loop reads every page (#1280). */
export const INCOMING_DONATION_PAGE_SIZE = 500;
/** Safety bound on the donation bookmark loop (500 x 200 = 100k open bookings per shelter). */
const MAX_DONATION_PAGES = 200;

/** Only what the derivation needs — donor identity and vehicle plate never leave CouchDB. */
const DONATION_FIELDS = [
	'_id',
	'type',
	'kind',
	'status',
	'items',
	'booking_ref',
	'logistics.slot',
	'logistics.eta',
	'point_receipts'
];

type FindPage<T> = { docs?: T[]; bookmark?: string };

/**
 * Walks a Mango `_find` bookmark to the end. `null` when the database does not exist (404);
 * any other failure throws with `status: 502`.
 */
async function findAll<T>(
	db: string,
	selector: Record<string, unknown>,
	fields: string[],
	pageSize: number,
	maxPages: number,
	what: string
): Promise<T[] | null> {
	const docs: T[] = [];
	let bookmark: string | undefined;
	for (let page = 0; page < maxPages; page++) {
		const res = await adminRaw(`/${db}/_find`, 'POST', {
			selector,
			fields,
			limit: pageSize,
			...(bookmark ? { bookmark } : {})
		});
		if (res.status === 404) return null;
		if (res.status >= 400) {
			throw Object.assign(new Error(`Could not read ${what}`), { status: 502 });
		}
		const body = (res.data as FindPage<T> | null) ?? {};
		const batch = body.docs ?? [];
		docs.push(...batch);
		if (batch.length < pageSize || !body.bookmark) break;
		bookmark = body.bookmark;
	}
	return docs;
}

type CatalogDoc = PackagingSource & { _id: string };

function toCatalog(docs: readonly CatalogDoc[]): Map<string, PackagingSource> {
	const map = new Map<string, PackagingSource>();
	for (const d of docs) {
		if (d?._id) map.set(d._id, d);
	}
	return map;
}

/** Shared catalog masters (`item_master:` + legacy `item:`). Shelter-own masters overlay it. */
async function readCatalog(): Promise<Map<string, PackagingSource>> {
	const [masters, supply] = await Promise.all([
		fetchDocs<CatalogDoc>(CATALOG_DB, 'item_master:'),
		fetchDocs<CatalogDoc>(CATALOG_DB, 'item:')
	]);
	return toCatalog([...supply, ...masters]);
}

async function readShelterCatalog(shared: IncomingCatalog, code: string): Promise<IncomingCatalog> {
	const own = await fetchDocs<CatalogDoc>(shelterDb(code), 'item_master:');
	if (own.length === 0) return shared;
	return new Map([...shared, ...toCatalog(own)]);
}

/**
 * Every `shipped` transfer addressed to `toShelter` — or, with `null` (SA, all shelters), every
 * `shipped` transfer. Walks the Mango bookmark to the end: no 50-row cap.
 *
 * Single shelter: `(type, to_shelter, created_at)` index — `created_at: {$gt: null}` is only
 * there so the selector covers all three indexed fields. All shelters: `(type, status)` index.
 */
export async function readShippedTransfers(
	toShelter: string | null
): Promise<IncomingTransferDoc[]> {
	const selector: Record<string, unknown> = toShelter
		? {
				type: 'stock_transfer',
				to_shelter: toShelter,
				created_at: { $gt: null },
				status: 'shipped'
			}
		: { type: 'stock_transfer', status: 'shipped' };

	const docs =
		(await findAll<IncomingTransferDoc>(
			'central_ops',
			selector,
			TRANSFER_FIELDS,
			INCOMING_TRANSFER_PAGE_SIZE,
			MAX_TRANSFER_PAGES,
			'transfers'
		)) ?? [];
	return docs.filter((d) => d?.status === 'shipped' && (!toShelter || d.to_shelter === toShelter));
}

/** Donation statuses that may still be incoming — every status not in the closed list. */
export const DONATION_OPEN_STATUSES = donationStatusSchema.options.filter(
	(s) => !DONATION_NOT_INCOMING_STATUSES.includes(s)
);

/**
 * The shelter's donations that may still be incoming (#1280). Closed bookings only ever grow, so
 * they must not be read at all.
 *
 * One equality `_find` per open status, served by the shelter DB's generic `(type, status)` index
 * (`referral-type-status-idx` in `REFERRAL_MANGO_INDEXES`, created with every shelter). A
 * `$in` / `$nin` on `status` would narrow the index by `type` only and load every donation.
 * A shelter without a database reads as empty.
 */
export async function readOpenDonations(code: string): Promise<IncomingDonationDoc[]> {
	const perStatus = await Promise.all(
		DONATION_OPEN_STATUSES.map((status) =>
			findAll<IncomingDonationDoc & { type?: string }>(
				shelterDb(code),
				{ type: 'donation', status },
				DONATION_FIELDS,
				INCOMING_DONATION_PAGE_SIZE,
				MAX_DONATION_PAGES,
				'donations'
			)
		)
	);
	return perStatus.flatMap((docs) => docs ?? []).filter((d) => d?.type === 'donation');
}

/**
 * Incoming rows + unmatched lines for one shelter (`shelterCode`) or every shelter (`null`).
 * Rows hold ids, quantities, dates and shelter codes only — no donor identity.
 */
export async function readIncomingStock(
	shelterCode: string | null,
	now: Date = new Date()
): Promise<IncomingStockResult> {
	const codes = shelterCode ? [shelterCode] : await listShelterCodes();
	const shared = await readCatalog();

	const [perShelter, transfers] = await Promise.all([
		Promise.all(
			codes.map(async (code) => {
				const [catalog, donations] = await Promise.all([
					readShelterCatalog(shared, code),
					readOpenDonations(code)
				]);
				return donations.map((d) => deriveDonationIncoming(d, code, catalog, now));
			})
		),
		readShippedTransfers(shelterCode)
	]);

	const result: IncomingStockResult = { rows: [], unmatched: [] };
	for (const r of perShelter.flat()) {
		result.rows.push(...r.rows);
		result.unmatched.push(...r.unmatched);
	}
	for (const t of transfers) {
		result.rows.push(...deriveTransferIncoming(t));
	}
	return result;
}
