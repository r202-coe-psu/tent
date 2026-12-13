import { describe, expect, it, vi } from 'vitest';
import { listPendingTransfers } from './queries';
import type { StockTransfer, TransferFilter } from '../domain/operations';

function transfer(i: number, status: StockTransfer['status'], from = 'A', to = 'B') {
	return {
		_id: `stock_transfer:${i}`,
		from_shelter: from,
		to_shelter: to,
		status,
		created_at: new Date(Date.UTC(2026, 11, 1) + i * 60_000).toISOString()
	} as StockTransfer;
}

describe('listPendingTransfers (#949)', () => {
	it('counts pending transfers beyond the first 50, querying each pending status', async () => {
		const requested = Array.from({ length: 60 }, (_, i) => transfer(i, 'requested'));
		const listTransfers = vi.fn(async (f: TransferFilter) =>
			f.status === 'requested' ? requested : []
		);

		const pending = await listPendingTransfers(listTransfers, 'A');

		expect(pending).toHaveLength(60);
		expect(listTransfers.mock.calls.map(([f]) => f.status).sort()).toEqual([
			'disputed',
			'requested',
			'shipped'
		]);
		for (const [f] of listTransfers.mock.calls) expect(f.limit).toBe(1000);
	});

	it('drops transfers that wait on the other shelter', async () => {
		const listTransfers = vi.fn(async (f: TransferFilter) =>
			f.status === 'shipped'
				? [transfer(1, 'shipped', 'A', 'B'), transfer(2, 'shipped', 'B', 'A')]
				: []
		);

		const pending = await listPendingTransfers(listTransfers, 'A');

		expect(pending.map((t) => t._id)).toEqual(['stock_transfer:2']);
	});

	it('orders pending transfers newest first across statuses, not grouped by status', async () => {
		const listTransfers = vi.fn(async (f: TransferFilter) => {
			if (f.status === 'requested') return [transfer(1, 'requested')];
			if (f.status === 'disputed') return [transfer(3, 'disputed')];
			return [transfer(2, 'shipped', 'B', 'A')];
		});

		const pending = await listPendingTransfers(listTransfers, 'A');

		expect(pending.map((t) => t._id)).toEqual([
			'stock_transfer:3',
			'stock_transfer:2',
			'stock_transfer:1'
		]);
	});
});
