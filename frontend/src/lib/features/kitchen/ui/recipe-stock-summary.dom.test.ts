// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { ItemMaster, Recipe } from '$lib/features/catalog';
import { recommendRecipes } from '../domain/menu-recommendation';
import RecipeStockSummary from './recipe-stock-summary.svelte';

const AS_OF = '2026-12-13T08:00:00.000Z';

const chicken: ItemMaster = {
	_id: 'item:chicken',
	type: 'item_master',
	schema_v: 6,
	created_at: AS_OF,
	updated_at: AS_OF,
	created_by: 'tester',
	name: 'เนื้อไก่',
	base_unit: 'kg',
	conversions: [],
	type_class: 'CONSUMABLE',
	dietary: []
};

const recipe = (itemId: string): Recipe => ({
	_id: 'recipe:one',
	type: 'recipe',
	schema_v: 3,
	created_at: AS_OF,
	updated_at: AS_OF,
	created_by: 'tester',
	label: 'ข้าวมันไก่',
	ingredients: [{ item_master_id: itemId, quantity: '1', uom: 'kg' }],
	standard_portions: '1',
	standard_duration_hours: '1'
});

let instance: ReturnType<typeof mount> | null = null;

function summaryFor(itemId: string, kilos: string, portions: number) {
	const { target, ranked } = recommendRecipes({
		recipes: [recipe(itemId)],
		itemMasters: [chicken],
		stock: new Map([[chicken._id, kilos]]),
		portions,
		isWholeUnit: () => false
	});
	instance = mount(RecipeStockSummary, {
		target: document.body,
		props: { recommendation: ranked[0], target }
	});
	flushSync();
	return document.body.textContent?.replace(/\s+/g, ' ').trim();
}

afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

describe('RecipeStockSummary', () => {
	it('names how many portions the stock covers and what limits it', () => {
		expect(summaryFor(chicken._id, '80', 120)).toBe(
			'สต็อกพอทำ 80 จาน · ลดจำนวนจาน หรือเบิกเพิ่ม เนื้อไก่ ได้'
		);
	});

	it('confirms the target and the headroom when stock covers it', () => {
		expect(summaryFor(chicken._id, '180', 120)).toBe(
			'วัตถุดิบพอสำหรับ 120 จาน (ได้สูงสุด 180 จาน)'
		);
	});

	it('counts the short ingredients and still allows a requisition when none can be made', () => {
		expect(summaryFor(chicken._id, '0', 120)).toBe(
			'วัตถุดิบไม่พอ 1 รายการ · ยังสร้างใบเบิกได้ หากมีของกำลังเข้าคลัง'
		);
	});

	it('points at the recipe data when an ingredient is unknown', () => {
		expect(summaryFor('item:gone', '80', 120)).toContain('ระบบไม่รู้จัก');
	});
});
