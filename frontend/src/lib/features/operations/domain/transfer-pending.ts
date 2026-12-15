import type { StockTransfer, TransferStatus } from './operations';

/** One page of the transfer history list (#949). */
export const TRANSFER_PAGE_SIZE = 50;

/** Every status `isTransferPending` can match — query these instead of paging the history (#949). */
export const PENDING_TRANSFER_STATUSES = [
	'requested',
	'disputed',
	'shipped'
] as const satisfies readonly TransferStatus[];

/** `skip` for the next history page, or `undefined` once a short page shows the end. */
export function nextTransferSkip(
	lastPage: readonly unknown[],
	allPages: readonly (readonly unknown[])[],
	pageSize = TRANSFER_PAGE_SIZE
): number | undefined {
	if (lastPage.length < pageSize) return undefined;
	return allPages.reduce((n, page) => n + page.length, 0);
}

/**
 * Transfers that need THIS shelter to act (the buttons `TransferList` offers):
 * outgoing and still `requested` (approve / dispute / cancel), outgoing and
 * `disputed` (resume), or incoming and `shipped` (confirm receipt).
 */
export function isTransferPending(
	transfer: Pick<StockTransfer, 'from_shelter' | 'to_shelter' | 'status'>,
	ownShelter: string
): boolean {
	if (transfer.from_shelter === ownShelter) {
		return transfer.status === 'requested' || transfer.status === 'disputed';
	}
	return transfer.to_shelter === ownShelter && transfer.status === 'shipped';
}

export function countPendingTransfers(
	transfers: readonly Pick<StockTransfer, 'from_shelter' | 'to_shelter' | 'status'>[],
	ownShelter: string
): number {
	return transfers.filter((t) => isTransferPending(t, ownShelter)).length;
}

/**
 * History pages joined into one list, each `_id` once: a transfer created between two page
 * loads shifts the `skip` window, so the next page repeats the last row of the one before.
 */
export function mergeTransferPages<T extends { _id: string }>(
	pages: readonly (readonly T[])[]
): T[] {
	return [...new Map(pages.flat().map((t) => [t._id, t] as const)).values()];
}

/** Newest first, across statuses fetched one list each. */
export function newestTransfersFirst<T extends { created_at: string }>(
	transfers: readonly T[]
): T[] {
	return [...transfers].sort((a, b) => b.created_at.localeCompare(a.created_at));
}
