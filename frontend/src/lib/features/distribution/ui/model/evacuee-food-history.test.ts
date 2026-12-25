import { describe, expect, it } from 'vitest';
import {
	foodHistoryRows,
	formatFoodDay,
	formatFoodTime,
	foodMealName,
	foodRangeDays,
	foodRowsInRange,
	type FoodHistoryLog,
	type FoodHistoryTicket
} from './evacuee-food-history';

const log = (extra: Partial<FoodHistoryLog> = {}): FoodHistoryLog => ({
	_id: 'distribution_log:1',
	ticket_id: 'requisition_ticket:T1',
	item_id: 'item:rice',
	qty: '2',
	recipient_id: 'evacuee:A',
	meal: 'lunch',
	status: 'fulfilled',
	distributed_at: '2026-12-12T05:00:00.000Z',
	...extra
});

const tickets: FoodHistoryTicket[] = [
	{
		_id: 'requisition_ticket:T1',
		requisition_type: 'food',
		items: [{ item_id: 'item:rice', item_name: 'ข้าวกล่อง' }]
	},
	{
		_id: 'requisition_ticket:S1',
		requisition_type: 'supplies',
		items: [{ item_id: 'item:blanket', item_name: 'ผ้าห่ม' }]
	}
];

describe('foodHistoryRows', () => {
	it('sorts by instant, whether or not the timestamps carry milliseconds', () => {
		const rows = foodHistoryRows({
			logs: [
				log({ _id: 'distribution_log:a', distributed_at: '2026-12-12T05:00:00Z' }),
				log({ _id: 'distribution_log:b', distributed_at: '2026-12-12T05:00:00.500Z' })
			],
			tickets
		});
		expect(rows.map((r) => r.id)).toEqual(['distribution_log:b', 'distribution_log:a']);
	});

	it('lists the newest log first with meal, item name from its ticket, qty and status', () => {
		const rows = foodHistoryRows({
			logs: [
				log({ _id: 'distribution_log:old', distributed_at: '2026-12-11T05:00:00.000Z' }),
				log({ _id: 'distribution_log:new', meal: 'dinner', qty: '1' })
			],
			tickets
		});
		expect(rows.map((r) => r.id)).toEqual(['distribution_log:new', 'distribution_log:old']);
		expect(rows[0]).toMatchObject({
			at: '2026-12-12T05:00:00.000Z',
			meal: 'dinner',
			itemName: 'ข้าวกล่อง',
			qty: '1',
			voided: false
		});
	});

	it('keeps a voided log and marks it', () => {
		const rows = foodHistoryRows({ logs: [log({ status: 'voided' })], tickets });
		expect(rows).toHaveLength(1);
		expect(rows[0].voided).toBe(true);
	});

	it('names who collected for the person, and nobody when collected in person', () => {
		const rows = foodHistoryRows({
			logs: [
				log({ _id: 'distribution_log:proxy', collected_by_recipient_id: 'evacuee:B' }),
				log({
					_id: 'distribution_log:self',
					distributed_at: '2026-12-11T05:00:00.000Z'
				})
			],
			tickets
		});
		expect(rows.find((r) => r.id === 'distribution_log:proxy')?.collectedById).toBe('evacuee:B');
		expect(rows.find((r) => r.id === 'distribution_log:self')?.collectedById).toBeUndefined();
	});

	it('leaves out supplies without a meal but keeps a food-ticket log without one', () => {
		const rows = foodHistoryRows({
			logs: [
				log({
					_id: 'distribution_log:blanket',
					ticket_id: 'requisition_ticket:S1',
					item_id: 'item:blanket',
					meal: null
				}),
				log({ _id: 'distribution_log:food-no-meal', meal: null })
			],
			tickets
		});
		expect(rows.map((r) => r.id)).toEqual(['distribution_log:food-no-meal']);
	});

	it('falls back to the item id when the ticket is unknown', () => {
		const rows = foodHistoryRows({
			logs: [log({ ticket_id: 'requisition_ticket:gone' })],
			tickets
		});
		expect(rows[0].itemName).toBe('item:rice');
	});
});

describe('Thai day and time of a log', () => {
	it('writes the Bangkok day with a short Buddhist year and the 24-hour time', () => {
		expect(formatFoodDay('2026-12-10T11:05:00.000Z')).toBe('10 ธ.ค. 69');
		expect(formatFoodTime('2026-12-10T11:05:00.000Z')).toBe('18:05');
	});

	it('rolls over to the next Bangkok day after 17:00 UTC', () => {
		expect(formatFoodDay('2026-12-10T17:30:00.000Z')).toBe('11 ธ.ค. 69');
		expect(formatFoodTime('2026-12-10T17:30:00.000Z')).toBe('00:30');
	});
});

describe('foodMealName', () => {
	it('prefixes a main meal with มื้อ and leaves a snack as it is', () => {
		expect(foodMealName('breakfast')).toBe('มื้อเช้า');
		expect(foodMealName('lunch')).toBe('มื้อกลางวัน');
		expect(foodMealName('dinner')).toBe('มื้อเย็น');
		expect(foodMealName('snack')).toBe('ของว่าง');
	});
});

describe('food history range', () => {
	const NONE = { from: '', to: '' };

	it.each([
		['today', '2026-12-12', '2026-12-12'],
		['7d', '2026-12-06', '2026-12-12'],
		['30d', '2026-11-13', '2026-12-12'],
		['all', '', '']
	] as const)('%s runs from %s to %s', (range, from, to) => {
		expect(foodRangeDays(range, '2026-12-12', NONE)).toEqual({ from, to });
	});

	it('takes the custom days as given', () => {
		const custom = { from: '2026-12-01', to: '' };
		expect(foodRangeDays('custom', '2026-12-12', custom)).toEqual(custom);
	});

	it('goes by the Bangkok day, both ends included', () => {
		const rows = foodHistoryRows({
			logs: [
				log({ _id: 'distribution_log:late', distributed_at: '2026-12-05T17:00:00.000Z' }),
				log({ _id: 'distribution_log:before', distributed_at: '2026-12-05T16:59:00.000Z' })
			],
			tickets
		});
		expect(
			foodRowsInRange(rows, { from: '2026-12-06', to: '2026-12-06' }).map((r) => r.id)
		).toEqual(['distribution_log:late']);
		expect(foodRowsInRange(rows, NONE)).toHaveLength(2);
	});
});
