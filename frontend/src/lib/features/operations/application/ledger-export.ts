import type { LedgerFilter } from '../domain/ledger-query';
import { labelledLedgerRefIds, ledgerRefLabels } from '../domain/ledger-ref';
import type { StockLedger } from '../domain/operations';
import type { OperationsRepository } from '../data/operations.repository';

const EXPORT_ROWS_PER_READ = 200;

/** Most rows one CSV holds: about 30 seconds of reading (CR-281 part C). */
export const LEDGER_EXPORT_MAX = 50_000;

export interface LedgerExport {
	entries: StockLedger[];
	/** Labels of the documents the rows point at. */
	refLabels: Map<string, string>;
	/** More rows matched than the file may hold. */
	truncated: boolean;
}

/**
 * Every row `filter` matches, newest first, with the labels its CSV lines show. `null` when
 * `isCancelled` turns true on the way (the user left the page).
 */
export async function readLedgerForExport(
	repo: Pick<OperationsRepository, 'findLedgerPage' | 'listLedgerRefDocs'>,
	filter: LedgerFilter,
	options: {
		onProgress?: (rowsRead: number) => void;
		isCancelled?: () => boolean;
		max?: number;
	} = {}
): Promise<LedgerExport | null> {
	const max = options.max ?? LEDGER_EXPORT_MAX;
	const entries: StockLedger[] = [];
	const refLabels = new Map<string, string>();
	const askedRefs = new Set<string>();
	let rowsRead = 0;
	let bookmark: string | null = null;
	for (;;) {
		const limit: number = Math.min(EXPORT_ROWS_PER_READ, max - rowsRead);
		const page = await repo.findLedgerPage(filter, { limit, bookmark });
		const refs = labelledLedgerRefIds(page.entries.flatMap((e) => (e.ref_id ? [e.ref_id] : [])));
		const missing = refs.filter((id) => !askedRefs.has(id));
		if (missing.length > 0) {
			for (const [id, label] of ledgerRefLabels(await repo.listLedgerRefDocs(missing))) {
				refLabels.set(id, label);
			}
			for (const id of missing) askedRefs.add(id);
		}
		if (options.isCancelled?.()) return null;
		entries.push(...page.entries);
		rowsRead += page.rowCount;
		options.onProgress?.(rowsRead);
		if (page.rowCount < limit || !page.bookmark) return { entries, refLabels, truncated: false };
		bookmark = page.bookmark;
		if (rowsRead >= max) {
			const { rowCount } = await repo.findLedgerPage(filter, { limit: 1, bookmark });
			return { entries, refLabels, truncated: rowCount > 0 };
		}
	}
}
