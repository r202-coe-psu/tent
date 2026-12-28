import { describe, expect, it, vi } from 'vitest';
import { ANY_LEDGER_FILTER } from '../domain/ledger-query';
import type { StockLedger } from '../domain/operations';
import { readLedgerForExport } from './ledger-export';

function ledger(size: number, ref: (i: number) => string | null = () => null) {
	return {
		findLedgerPage: vi.fn(
			async (_: unknown, { limit, bookmark }: { limit: number; bookmark?: string | null }) => {
				const start = Number(bookmark ?? 0);
				const rowCount = Math.max(0, Math.min(limit, size - start));
				return {
					entries: Array.from({ length: rowCount }, (_v, i) => ({
						_id: `stock_ledger:${start + i}`,
						ref_id: ref(start + i)
					})) as StockLedger[],
					rowCount,
					bookmark: rowCount ? String(start + rowCount) : null
				};
			}
		),
		listLedgerRefDocs: vi.fn(async (ids: readonly string[]) =>
			ids.map((_id) => ({ _id, type: 'donation', donor: { name: `ผู้ให้ ${_id}` } }))
		)
	};
}

describe('readLedgerForExport', () => {
	it('reads every row, 200 at a time, and reports progress', async () => {
		const repo = ledger(450);
		const onProgress = vi.fn();
		const result = await readLedgerForExport(repo, ANY_LEDGER_FILTER, { onProgress });
		expect(result?.entries).toHaveLength(450);
		expect(result?.truncated).toBe(false);
		expect(onProgress.mock.calls).toEqual([[200], [400], [450]]);
		expect(repo.findLedgerPage.mock.calls.every(([, o]) => o.limit === 200)).toBe(true);
	});

	it('labels the rows with their source documents, reading each document once', async () => {
		const repo = ledger(400, (i) => (i % 2 ? 'donation:a' : 'distribution_log:x'));
		const result = await readLedgerForExport(repo, ANY_LEDGER_FILTER);
		expect(repo.listLedgerRefDocs).toHaveBeenCalledExactlyOnceWith(['donation:a']);
		expect(result?.refLabels.get('donation:a')).toBe('ผู้บริจาค ผู้ให้ donation:a');
	});

	it('stops at the cap and says so; exactly the cap is complete', async () => {
		const over = await readLedgerForExport(ledger(301), ANY_LEDGER_FILTER, { max: 300 });
		expect(over).toMatchObject({ truncated: true });
		expect(over?.entries).toHaveLength(300);
		const exact = await readLedgerForExport(ledger(300), ANY_LEDGER_FILTER, { max: 300 });
		expect(exact).toMatchObject({ truncated: false });
		expect(exact?.entries).toHaveLength(300);
	});

	it('gives nothing when cancelled or when a later read fails', async () => {
		const options = { isCancelled: () => true };
		expect(await readLedgerForExport(ledger(450), ANY_LEDGER_FILTER, options)).toBeNull();
		const repo = ledger(450);
		repo.listLedgerRefDocs.mockRejectedValue(new Error('down'));
		repo.findLedgerPage.mockImplementationOnce(async () => {
			throw new Error('down');
		});
		await expect(readLedgerForExport(repo, ANY_LEDGER_FILTER)).rejects.toThrow('down');
	});
});
