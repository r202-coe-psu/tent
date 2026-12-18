// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { ItemMaster, Recipe } from '$lib/features/catalog';
import { recommendRecipes, type StockCheckState } from '../domain/menu-recommendation';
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

function render(
	value = '',
	onSelect: (id: string) => void = () => {},
	extra: {
		stockState?: StockCheckState;
		onRetry?: () => void;
		recs?: typeof recommendations;
	} = {}
) {
	const { recs = recommendations, ...rest } = extra;
	instance = mount(RecipeRecommendationSelect, {
		target: document.body,
		props: { recommendations: recs, value, onSelect, ...rest }
	});
	flushSync();
	return document.querySelector<HTMLButtonElement>('#bom-recipe')!;
}

const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim();
const listbox = () => document.querySelector('[role="listbox"]');
const option = (label: string) =>
	[...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) =>
		text(o)?.startsWith(label)
	)!;

afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

describe('RecipeRecommendationSelect', () => {
	it('shows the ranked list open, grouped by verdict, each recipe with its note', () => {
		const trigger = render();
		expect(trigger.getAttribute('aria-expanded')).toBe('true');
		const groups = [...listbox()!.querySelectorAll('[role="group"]')].map((group) => ({
			heading: group.getAttribute('aria-label'),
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
		expect(option('ข้าวมันไก่').getAttribute('aria-selected')).toBe('true');
		unmount(instance!);
		document.body.innerHTML = '';
		expect(text(render(''))).toBe('-- เลือกสูตรอาหาร (BOM) --');
	});

	it('lets a recipe the stock cannot cover still be picked, then closes the list', () => {
		const onSelect = vi.fn();
		const trigger = render('', onSelect);
		option('ผัดกะเพราหมู').click();
		flushSync();
		expect(onSelect).toHaveBeenCalledExactlyOnceWith('recipe:pork');
		expect(listbox()).toBeNull();
		expect(trigger.getAttribute('aria-expanded')).toBe('false');
	});

	it.each(['loading', 'error'] as const)(
		'lists recipes by name without a verdict while stock is %s, still pickable',
		(stockState) => {
			const onSelect = vi.fn();
			render('', onSelect, { stockState });
			expect(listbox()!.querySelectorAll('[role="group"]')).toHaveLength(0);
			expect([...listbox()!.querySelectorAll('[role="option"]')].map(text)).toEqual(
				recipes.map((r) => r.label).sort((a, b) => a.localeCompare(b, 'th'))
			);
			expect(text(document.body)).not.toContain('ทำได้ครบ');
			option('ผัดกะเพราหมู').click();
			expect(onSelect).toHaveBeenCalledExactlyOnceWith('recipe:pork');
		}
	);

	it('says stock failed to load and offers a retry', () => {
		const onRetry = vi.fn();
		render('', undefined, { stockState: 'error', onRetry });
		const alert = document.querySelector('[role="alert"]')!;
		expect(text(alert)).toContain('โหลดยอดสต็อกไม่สำเร็จ');
		alert.querySelector('button')!.click();
		expect(onRetry).toHaveBeenCalledOnce();
	});

	it('opens and closes the list from the trigger', () => {
		const trigger = render();
		trigger.click();
		flushSync();
		expect(listbox()).toBeNull();
		trigger.click();
		flushSync();
		expect(listbox()).not.toBeNull();
	});

	it('shows an empty state instead of saying no menu fits when there are no recipes', () => {
		const empty = recommendRecipes({
			recipes: [],
			itemMasters: masters,
			stock,
			portions: 120,
			isWholeUnit: () => false
		});
		render('', undefined, { recs: empty, stockState: 'ready' });
		expect(text(listbox())).toBe('ยังไม่มีสูตรอาหารในระบบ');
		expect(text(document.body)).not.toContain('ยังไม่มีเมนูที่สต็อกพอทำครบ');

		unmount(instance!);
		document.body.innerHTML = '';
		render('', undefined, { recs: empty, stockState: 'loading' });
		expect(text(listbox())).toBe('กำลังโหลดสูตรอาหาร...');
	});

	it('supports roving tabindex and arrow/Home/End/Escape keyboard navigation', async () => {
		const trigger = render();
		const options = [...listbox()!.querySelectorAll<HTMLButtonElement>('[role="option"]')];
		expect(options.map((o) => o.tabIndex)).toEqual([0, -1, -1, -1]);

		trigger.focus();
		trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
		await Promise.resolve();
		flushSync();
		expect(document.activeElement).toBe(options[0]);

		options[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
		flushSync();
		expect(document.activeElement).toBe(options[1]);
		expect(options.map((o) => o.tabIndex)).toEqual([-1, 0, -1, -1]);

		options[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
		flushSync();
		expect(document.activeElement).toBe(options[3]);

		options[3].dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
		flushSync();
		expect(document.activeElement).toBe(options[0]);

		options[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
		flushSync();
		expect(document.activeElement).toBe(options[0]);

		options[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
		flushSync();
		expect(listbox()).toBeNull();
		expect(document.activeElement).toBe(trigger);
	});
});
