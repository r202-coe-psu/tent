import type { LedgerFilter } from '../domain/ledger-query';
import type { StockLedger } from '../domain/operations';
import type { OperationsRepository } from '../data/operations.repository';

/** Far above any real shelter; keeps a mistyped `?lpage=` from asking for a number CouchDB refuses. */
const MAX_PAGE = 20_000;

export interface LedgerPage {
	entries: StockLedger[];
	/** The page these rows are — an earlier one than asked for when the rows end before it. */
	page: number;
	/** A full page says there may be a next one. */
	hasNext: boolean;
	bookmark: string | null;
}

type LedgerReader = Pick<OperationsRepository, 'findLedgerPage' | 'findLedgerBookmark'>;

/**
 * Page `asked` of the rows `filter` matches. It continues from the bookmark of the page before
 * when `cached` has it; without one (a shared link, a reload, a jump by page number) one read of
 * just the ids finds the bookmark first. Never `skip`. Past the end it answers the last page.
 */
export async function readLedgerPage(
	repo: LedgerReader,
	filter: LedgerFilter,
	asked: number,
	pageSize: number,
	cached: (page: number) => LedgerPage | undefined = () => undefined
): Promise<LedgerPage> {
	const read = async (page: number, bookmark: string | null): Promise<LedgerPage | null> => {
		const found = await repo.findLedgerPage(filter, { limit: pageSize, bookmark });
		if (found.rowCount === 0) return null;
		return {
			entries: found.entries,
			page,
			hasNext: found.rowCount === pageSize,
			bookmark: found.bookmark
		};
	};
	const nothing: LedgerPage = { entries: [], page: 1, hasNext: false, bookmark: null };

	const page = Math.min(asked, MAX_PAGE);
	if (page <= 1) return (await read(1, null)) ?? nothing;

	const before = cached(page - 1);
	if (before?.page === page - 1 && before.hasNext && before.bookmark) {
		// Empty when the page before ended exactly at the last row: stay on it.
		return (await read(page, before.bookmark)) ?? { ...before, hasNext: false };
	}

	const skip = (page - 1) * pageSize;
	const { rowCount, bookmark } = await repo.findLedgerBookmark(filter, skip);
	if (rowCount === skip) {
		const found = await read(page, bookmark);
		if (found) return found;
	}
	const last = Math.max(1, Math.ceil(rowCount / pageSize));
	const start =
		last === 1 ? null : (await repo.findLedgerBookmark(filter, (last - 1) * pageSize)).bookmark;
	return { ...((await read(last, start)) ?? nothing), hasNext: false };
}
