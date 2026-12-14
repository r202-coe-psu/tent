// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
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
	return document.querySelector<HTMLElement>('[data-slot="select-trigger"]')!;
}

async function press(el: Element) {
	el.dispatchEvent(
		new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' })
	);
	el.dispatchEvent(
		new PointerEvent('pointerup', { bubbles: true, button: 0, pointerType: 'mouse' })
	);
	(el as HTMLElement).click();
	await tick();
	flushSync();
}

const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim();

async function open(value = '', onSelect?: (id: string) => void) {
	await press(render(value, onSelect));
	return document.querySelector('[role="listbox"]')!;
}

afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

describe('RecipeRecommendationSelect', () => {
	it('groups recipes by verdict, best first, each with its note', async () => {
		const listbox = await open();
		const groups = [...listbox.querySelectorAll('[role="group"]')].map((group) => ({
			heading: text(group.querySelector('[data-slot="select-group-heading"]')),
			options: [...group.querySelectorAll('[role="option"]')].map(text)
		}));
		expect(groups).toEqual([
			{ heading: 'ทำได้ครบ 120 จาน', options: ['ข้าวผัดไข่ ได้สูงสุด 180 จาน'] },
			{ heading: 'ทำได้บางส่วน', options: ['ข้าวมันไก่ ได้ 80/120 จาน · ติดที่ เนื้อไก่'] },
			{ heading: 'วัตถุดิบไม่พอ', options: ['ผัดกะเพราหมู ขาด 1 รายการ'] },
			{
				heading: 'ตรวจสอบสต็อกไม่ได้',
				options: ['ต้มยำ สูตรอ้างอิงวัตถุดิบ/หน่วยที่ไม่รู้จัก']
			}
		]);
	});

	it('counts the recipes stock fully covers', () => {
		render();
		expect(text(document.body)).toContain('แนะนำ: 1 เมนูทำได้ครบ 120 จานจากสต็อกปัจจุบัน');
	});

	it('shows the chosen recipe, or the placeholder when none is chosen', () => {
		expect(text(render('recipe:chicken'))).toBe('ข้าวมันไก่');
		unmount(instance!);
		document.body.innerHTML = '';
		expect(text(render(''))).toBe('-- เลือกสูตรอาหาร (BOM) --');
	});

	it('lets a recipe the stock cannot cover still be picked', async () => {
		const onSelect = vi.fn();
		const listbox = await open('', onSelect);
		const pork = [...listbox.querySelectorAll('[role="option"]')].find((o) =>
			text(o)?.startsWith('ผัดกะเพราหมู')
		)!;
		await press(pork);
		expect(onSelect).toHaveBeenCalledExactlyOnceWith('recipe:pork');
	});
});
