// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import ItemCombobox from './item-combobox.svelte';
import type { StockFormItem } from '../domain/stock-form-items';

vi.mock('$lib/features/catalog', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/features/catalog')>()),
	useUnitsOfMeasure: () => ({ data: [] })
}));

const items = [
	{ _id: 'item:rice', name: 'ข้าวสาร', unit: 'kg', base_unit: 'kg', conversions: [] },
	{ _id: 'item:water', name: 'น้ำดื่ม', unit: 'bottle', base_unit: 'bottle', conversions: [] }
] as unknown as StockFormItem[];

let instance: ReturnType<typeof mount> | null = null;

afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

async function settle() {
	flushSync();
	await tick();
	flushSync();
}

describe('ItemCombobox', () => {
	it('opens the item list when the input is clicked, before anything is typed', async () => {
		instance = mount(ItemCombobox, { target: document.body, props: { id: 'pick', items } });
		await settle();
		const input = document.getElementById('pick') as HTMLInputElement;
		input.click();
		await settle();
		expect(input.getAttribute('aria-expanded')).toBe('true');
		expect(document.body.textContent).toContain('ข้าวสาร');
		expect(document.body.textContent).toContain('น้ำดื่ม');
	});

	it('stays closed when disabled', async () => {
		instance = mount(ItemCombobox, {
			target: document.body,
			props: { id: 'pick', items, disabled: true }
		});
		await settle();
		const input = document.getElementById('pick') as HTMLInputElement;
		input.click();
		await settle();
		expect(input.getAttribute('aria-expanded')).not.toBe('true');
	});
});
