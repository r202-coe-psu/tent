import { formatThaiShortDate } from '$lib/utils/date';
import { describe, expect, it } from 'vitest';
import type { StockLotBalance } from '../../domain/operations';
import { buildLotRows } from './lot-view';

const DAY = 86_400_000;
const NOW = Date.parse('2026-10-02T00:00:00.000Z');
const iso = (offsetDays: number) => new Date(NOW + offsetDays * DAY).toISOString();

function lot(over: Partial<StockLotBalance> & { lot_ref: string }): StockLotBalance {
	return {
		item_id: 'item_master:rice',
		unit: 'ถุง',
		qty: '10',
		received_at: iso(-10),
		...over
	};
}

describe('buildLotRows', () => {
	it('orders lots by consumption order (earliest expiry first)', () => {
		const rows = buildLotRows(
			[
				lot({ lot_ref: 'late', lot: { expiry: iso(30) } }),
				lot({ lot_ref: 'soon', lot: { expiry: iso(5) } })
			],
			[],
			NOW
		);
		expect(rows.map((r) => r.lotRef)).toEqual(['soon', 'late']);
	});

	it('marks only the first lot as next', () => {
		const rows = buildLotRows(
			[
				lot({ lot_ref: 'a', lot: { expiry: iso(5) } }),
				lot({ lot_ref: 'b', lot: { expiry: iso(30) } })
			],
			[],
			NOW
		);
		expect(rows.map((r) => r.isNext)).toEqual([true, false]);
	});

	it('skips an expired lot when picking the next one', () => {
		const rows = buildLotRows(
			[
				lot({ lot_ref: 'old', lot: { expiry: iso(-2) } }),
				lot({ lot_ref: 'fresh', lot: { expiry: iso(20) } })
			],
			[],
			NOW
		);
		// expired lots are never picked automatically, so they list after usable ones (FR-A4)
		expect(rows[0]).toMatchObject({ lotRef: 'fresh', isExpired: false, isNext: true });
		expect(rows[1]).toMatchObject({ lotRef: 'old', isExpired: true, isNext: false });
	});

	it('AC-A7: a lot past its shelf life is expired, not next, and says to adjust it out', () => {
		const items = new Map([['item_master:rice', { storage_type: 'DRY', shelf_life_days: 30 }]]);
		const rows = buildLotRows(
			[
				lot({ lot_ref: 'stale', received_at: iso(-60) }),
				lot({ lot_ref: 'soon', received_at: iso(-5), lot: { expiry: iso(3) } })
			],
			[],
			NOW,
			items
		);
		expect(rows.map((r) => r.lotRef)).toEqual(['soon', 'stale']);
		expect(rows[0].isNext).toBe(true);
		expect(rows[1]).toMatchObject({
			isExpired: true,
			isNext: false,
			reason: 'หมดอายุแล้ว — ปรับยอดออก'
		});
	});

	it('marks nothing as next when every lot has expired', () => {
		const rows = buildLotRows([lot({ lot_ref: 'old', lot: { expiry: iso(-1) } })], [], NOW);
		expect(rows.some((r) => r.isNext)).toBe(false);
	});

	it('drops lots with no quantity left', () => {
		const rows = buildLotRows(
			[lot({ lot_ref: 'empty', qty: '0' }), lot({ lot_ref: 'left', qty: '4' })],
			[],
			NOW
		);
		expect(rows.map((r) => r.lotRef)).toEqual(['left']);
	});

	it('leaves expiry empty for a lot without one', () => {
		const [row] = buildLotRows([lot({ lot_ref: 'a' })], [], NOW);
		expect(row.expiry).toBeNull();
		expect(row.isExpired).toBe(false);
		expect(row.isNext).toBe(true);
	});

	it('resolves the storage name from the current storage point', () => {
		const [row] = buildLotRows(
			[lot({ lot_ref: 'a', lot: { storage_point_id: 'sp1', storage_zone: 'old name' } })],
			[{ id: 'sp1', name: 'ห้องเย็น' }],
			NOW
		);
		expect(row.storageName).toBe('ห้องเย็น');
	});

	it("shows what the lot's storage point can hold (#647 AC3)", () => {
		const points = [{ id: 'sp1', name: 'ห้องเย็น', typeLabels: ['อาหารแช่เย็น/แข็ง', 'ยา'] }];
		const rows = buildLotRows(
			[
				lot({ lot_ref: 'a', lot: { storage_point_id: 'sp1' } }),
				lot({ lot_ref: 'b', lot: { storage_point_id: 'gone', storage_zone: 'จุดที่ลบแล้ว' } }),
				lot({ lot_ref: 'c' })
			],
			points,
			NOW
		);
		const types = Object.fromEntries(rows.map((r) => [r.lotRef, r.storageTypes]));
		expect(types).toEqual({ a: 'อาหารแช่เย็น/แข็ง, ยา', b: null, c: null });
	});

	it('puts a lot expiring in 3 days before long-stored dry stock without expiry (AC-A3)', () => {
		const rows = buildLotRows(
			[
				lot({ lot_ref: 'dry', received_at: iso(-365) }),
				lot({ lot_ref: 'urgent', received_at: iso(-30), lot: { expiry: iso(3) } })
			],
			[],
			NOW
		);
		expect(rows.map((r) => r.lotRef)).toEqual(['urgent', 'dry']);
		expect(rows[0].isNext).toBe(true);
	});

	it('gives each lot its priority reason (FR-A6)', () => {
		const rows = buildLotRows(
			[
				lot({ lot_ref: 'urgent', received_at: iso(-30), lot: { expiry: iso(3) } }),
				lot({ lot_ref: 'dry', received_at: iso(-200) }),
				lot({ lot_ref: 'gone', received_at: iso(-5), lot: { expiry: iso(-1) } })
			],
			[],
			NOW
		);
		expect(Object.fromEntries(rows.map((r) => [r.lotRef, r.reason]))).toEqual({
			urgent: 'หมดอายุอีก 3 วัน (เร่งด่วน)',
			dry: 'อยู่ในคลัง 200 วัน',
			gone: 'หมดอายุแล้ว — ปรับยอดออก'
		});
	});

	it('uses the item shelf life and storage type when supplied', () => {
		const itemsById = new Map([['item_master:rice', { shelf_life_days: 5 }]]);
		const [row] = buildLotRows([lot({ lot_ref: 'a', received_at: iso(-1) })], [], NOW, itemsById);
		expect(row.reason).toBe('อายุเก็บรักษาเหลือ 4 วัน (เร่งด่วน)');
	});

	it('#855: lists a negative lot last, flagged, never as next', () => {
		const rows = buildLotRows(
			[
				lot({ lot_ref: 'neg', qty: '-3', lot: { expiry: iso(1) } }),
				lot({ lot_ref: 'ok', lot: { expiry: iso(30) } })
			],
			[],
			NOW
		);
		expect(rows.map((r) => [r.lotRef, r.isNegative, r.isNext])).toEqual([
			['ok', false, true],
			['neg', true, false]
		]);
		expect(rows[1].qty).toBe('-3');
	});
});

