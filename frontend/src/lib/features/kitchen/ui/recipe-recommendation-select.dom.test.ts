// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { ItemMaster, Recipe } from '$lib/features/catalog';
import { recommendRecipes } from '../domain/menu-recommendation';
import RecipeRecommendationSelect from './recipe-recommendation-select.svelte';

const AS_OF = '2026-12-13T08:00:00.000Z';

const item = (id: string, name: string): ItemMaster => ({
	_id: id,
	type: 'item_master',
	schema_v: 6,
	created_at: AS_OF,
	updated_at: AS_OF,
	created_by: 'tester',
	name,
	base_unit: 'kg',
	conversions: [],
	type_class: 'CONSUMABLE',
	dietary: []
});

const recipe = (id: string, label: string, itemId: string): Recipe => ({
	_id: id,
	type: 'recipe',
	schema_v: 3,
	created_at: AS_OF,
	updated_at: AS_OF,
	created_by: 'tester',
	label,
	ingredients: [{ item_master_id: itemId, quantity: '1', uom: 'kg' }],
	standard_portions: '1',
	standard_duration_hours: '1'
});

const masters = [
	item('item:egg', 'ไข่ไก่'),
	item('item:chicken', 'เนื้อไก่'),
	item('item:pork', 'หมู')
];
const recipes = [
	recipe('recipe:egg', 'ข้าวผัดไข่', 'item:egg'),
	recipe('recipe:chicken', 'ข้าวมันไก่', 'item:chicken'),
	recipe('recipe:pork', 'ผัดกะเพราหมู', 'item:pork'),
	recipe('recipe:soup', 'ต้มยำ', 'item:gone')
];
const stock = new Map([
	['item:egg', '180'],
	['item:chicken', '80']
]);

const recommendations = recommendRecipes({
	recipes,
	itemMasters: masters,
	stock,
	portions: 120,
	isWholeUnit: () => false
});

let instance: ReturnType<typeof mount> | null = null;

function render(value = '', onSelect: (id: string) => void = () => {}) {
	instance = mount(RecipeRecommendationSelect, {
		target: document.body,
		props: { recommendations, value, onSelect }
	});
	flushSync();
	return document.querySelector('select')!;
}

afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

describe('RecipeRecommendationSelect', () => {
	it('groups recipes by verdict, best first, each with its note', () => {
		const select = render();
		const groups = [...select.querySelectorAll('optgroup')].map((group) => ({
			label: group.label,
			options: [...group.querySelectorAll('option')].map((o) =>
				o.textContent?.replace(/\s+/g, ' ').trim()
			)
		}));
		expect(groups).toEqual([
			{ label: 'ทำได้ครบ 120 จาน', options: ['ข้าวผัดไข่ · ได้สูงสุด 180 จาน'] },
			{ label: 'ทำได้บางส่วน', options: ['ข้าวมันไก่ · ได้ 80/120 จาน · ติดที่ เนื้อไก่'] },
			{ label: 'วัตถุดิบไม่พอ', options: ['ผัดกะเพราหมู · ขาด 1 รายการ'] },
			{
				label: 'ตรวจสอบสต็อกไม่ได้',
				options: ['ต้มยำ · สูตรอ้างอิงวัตถุดิบ/หน่วยที่ระบบไม่รู้จัก']
			}
		]);
	});

	it('shows the chosen recipe and the placeholder when none is chosen', () => {
		expect(render('recipe:chicken').value).toBe('recipe:chicken');
		unmount(instance!);
		document.body.innerHTML = '';
		expect(render('').value).toBe('');
	});

	it('lets a recipe the stock cannot cover still be picked', () => {
		const onSelect = vi.fn();
		const select = render('', onSelect);
		select.value = 'recipe:pork';
		select.dispatchEvent(new Event('change', { bubbles: true }));
		expect(onSelect).toHaveBeenCalledExactlyOnceWith('recipe:pork');
	});

	it('reports an empty choice as the empty id', () => {
		const onSelect = vi.fn();
		const select = render('recipe:egg', onSelect);
		select.value = '';
		select.dispatchEvent(new Event('change', { bubbles: true }));
		expect(onSelect).toHaveBeenCalledExactlyOnceWith('');
	});
});
