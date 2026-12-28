import { describe, expect, it, vi } from 'vitest';
import { ANY_LEDGER_FILTER } from '../domain/ledger-query';
import type { StockLedger } from '../domain/operations';
import { readLedgerPage, type LedgerPage } from './ledger-page';

/** A ledger of `size` rows whose bookmark is the number of rows before it. */
function ledger(size: number) {
	const from = (bookmark: string | null | undefined) => Number(bookmark ?? 0);
	return {
		findLedgerPage: vi.fn(
			async (_: unknown, { limit, bookmark }: { limit: number; bookmark?: string | null }) => {
				const start = from(bookmark);
				const rowCount = Math.max(0, Math.min(limit, size - start));
				return {
					entries: Array.from({ length: rowCount }, (_v, i) => ({
						_id: `stock_ledger:${start + i + 1}`
					})) as StockLedger[],
					rowCount,
					bookmark: rowCount ? String(start + rowCount) : null
				};
			}
		),
		findLedgerBookmark: vi.fn(async (_: unknown, skip: number) => {
			const rowCount = Math.min(skip, size);
			return { rowCount, bookmark: rowCount ? String(rowCount) : null };
		})
	};
}
const read = (repo: ReturnType<typeof ledger>, page: number, cache?: Map<number, LedgerPage>) =>
	readLedgerPage(repo, ANY_LEDGER_FILTER, page, 50, (n) => cache?.get(n));
const ids = (page: LedgerPage) => [page.entries.at(0)?._id, page.entries.at(-1)?._id];

describe('readLedgerPage', () => {
	it('reads page 1 in one request', async () => {
		const repo = ledger(120);
		const page = await read(repo, 1);
		expect(page).toMatchObject({ page: 1, hasNext: true });
		expect(ids(page)).toEqual(['stock_ledger:1', 'stock_ledger:50']);
		expect(repo.findLedgerBookmark).not.toHaveBeenCalled();
	});

	it('continues from the bookmark of the page before', async () => {
		const repo = ledger(120);
		const page = await read(repo, 2, new Map([[1, await read(repo, 1)]]));
		expect(ids(page)).toEqual(['stock_ledger:51', 'stock_ledger:100']);
		expect(repo.findLedgerBookmark).not.toHaveBeenCalled();
	});

	it('opens page n directly with one read of ids and one of the page', async () => {
		const repo = ledger(120);
		const page = await read(repo, 3);
		expect(page).toMatchObject({ page: 3, hasNext: false });
		expect(ids(page)).toEqual(['stock_ledger:101', 'stock_ledger:120']);
		expect(repo.findLedgerBookmark).toHaveBeenCalledExactlyOnceWith(ANY_LEDGER_FILTER, 100);
		expect(repo.findLedgerPage).toHaveBeenCalledTimes(1);
	});

	it.each([
		[120, 9, 3, 'stock_ledger:101'],
		[100, 3, 2, 'stock_ledger:51'],
		[30, 2, 1, 'stock_ledger:1'],
		[0, 4, 1, undefined]
	])('%i rows, page %i asked: shows the last page %i', async (size, asked, shown, first) => {
		const page = await read(ledger(size), asked);
		expect(page).toMatchObject({ page: shown, hasNext: false });
		expect(ids(page)[0]).toBe(first);
	});

	it('stays on a full last page when the next one turns out empty', async () => {
		const repo = ledger(50);
		const first = await read(repo, 1);
		expect(first.hasNext).toBe(true);
		expect(await read(repo, 2, new Map([[1, first]]))).toEqual({ ...first, hasNext: false });
	});

	it('does not continue from a cached page that was really another page', async () => {
		const repo = ledger(120);
		const last = await read(repo, 9);
		await read(repo, 10, new Map([[9, last]]));
		expect(repo.findLedgerBookmark).toHaveBeenCalledWith(ANY_LEDGER_FILTER, 450);
	});
});
