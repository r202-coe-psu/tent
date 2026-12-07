// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('svelte-sonner', () => ({ toast }));

import DispatchConfirmDialog from './dispatch-confirm-dialog.svelte';

let instance: ReturnType<typeof mount> | null = null;

function render() {
	const onConfirm = vi.fn();
	instance = mount(DispatchConfirmDialog, {
		target: document.body,
		props: { open: true, route: 'SH001 → SH002', onConfirm }
	});
	flushSync();
	return onConfirm;
}

const driverInput = () => document.getElementById('dispatch-driver-name') as HTMLInputElement;
const plateInput = () => document.getElementById('dispatch-vehicle-plate') as HTMLInputElement;
const driverError = () => document.getElementById('dispatch-driver-name-error');
const plateError = () => document.getElementById('dispatch-vehicle-plate-error');
const confirmButton = () =>
	[...document.body.querySelectorAll('button')].find((b) =>
		b.textContent?.includes('ยืนยันส่งมอบ')
	) as HTMLButtonElement;

function type(input: HTMLInputElement, value: string) {
	input.value = value;
	input.dispatchEvent(new Event('input', { bubbles: true }));
	flushSync();
}

async function confirm() {
	confirmButton().click();
	flushSync();
	await tick();
	flushSync();
}

afterEach(async () => {
	if (instance) await unmount(instance);
	instance = null;
	// bits-ui releases its body scroll lock on a timer after unmount; let it fire first.
	await new Promise((resolve) => setTimeout(resolve, 50));
	document.body.innerHTML = '';
	vi.clearAllMocks();
});

describe('dispatch confirm dialog validation', () => {
	it('shows no error before a confirm was tried', () => {
		render();

		expect(driverError()).toBeNull();
		expect(plateError()).toBeNull();
	});

	it('shows an error under both fields, focuses the driver and does not confirm when both are empty', async () => {
		const onConfirm = render();

		await confirm();

		expect(driverError()?.textContent).toContain('กรุณาระบุชื่อผู้ขับขี่');
		expect(plateError()?.textContent).toContain('กรุณาระบุทะเบียนรถ');
		expect(driverInput().getAttribute('aria-invalid')).toBe('true');
		expect(plateInput().getAttribute('aria-invalid')).toBe('true');
		expect(driverInput().getAttribute('aria-describedby')).toBe('dispatch-driver-name-error');
		expect(document.activeElement).toBe(driverInput());
		expect(onConfirm).not.toHaveBeenCalled();
		expect(toast.error).toHaveBeenCalledTimes(1);
	});

	it('focuses the plate when only the plate is missing', async () => {
		const onConfirm = render();
		type(driverInput(), 'สมชาย ใจดี');

		await confirm();

		expect(driverError()).toBeNull();
		expect(plateError()?.textContent).toContain('กรุณาระบุทะเบียนรถ');
		expect(document.activeElement).toBe(plateInput());
		expect(onConfirm).not.toHaveBeenCalled();
	});

	it('treats whitespace-only values as missing', async () => {
		const onConfirm = render();
		type(driverInput(), '   ');
		type(plateInput(), 'กท 1234');

		await confirm();

		expect(driverError()?.textContent).toContain('กรุณาระบุชื่อผู้ขับขี่');
		expect(plateError()).toBeNull();
		expect(document.activeElement).toBe(driverInput());
		expect(onConfirm).not.toHaveBeenCalled();
	});

	it('clears the error once the field is filled in', async () => {
		render();
		await confirm();
		expect(driverError()).not.toBeNull();

		type(driverInput(), 'สมชาย ใจดี');

		expect(driverError()).toBeNull();
		expect(plateError()).not.toBeNull();
	});

	it('confirms with the trimmed values when both are valid', async () => {
		const onConfirm = render();
		type(driverInput(), '  สมชาย ใจดี ');
		type(plateInput(), ' กท 1234 ');

		await confirm();

		expect(onConfirm).toHaveBeenCalledTimes(1);
		expect(onConfirm).toHaveBeenCalledWith({ driver_name: 'สมชาย ใจดี', vehicle_plate: 'กท 1234' });
		expect(driverError()).toBeNull();
		expect(plateError()).toBeNull();
		expect(toast.error).not.toHaveBeenCalled();
	});
});
