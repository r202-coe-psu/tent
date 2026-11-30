import { describe, expect, it } from 'vitest';
import {
	formatAgeInStock,
	formatItemAgeLine,
	formatLotClockLine,
	formatThaiDuration,
	formatTimeSinceProduced,
	formatTimeUntilExpiry,
	summarizeItemLotAge,
	timeUntilExpiryMs
} from './lot-age';
import type { StockLotBalance } from './operations';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

describe('formatThaiDuration', () => {
	it('shows เพิ่งเข้า for under two minutes', () => {
		expect(formatThaiDuration(30_000)).toBe('เพิ่งเข้า');
		expect(formatThaiDuration(119_000)).toBe('เพิ่งเข้า');
	});

	it('formats minutes only under an hour', () => {
		expect(formatThaiDuration(5 * 60_000)).toBe('5 นาที');
	});

	it('formats hours and optional minutes', () => {
		expect(formatThaiDuration(2 * HOUR)).toBe('2 ชม.');
		expect(formatThaiDuration(2 * HOUR + 15 * 60_000)).toBe('2 ชม. 15 นาที');
	});

	it('formats days and optional hours', () => {
		expect(formatThaiDuration(DAY)).toBe('1 วัน');
		expect(formatThaiDuration(DAY + 5 * HOUR)).toBe('1 วัน 5 ชม.');
		expect(formatThaiDuration(3 * DAY)).toBe('3 วัน');
	});

	it('uses absolute value for negative input', () => {
		expect(formatThaiDuration(-(DAY + HOUR))).toBe('1 วัน 1 ชม.');
	});
});

describe('age / produced / expiry helpers', () => {
	const now = Date.parse('2026-09-26T12:00:00.000Z');

	it('formats age in stock from received_at', () => {
		expect(formatAgeInStock('2026-09-23T12:00:00.000Z', now)).toBe('3 วัน');
		expect(formatAgeInStock('2026-09-26T10:55:00.000Z', now)).toBe('1 ชม.');
	});

	it('drops hours from age in stock once a day has passed', () => {
		expect(formatAgeInStock('2026-09-23T07:00:00.000Z', now)).toBe('3 วัน');
		expect(formatAgeInStock('2026-09-25T14:34:00.000Z', now)).toBe('21 ชม.');
	});

	it('formats time since produced', () => {
		expect(formatTimeSinceProduced('2026-09-24T12:00:00.000Z', now)).toBe('2 วัน');
	});

	it('formats time until expiry and expired state', () => {
		expect(formatTimeUntilExpiry('2026-10-08T12:00:00.000Z', now)).toBe('12 วัน');
		expect(formatTimeUntilExpiry('2026-09-25T12:00:00.000Z', now)).toBe('หมดอายุแล้ว 1 วัน');
		expect(timeUntilExpiryMs('2026-09-25T12:00:00.000Z', now)).toBe(-DAY);
	});

	it('counts whole days once a day or more is left or past, dropping the hours', () => {
		const at = (ms: number) => new Date(now + ms).toISOString();
		expect(formatTimeUntilExpiry(at(336 * DAY + 21 * HOUR), now)).toBe('336 วัน');
		expect(formatTimeUntilExpiry(at(-(26 * DAY + 20 * HOUR)), now)).toBe('หมดอายุแล้ว 26 วัน');
	});

	it('keeps hours or minutes when less than a day is left or past', () => {
		const at = (ms: number) => new Date(now + ms).toISOString();
		expect(formatTimeUntilExpiry(at(6 * HOUR + 30 * 60_000), now)).toBe('6 ชม.');
		expect(formatTimeUntilExpiry(at(-5 * HOUR), now)).toBe('หมดอายุแล้ว 5 ชม.');
		expect(formatTimeUntilExpiry(at(40 * 60_000), now)).toBe('40 นาที');
		expect(formatTimeUntilExpiry(at(-30_000), now)).toBe('หมดอายุแล้ว');
	});

	it('returns null for invalid timestamps', () => {
		expect(formatAgeInStock('not-a-date', now)).toBeNull();
		expect(formatTimeSinceProduced('bad', now)).toBeNull();
		expect(formatTimeUntilExpiry('bad', now)).toBeNull();
	});
});

describe('bare-date expiry (CR-195)', () => {
	it('counts down to 00:00 Bangkok of the next day', () => {
		const now = Date.parse('2026-10-23T23:00:00+07:00');
		expect(timeUntilExpiryMs('2026-10-23', now)).toBe(HOUR);
		expect(timeUntilExpiryMs('2026-10-23', Date.parse('2026-10-24T01:00:00+07:00'))).toBe(-HOUR);
	});
});

