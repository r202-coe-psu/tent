// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock('svelte-sonner', () => ({ toast }));
// The camera is not under test: reads arrive through the scan dialog's typed fallback.
vi.mock('$lib/components/camera-code-scanner.svelte', () => ({ default: () => {} }));
vi.mock('$lib/db/shelter', () => ({ getShelterCode: () => 'SH001' }));
vi.mock('$app/navigation', () => ({
	goto: vi.fn(),
	beforeNavigate: vi.fn(),
	afterNavigate: vi.fn(),
	onNavigate: vi.fn()
}));
vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));

import ItemCombobox from './item-combobox.svelte';
import type { StockFormItem } from '../domain/stock-form-items';

const WATER: StockFormItem = {
	_id: 'item:water',
	name: 'น้ำดื่ม',
	unit: 'ขวด',
	base_unit: 'ขวด',
	sku: 'WAT-01',
	conversions: [{ uom_name: 'แพ็ค', multiplier: '12', barcode: '8850001234567' }]
};
const RICE: StockFormItem = {
	_id: 'item:rice',
	name: 'ข้าวสาร',
	unit: 'กก.',
	base_unit: 'กก.',
	sku: 'RIC-01',
	conversions: []
};

let instance: ReturnType<typeof mount> | null = null;

function render(onSelect = vi.fn()) {
	instance = mount(ItemCombobox, {
		target: document.body,
		props: { items: [WATER, RICE], value: '', onSelect }
	});
	flushSync();
	return onSelect;
}

const scanButton = () =>
	[...document.body.querySelectorAll('button')].find((b) =>
		b.textContent?.includes('สแกนบาร์โค้ด')
	) as HTMLButtonElement;
const comboInput = () => document.querySelector<HTMLInputElement>('input[role="combobox"]')!;
const scanDialogOpen = () => document.querySelector('[role="dialog"]') !== null;
const scanAlert = () => document.querySelector('[role="alert"]')?.textContent?.trim();

async function settle() {
	for (let i = 0; i < 3; i++) {
		flushSync();
		await tick();
	}
	await new Promise((resolve) => setTimeout(resolve, 20));
	flushSync();
}

async function openScanDialog() {
	scanButton().click();
	await settle();
}

async function submitCode(code: string) {
	const input = document.getElementById('camera-code-manual') as HTMLInputElement;
	input.value = code;
	input.dispatchEvent(new Event('input', { bubbles: true }));
	flushSync();
	input.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
	await settle();
}

afterEach(async () => {
	if (instance) await unmount(instance);
	instance = null;
	// bits-ui releases its body scroll lock on a timer after unmount; let it fire first.
	await new Promise((resolve) => setTimeout(resolve, 50));
	document.body.innerHTML = '';
	vi.clearAllMocks();
});

describe('item combobox scan', () => {
	it('selects the item whose barcode was scanned, with the pack unit, and closes the scanner', async () => {
		const onSelect = render();
		await openScanDialog();
		expect(scanDialogOpen()).toBe(true);

		await submitCode('8850001234567');

		expect(onSelect).toHaveBeenCalledTimes(1);
		expect(onSelect).toHaveBeenCalledWith(WATER, { uom: 'แพ็ค' });
		expect(comboInput().value).toBe('น้ำดื่ม');
		expect(toast.success).toHaveBeenCalledTimes(1);
		expect(scanDialogOpen()).toBe(false);
	});

	it('opens the filtered list when a SKU is typed instead of a barcode', async () => {
		const onSelect = render();
		await openScanDialog();

		await submitCode('RIC-01');

		// A SKU is not a barcode: the list is searched, not auto-picked, and the scanner closes.
		expect(onSelect).not.toHaveBeenCalled();
		expect(toast.info).toHaveBeenCalledTimes(1);
		expect(comboInput().getAttribute('aria-expanded')).toBe('true');
		expect(scanDialogOpen()).toBe(false);
	});

	it('keeps the scanner open with an inline message when nothing matches, and selects nothing', async () => {
		const onSelect = render();
		await openScanDialog();

		await submitCode('0000000000000');

		expect(scanAlert()).toContain('ไม่พบสินค้าที่ตรงกับ “0000000000000”');
		expect(scanDialogOpen()).toBe(true);
		expect(onSelect).not.toHaveBeenCalled();
		expect(comboInput().value).toBe('');
		expect(toast.success).not.toHaveBeenCalled();
	});

	it('clears the not-found message after a successful rescan', async () => {
		const onSelect = render();
		await openScanDialog();
		await submitCode('0000000000000');
		expect(scanAlert()).toBeDefined();

		await submitCode('8850001234567');

		expect(onSelect).toHaveBeenCalledWith(WATER, { uom: 'แพ็ค' });
		expect(scanDialogOpen()).toBe(false);
	});
});