describe('buildLotRows lot number (#1069)', () => {
	it('carries the lot number through so the card can show it', () => {
		const rows = buildLotRows(
			[lot({ lot_ref: 'a', lot: { lot_no: 'L-261020-001', expiry: iso(5) } })],
			[],
			NOW
		);

		expect(rows[0].lotNo).toBe('L-261020-001');
	});

	it('is null for a row written before lot numbers existed', () => {
		const rows = buildLotRows([lot({ lot_ref: 'legacy', lot: { expiry: iso(5) } })], [], NOW);

		expect(rows[0].lotNo).toBeNull();
	});

	it('is null when the row has no lot block at all', () => {
		const rows = buildLotRows([lot({ lot_ref: 'bare' })], [], NOW);

		expect(rows[0].lotNo).toBeNull();
	});

	it('keeps the number on an overdrawn lot, which is the one staff must go and fix', () => {
		const rows = buildLotRows(
			[lot({ lot_ref: 'neg', qty: '-2', lot: { lot_no: 'L-261020-009' } })],
			[],
			NOW
		);

		expect(rows[0]).toMatchObject({ isNegative: true, lotNo: 'L-261020-009' });
	});
});

describe('buildLotRows self-purchased badge (schema_v 7)', () => {
	it('marks only the lots whose ref is in the self-purchased set', () => {
		const rows = buildLotRows(
			[lot({ lot_ref: 'bought' }), lot({ lot_ref: 'donated' })],
			[],
			NOW,
			undefined,
			new Set(['bought'])
		);
		expect(Object.fromEntries(rows.map((r) => [r.lotRef, r.isSelfPurchased]))).toEqual({
			bought: true,
			donated: false
		});
	});

	it('reads as not self-purchased when no set is given (old callers, old rows)', () => {
		const [row] = buildLotRows([lot({ lot_ref: 'a' })], [], NOW);
		expect(row.isSelfPurchased).toBe(false);
	});

	it('flags an overdrawn self-purchased lot too', () => {
		const [row] = buildLotRows(
			[lot({ lot_ref: 'neg', qty: '-2' })],
			[],
			NOW,
			undefined,
			new Set(['neg'])
		);
		expect(row.isNegative).toBe(true);
		expect(row.isSelfPurchased).toBe(true);
	});
});

