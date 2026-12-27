import { describe, expect, it } from 'vitest';
import type { ItemMaster } from '$lib/features/catalog';
import type { SupplyItem } from '$lib/features/supply';
import type { StockLedger } from './operations';
import { buildStockStatusRows, projectStock } from './stock-rows';

const NOW = Date.parse('2026-12-26T03:00:00.000Z');

const master = (id: string, extra: Partial<ItemMaster> = {}) =>
	({
		_id: `item_master:${id}`,
		type: 'item_master',
		name: id,
		category: 'item_category:food',
		base_unit: 'kg',
		conversions: [],
		...extra
	}) as unknown as ItemMaster;

let seq = 0;
const receipt = (item: string, qty: string, expiry?: string) =>
	({
		_id: `stock_ledger:${String(++seq).padStart(26, '0')}`,
		type: 'stock_ledger',
		schema_v: 6,
		shelter_code: 'SH001',
		item_id: item,
		qty,
		unit: 'kg',
		reason: 'donation',
		...(expiry ? { lot: { expiry } } : {}),
		occurred_at: '2026-12-01T00:00:00.000Z',
		created_at: '2026-12-01T00:00:00.000Z',
		updated_at: '2026-12-01T00:00:00.000Z',
		created_by: 'don'
	}) as unknown as StockLedger;

const build = ({
	ledger = [],
	...over
}: Partial<Omit<Parameters<typeof buildStockStatusRows>[0], 'stock'>> & {
	ledger?: StockLedger[];
}) =>
	buildStockStatusRows({
		supplyItems: [],
		itemMasters: [],
		overrides: [],
		stock: projectStock(ledger),
		occupancy: 0,
		now: NOW,
		...over
	});

describe('buildStockStatusRows (CR-267 FR-MCR-82)', () => {
	it('flags an item whose history cannot be replayed, and only that item', () => {
		const badRow = {
			...receipt('item_master:rice', '-4'),
			lot_ref: 'stock_ledger:missing'
		} as StockLedger;
		const rows = build({
			itemMasters: [master('rice'), master('fish')],
			ledger: [
				receipt('item_master:rice', '10', '2026-12-20'),
				badRow,
				receipt('item_master:fish', '5', '2026-12-20')
			]
		});
		expect(rows.map((r) => [r.name, r.qtyOnHand, r.expiryState, r.historyBroken])).toEqual([
			['rice', '6', 'none', true],
			['fish', '5', 'expired', false]
		]);
	});

	it('gives each item its quantity status and expiry state', () => {
		const rows = build({
			itemMasters: [master('rice'), master('fish'), master('egg'), master('oil')],
			ledger: [
				receipt('item_master:rice', '10'),
				receipt('item_master:fish', '5', '2026-12-20'),
				receipt('item_master:egg', '5', '2026-12-29'),
				receipt('item_master:oil', '3'),
				receipt('item_master:oil', '-3')
			]
		});
		expect(
			rows.map((r) => [r.name, r.qtyOnHand, r.status, r.expiryState, r.neverReceived])
		).toEqual([
			['rice', '10', 'normal', 'none', false],
			['fish', '5', 'normal', 'expired', false],
			['egg', '5', 'normal', 'expiring', false],
			['oil', '0', 'empty', 'none', false]
		]);
	});

	it('is low at the threshold worked out from the people in the shelter', () => {
		const water = {
			_id: 'item:water',
			type: 'item',
			name: 'น้ำดื่ม',
			category: 'water',
			unit: 'ลิตร',
			reorder_level: null,
			perishable: false,
			consumption_rate: '2',
			target_reserve_days: 3,
			timeframe: 'daily'
		} as unknown as SupplyItem;
		const ledger = [receipt('item:water', '60')];
		// 10 people x 2 litres x 3 days = 60
		expect(build({ supplyItems: [water], ledger, occupancy: 10 })[0]).toMatchObject({
			reorderThreshold: '60',
			status: 'low'
		});
		expect(build({ supplyItems: [water], ledger, occupancy: 9 })[0].status).toBe('normal');
	});

	it('marks an item this shelter never received, and leaves out an item merged into another', () => {
		const rows = build({
			itemMasters: [master('rice'), master('old', { merged_into: 'item_master:rice' })]
		});
		expect(rows.map((r) => [r.name, r.neverReceived])).toEqual([['rice', true]]);
	});
});
