import {
	buildDonorNameIdsQuery,
	DONATION_RECEIVED_VIEWS,
	DONOR_NAME_IDS_PAGE_SIZE,
	normalizeDonorNameKey
} from '$lib/features/donations';
import type { OperationsRepository } from '../data/operations.repository';

/** Most donations one name search looks up; past it only the newest ones are used (CR-281). */
export const DONOR_SEARCH_MAX = 2000;

export interface DonorDonations {
	/** `_id`s of received donations, newest first. */
	ids: string[];
	/** More donations matched than {@link DONOR_SEARCH_MAX}. */
	truncated: boolean;
}

/** The key a donor name is looked up by; `''` when there is nothing to look up. */
export function donorNameKey(searchText: string): string {
	return normalizeDonorNameKey(searchText);
}

/**
 * Every received donation whose donor name is `nameKey`, or has it as a whole word. Read to the
 * end, 1,000 rows at a time: `ref_id` decides which ledger rows match, so a donation received
 * outside the chosen dates still counts.
 */
export async function findDonationsByDonorName(
	repo: Pick<OperationsRepository, 'readAppView'>,
	nameKey: string,
	onProgress?: (rowsRead: number) => void
): Promise<DonorDonations> {
	const ids = new Set<string>();
	let after: { key: unknown; id: string } | null = null;
	for (;;) {
		const rows = await repo.readAppView(
			DONATION_RECEIVED_VIEWS.name,
			buildDonorNameIdsQuery(nameKey, after)
		);
		for (const row of rows) {
			if (!row.id || ids.has(row.id)) continue;
			if (ids.size === DONOR_SEARCH_MAX) return { ids: [...ids], truncated: true };
			ids.add(row.id);
		}
		onProgress?.(ids.size);
		const last = rows.at(-1);
		if (rows.length < DONOR_NAME_IDS_PAGE_SIZE || !last?.id) {
			return { ids: [...ids], truncated: false };
		}
		after = { key: last.key, id: last.id };
	}
}