describe('buildLotRows expiry info', () => {
	it('gives a fresh lot the time left with an ok state', () => {
		const [r] = buildLotRows([lot({ lot_ref: 'a', lot: { expiry: iso(30) } })], [], NOW);
		expect(r.expiryState).toBe('ok');
		expect(r.expiryRelative).toMatch(/^อีก .+/);
	});

	it('flags a lot inside the expiring-soon window', () => {
		const [r] = buildLotRows([lot({ lot_ref: 'a', lot: { expiry: iso(3) } })], [], NOW);
		expect(r.expiryState).toBe('expiring');
		expect(r.expiryRelative).toMatch(/^อีก .+/);
	});

	it('keeps an expired lot with stock, flagged expired with how long ago', () => {
		const [r] = buildLotRows([lot({ lot_ref: 'a', lot: { expiry: iso(-2) } })], [], NOW);
		expect(r.expiryState).toBe('expired');
		expect(r.expiryRelative).toMatch(/^หมดอายุแล้ว /);
	});

	it('returns null for a lot without lot.expiry, even with a shelf life configured', () => {
		const items = new Map([['item_master:rice', { storage_type: 'DRY', shelf_life_days: 30 }]]);
		const [r] = buildLotRows([lot({ lot_ref: 'a', received_at: iso(-60) })], [], NOW, items);
		expect(r.expiry).toBeNull();
		expect(r.expiryRelative).toBeNull();
		expect(r.expiryState).toBeNull();
	});

	it('shows the produced date only when staff entered one', () => {
		const [auto] = buildLotRows(
			[lot({ lot_ref: 'a', lot: { produced_at: iso(-10), expiry: iso(30) } })],
			[],
			NOW
		);
		expect(auto.producedDate).toBeNull();
		const [entered] = buildLotRows(
			[lot({ lot_ref: 'b', lot: { produced_at: '2026-09-01', expiry: iso(30) } })],
			[],
			NOW
		);
		expect(entered.producedDate).toBe(formatThaiShortDate('2026-09-01'));
	});

	it('gives the time in stock in whole days', () => {
		const [r] = buildLotRows([lot({ lot_ref: 'a', received_at: iso(-10.6) })], [], NOW);
		expect(r.inStock).toBe('10 วัน');
	});
});
