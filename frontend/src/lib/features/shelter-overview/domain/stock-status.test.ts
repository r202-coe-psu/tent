import { describe, expect, it } from 'vitest';
import type { StockStatusRow } from '$lib/features/operations';
import { stockStatusGroups } from './stock-status';

const row = (name: string, category: string, over: Partial<StockStatusRow> = {}) =>
	({
		_id: `item_master:${name}`,
		name,
		category,
		status: 'normal',
		expiryState: 'none',
		neverReceived: false,
		historyBroken: false,
		...over
	}) as StockStatusRow;

const cards = (...args: Parameters<typeof stockStatusGroups>) => {
	const { food, goods } = stockStatusGroups(...args);
	return { food: food.cards, goods: goods.cards };
};
const names = (rows: { name: string }[]) => rows.map((r) => r.name);

describe('stockStatusGroups (FR-MCR-83, FR-MCR-84)', () => {
	it('puts ingredients and ready meals in food, and everything else in goods', () => {
		const { food, goods } = cards(
			[
				row('ข้าวสาร', 'item_category:food'),
				row('ข้าวกล่อง', 'item_category:ready_meal'),
				row('ปลากระป๋อง', 'food'),
				row('น้ำดื่ม', 'item_category:water'),
				row('พาราเซตามอล', 'item_category:medical'),
				row('ของศูนย์เอง', 'item_category:custom-01')
			],
			[]
		);
		expect(names(food.normal)).toEqual(['ข้าวกล่อง', 'ข้าวสาร', 'ปลากระป๋อง']);
		expect(names(goods.normal)).toEqual(['ของศูนย์เอง', 'น้ำดื่ม', 'พาราเซตามอล']);
	});

	it('warns about expired water and medicine under goods', () => {
		const { goods } = cards(
			[
				row('น้ำดื่ม', 'item_category:water', { expiryState: 'expired' }),
				row('ยา', 'item_category:medical', { expiryState: 'expiring' })
			],
			[]
		);
		expect(names(goods.expired)).toEqual(['น้ำดื่ม']);
		expect(names(goods.expiring)).toEqual(['ยา']);
		expect(goods.normal).toEqual([]);
	});

	it('shows an item in both a quantity card and an expiry card', () => {
		const { food } = cards(
			[row('นม', 'item_category:food', { status: 'low', expiryState: 'expiring' })],
			[]
		);
		expect([names(food.low), names(food.expiring), names(food.normal)]).toEqual([
			['นม'],
			['นม'],
			[]
		]);
	});

	it('leaves out items this shelter never received', () => {
		const { food } = cards(
			[row('ไข่', 'item_category:food', { status: 'empty', neverReceived: true })],
			[]
		);
		expect(food.empty).toEqual([]);
	});

	it('names an item with an inconsistent history and never calls it normal', () => {
		const { food, goods } = stockStatusGroups(
			[
				row('ข้าวสาร', 'item_category:food', { historyBroken: true }),
				row('ไข่', 'item_category:food', { historyBroken: true, status: 'low' })
			],
			[]
		);
		expect(food.brokenNames).toEqual(['ข้าวสาร', 'ไข่']);
		expect([names(food.cards.normal), names(food.cards.low)]).toEqual([[], ['ไข่']]);
		expect(goods.brokenNames).toEqual([]);
	});
});