describe('summarizeItemLotAge', () => {
	const now = Date.parse('2026-09-26T12:00:00.000Z');

	function lot(
		partial: Partial<StockLotBalance> & Pick<StockLotBalance, 'lot_ref'>
	): StockLotBalance {
		return {
			item_id: 'item:water',
			unit: 'pack',
			qty: '10',
			received_at: '2026-09-23T12:00:00.000Z',
			...partial
		};
	}

	it('picks the nearest expiry across bare dates and offset datetimes', () => {
		const bangkokMorning = Date.parse('2026-10-23T08:00:00+07:00');
		const summary = summarizeItemLotAge(
			[
				lot({ lot_ref: 'a', lot: { expiry: '2026-10-23' } }),
				lot({ lot_ref: 'b', lot: { expiry: '2026-10-23T12:00:00+07:00' } })
			],
			bangkokMorning
		);
		expect(summary.untilExpiry).toBe('4 ชม.');
	});

	it('picks oldest received, nearest expiry, oldest produced among remaining lots', () => {
		const summary = summarizeItemLotAge(
			[
				lot({
					lot_ref: 'stock_ledger:a',
					qty: '5',
					received_at: '2026-09-20T12:00:00.000Z',
					lot: { expiry: '2026-10-10T00:00:00.000Z', produced_at: '2026-09-18T12:00:00.000Z' }
				}),
				lot({
					lot_ref: 'stock_ledger:b',
					qty: '3',
					received_at: '2026-09-24T12:00:00.000Z',
					lot: { expiry: '2026-10-01T00:00:00.000Z', produced_at: '2026-09-22T12:00:00.000Z' }
				}),
				lot({
					lot_ref: 'stock_ledger:empty',
					qty: '0',
					received_at: '2026-09-01T12:00:00.000Z',
					lot: { expiry: '2026-09-15T00:00:00.000Z', produced_at: '2026-08-01T12:00:00.000Z' }
				})
			],
			now
		);

		expect(summary.inStock).toBe('6 วัน');
		expect(summary.untilExpiry).toBe('4 วัน');
		expect(summary.sinceProduced).toBe('8 วัน');
	});

	it('omits clocks when data is missing', () => {
		expect(
			summarizeItemLotAge([lot({ lot_ref: 'stock_ledger:x', lot: { note: 'Zone A' } })], now)
		).toEqual({ inStock: '3 วัน' });
	});

	it('formats row and lot picker lines', () => {
		const summary = { inStock: '3 วัน', untilExpiry: '12 วัน', sinceProduced: '2 วัน' };
		expect(formatItemAgeLine(summary)).toBe('ในคลัง 3 วัน · หมดอายุใน 12 วัน · จากผลิต 2 วัน');

		expect(
			formatLotClockLine(
				{
					received_at: '2026-09-26T07:00:00.000Z',
					lot: {
						produced_at: '2026-09-24T12:00:00.000Z',
						expiry: '2026-10-01T12:00:00.000Z'
					}
				},
				now
			)
		).toBe('ในคลัง 5 ชม. · จากผลิต 2 วัน · หมดอายุใน 5 วัน');
	});

	it('leaves out "จากผลิต" when the produced date is only the receive time filled in', () => {
		expect(
			formatLotClockLine(
				{
					received_at: '2026-09-25T12:00:00.000Z',
					lot: { produced_at: '2026-09-25T12:00:00.000Z', expiry: '2026-10-01T12:00:00.000Z' }
				},
				now
			)
		).toBe('ในคลัง 1 วัน · หมดอายุใน 5 วัน');
	});

	it('reads a lot received just now as เพิ่งเข้าคลัง, not ในคลัง เพิ่งเข้า', () => {
		expect(formatLotClockLine({ received_at: new Date(now - 30_000).toISOString() }, now)).toBe(
			'เพิ่งเข้าคลัง'
		);
	});

	it('shows an expired lot without the "หมดอายุใน" prefix', () => {
		expect(
			formatLotClockLine(
				{ received_at: '2026-09-26T07:00:00.000Z', lot: { expiry: '2026-09-20T12:00:00.000Z' } },
				now
			)
		).toBe('ในคลัง 5 ชม. · หมดอายุแล้ว 6 วัน');
		expect(formatItemAgeLine({ untilExpiry: 'หมดอายุแล้ว 6 วัน' })).toBe('หมดอายุแล้ว 6 วัน');
	});
});
