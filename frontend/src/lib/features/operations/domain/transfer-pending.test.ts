import { describe, expect, it } from 'vitest';
import {
	countPendingTransfers,
	isTransferPending,
	mergeTransferPages,
	newestTransfersFirst,
	nextTransferSkip,
	TRANSFER_PAGE_SIZE
} from './transfer-pending';
import type { TransferStatus } from './operations';

const t = (from: string, to: string, status: TransferStatus) => ({
	from_shelter: from,
	to_shelter: to,
	status
});

describe('isTransferPending', () => {
	it('outgoing: requested and disputed need us, the rest do not', () => {
		expect(isTransferPending(t('A', 'B', 'requested'), 'A')).toBe(true);
		expect(isTransferPending(t('A', 'B', 'disputed'), 'A')).toBe(true);
		expect(isTransferPending(t('A', 'B', 'shipped'), 'A')).toBe(false);
		expect(isTransferPending(t('A', 'B', 'received'), 'A')).toBe(false);
		expect(isTransferPending(t('A', 'B', 'cancelled'), 'A')).toBe(false);
	});

	it('incoming: only shipped needs us', () => {
		expect(isTransferPending(t('B', 'A', 'shipped'), 'A')).toBe(true);
		expect(isTransferPending(t('B', 'A', 'requested'), 'A')).toBe(false);
		expect(isTransferPending(t('B', 'A', 'disputed'), 'A')).toBe(false);
	});

	it('ignores transfers between other shelters', () => {
		expect(isTransferPending(t('B', 'C', 'requested'), 'A')).toBe(false);
	});
});

describe('countPendingTransfers', () => {
	it('counts only the pending ones', () => {
		expect(
			countPendingTransfers(
				[
					t('A', 'B', 'requested'),
					t('B', 'A', 'shipped'),
					t('A', 'B', 'received'),
					t('B', 'A', 'requested')
				],
				'A'
			)
		).toBe(2);
	});

	it('is 0 for none', () => {
		expect(countPendingTransfers([], 'A')).toBe(0);
	});
});

describe('nextTransferSkip (#949)', () => {
	it('skips past every loaded row while pages come back full', () => {
		const page = Array.from({ length: 3 }, (_, i) => i);
		expect(nextTransferSkip(page, [page, page], 3)).toBe(6);
	});

	it('stops after a short page', () => {
		expect(nextTransferSkip([1], [[1, 2, 3], [1]], 3)).toBeUndefined();
	});

	it('defaults to the 50-row page', () => {
		const full = Array.from({ length: TRANSFER_PAGE_SIZE }, (_, i) => i);
		expect(nextTransferSkip(full, [full])).toBe(50);
	});
});

describe('mergeTransferPages (#949)', () => {
	it('drops a row a later page repeats after a new transfer shifted the skip window', () => {
		const a = { _id: 'stock_transfer:a' };
		const b = { _id: 'stock_transfer:b' };
		const c = { _id: 'stock_transfer:c' };

		expect(
			mergeTransferPages([
				[a, b],
				[b, c]
			]).map((t) => t._id)
		).toEqual(['stock_transfer:a', 'stock_transfer:b', 'stock_transfer:c']);
	});
});

describe('newestTransfersFirst (#949)', () => {
	it('orders transfers of every status by created_at, newest first', () => {
		const rows = [
			{ _id: 'requested-old', created_at: '2026-12-01T00:00:00.000Z' },
			{ _id: 'disputed-new', created_at: '2026-12-03T00:00:00.000Z' },
			{ _id: 'shipped-mid', created_at: '2026-12-02T00:00:00.000Z' }
		];

		expect(newestTransfersFirst(rows).map((t) => t._id)).toEqual([
			'disputed-new',
			'shipped-mid',
			'requested-old'
		]);
	});
});
