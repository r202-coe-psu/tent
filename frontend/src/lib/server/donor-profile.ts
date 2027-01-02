import { adminRaw } from '$lib/server/couch-admin';
import { shelterDb } from '$lib/server/donation-intake';
import { registrySheltersPath } from '$lib/server/registry-design';
import {
	buildDonorPhoneFindBody,
	DONOR_PROFILE_PAGE_SIZE,
	isM6Donation,
	type DonorProfileNames,
	type PublicDonationDoc
} from '$lib/features/donations/server';
import { CATALOG_DB } from '$lib/features/supply/server';

/**
 * Reads behind the donor profile (#1749). Server-only (admin credentials): the caller must have
 * settled which shelters the user may see before asking.
 */

/** A shelter database without the donor-phone index: 503, never a scan. */
export class DonorIndexUnavailableError extends Error {}
/** CouchDB failed for another reason: no partial profile is shown. */
export class DonorReadFailedError extends Error {}

/**
 * How CouchDB says the index is missing: `invalid_index` when the one named in `use_index` is
 * not there (CouchDB 3.5), `no_usable_index` when it finds none that fits.
 */
const MISSING_INDEX_ERRORS: readonly (string | undefined)[] = ['invalid_index', 'no_usable_index'];

/** Shelters read at the same time; a system admin's profile spans every one of them. */
const READ_CONCURRENCY = 8;

/** Every donation of `phoneHash` in one shelter, following the bookmark to the end. */
async function readShelterDonations(code: string, phoneHash: string): Promise<PublicDonationDoc[]> {
	const found: PublicDonationDoc[] = [];
	let bookmark: string | null = null;
	for (;;) {
		const res = await adminRaw(
			`/${shelterDb(code)}/_find`,
			'POST',
			buildDonorPhoneFindBody(phoneHash, bookmark)
		);
		// A shelter whose database is not there has no donations.
		if (res.status === 404) return found;
		if (res.status >= 400) {
			const detail = (res.data as { error?: string } | null) ?? {};
			if (res.status === 400 && MISSING_INDEX_ERRORS.includes(detail.error)) {
				throw new DonorIndexUnavailableError();
			}
			throw new DonorReadFailedError();
		}
		const page = (res.data ?? {}) as { docs?: PublicDonationDoc[]; bookmark?: string };
		const docs = page.docs ?? [];
		found.push(...docs.filter((d) => d.type === 'donation' && !isM6Donation(d)));
		if (docs.length < DONOR_PROFILE_PAGE_SIZE) return found;
		// A bookmark that does not move would loop forever on the same page.
		if (!page.bookmark || page.bookmark === bookmark) return found;
		bookmark = page.bookmark;
	}
}

/** The donor's donations across `codes`. One shelter failing fails the whole read (CR FR-10). */
export async function readDonorDonations(
	codes: readonly string[],
	phoneHash: string
): Promise<PublicDonationDoc[]> {
	const found: PublicDonationDoc[] = [];
	for (let i = 0; i < codes.length; i += READ_CONCURRENCY) {
		const batch = codes.slice(i, i + READ_CONCURRENCY);
		const read = await Promise.all(batch.map((code) => readShelterDonations(code, phoneHash)));
		found.push(...read.flat());
	}
	return found;
}

type NamedDoc = { name?: string; code?: string };
type AllDocs<T> = { rows?: Array<{ id?: string; doc?: T | null }> };

async function readNames(db: string, ids: string[]): Promise<Map<string, string>> {
	const names = new Map<string, string>();
	if (ids.length === 0) return names;
	const res = await adminRaw(`/${db}/_all_docs?include_docs=true`, 'POST', { keys: ids });
	if (res.status === 404) return names;
	if (res.status >= 400) throw new DonorReadFailedError();
	for (const row of (res.data as AllDocs<NamedDoc> | null)?.rows ?? []) {
		if (row.id && row.doc?.name) names.set(row.id, row.doc.name);
	}
	return names;
}

/**
 * Shelter and item names for the profile. A counter line stores only `item_id`; the item is
 * either the shelter's own or a central one, and the shelter's own wins (the same precedence as
 * `assertCountedAgainstCatalog`).
 */
export async function readDonorProfileNames(
	donations: readonly PublicDonationDoc[]
): Promise<DonorProfileNames> {
	const idsByShelter = new Map<string, Set<string>>();
	for (const d of donations) {
		const ids = idsByShelter.get(d.shelter_code) ?? new Set<string>();
		const recorded = (d.point_receipts ?? []).flatMap((r) => r.items ?? []);
		for (const it of [...(d.items ?? []), ...recorded, ...(d.received_summary?.items ?? [])]) {
			if (it.item_id && !it.free_text) ids.add(it.item_id);
		}
		idsByShelter.set(d.shelter_code, ids);
	}
	const allIds = [...new Set([...idsByShelter.values()].flatMap((ids) => [...ids]))];

	const [registry, central, own] = await Promise.all([
		adminRaw(registrySheltersPath(), 'GET'),
		readNames(CATALOG_DB, allIds),
		Promise.all(
			[...idsByShelter].map(
				async ([code, ids]) => [code, await readNames(shelterDb(code), [...ids])] as const
			)
		)
	]);
	if (registry.status >= 400) throw new DonorReadFailedError();
	const shelters = new Map<string, string>();
	for (const { doc } of (registry.data as AllDocs<NamedDoc> | null)?.rows ?? []) {
		if (doc?.code && doc.name) shelters.set(doc.code, doc.name);
	}
	const ownItems = new Map(own);
	return {
		shelterName: (code) => shelters.get(code),
		itemName: (code, id) => ownItems.get(code)?.get(id) ?? central.get(id)
	};
}
