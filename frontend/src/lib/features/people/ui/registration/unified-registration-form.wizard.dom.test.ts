// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { QueryClient } from '@tanstack/svelte-query';
import UnifiedRegistrationFormHarness from './__fixtures__/unified-registration-form-harness.svelte';

const toastLog = vi.hoisted(() => [] as { method: string; message: string | undefined }[]);
vi.mock('svelte-sonner', () => {
	const logged = (method: string) =>
		vi.fn((message: string) => {
			toastLog.push({ method, message });
		});
	return {
		toast: {
			loading: logged('loading'),
			success: logged('success'),
			error: logged('error'),
			info: logged('info'),
			warning: vi.fn(),
			dismiss: vi.fn()
		}
	};
});
vi.mock('$app/navigation', () => ({
	goto: vi.fn(),
	replaceState: vi.fn(),
	beforeNavigate: vi.fn()
}));

let instance: ReturnType<typeof mount> | null = null;

beforeEach(() => {
	toastLog.length = 0;
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => Response.json([]))
	);
});

afterEach(async () => {
	if (instance) unmount(instance);
	instance = null;
	await new Promise((resolve) => setTimeout(resolve, 50));
	document.body.innerHTML = '';
	vi.unstubAllGlobals();
});

function renderOnsiteWizard() {
	instance = mount(UnifiedRegistrationFormHarness, {
		target: document.body,
		props: {
			client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
			wizard: true,
			channel: 'onsite',
			includeVehiclesAssets: true,
			shelterCode: 'SH001',
			onsubmit: vi.fn()
		}
	});
	flushSync();
}

const settle = async () => {
	await tick();
	flushSync();
	await new Promise((resolve) => setTimeout(resolve, 0));
	flushSync();
};

const buttonByText = (text: string) =>
	[...document.querySelectorAll<HTMLButtonElement>('button')].find(
		(button) => button.textContent?.trim() === text
	);

const railButton = (label: string) =>
	[...document.querySelectorAll<HTMLButtonElement>('nav button')].find((button) =>
		button.textContent?.includes(label)
	);

const heading = () => document.querySelector('[data-testid="registration-wizard"] h2')?.textContent;

const stepAlert = () =>
	document.querySelector('[data-testid="wizard-step-alert"]')?.textContent?.trim() ?? null;

function type(selector: string, value: string) {
	const input = document.querySelector<HTMLInputElement>(selector);
	if (!input) throw new Error(`no input ${selector}`);
	input.value = value;
	input.dispatchEvent(new Event('input', { bubbles: true }));
	flushSync();
}

async function click(button: HTMLButtonElement | undefined) {
	if (!button) throw new Error('button not found');
	button.click();
	await settle();
}

describe('UnifiedRegistrationForm — onsite wizard', () => {
	it('starts on the primary contact step and lists six steps on the rail', () => {
		renderOnsiteWizard();
		expect(heading()).toBe('ใครเป็นผู้ติดต่อหลัก?');
		expect(document.querySelectorAll('nav ol > li')).toHaveLength(6);
		expect(document.querySelector('nav [aria-current="step"]')?.textContent).toContain(
			'ผู้ติดต่อหลัก'
		);
	});

	it('keeps an empty primary contact on its step with an alert and no toast', async () => {
		renderOnsiteWizard();
		await click(buttonByText('ถัดไป'));

		expect(heading()).toBe('ใครเป็นผู้ติดต่อหลัก?');
		expect(stepAlert()).toMatch(/^แก้ไข \d+ ช่องก่อนไปต่อ$/);
		expect(toastLog.filter((entry) => entry.method === 'error')).toEqual([]);
	});

	it('moves on to the address once the primary contact is filled in', async () => {
		renderOnsiteWizard();
		type('input[id$="first-name"]', 'สมหญิง');
		type('input[id="member-0-phone"]', '0812345678');
		await click(buttonByText('ถัดไป'));

		expect(stepAlert()).toBeNull();
		expect(heading()).toBe('ที่อยู่เดิมของครอบครัว');
	});

	it('lets staff jump to any step from the rail', async () => {
		renderOnsiteWizard();
		await click(railButton('ยานพาหนะและทรัพย์สิน'));

		expect(document.querySelector('nav [aria-current="step"]')?.textContent).toContain(
			'ยานพาหนะและทรัพย์สิน'
		);
	});

	it('opens a new member in the editor and drops it again on cancel', async () => {
		renderOnsiteWizard();
		await click(railButton('สมาชิก'));
		expect(document.querySelectorAll('[data-testid="wizard-member-row"]')).toHaveLength(1);

		const addButton = [...document.querySelectorAll<HTMLButtonElement>('button')].find((button) =>
			button.textContent?.includes('เพิ่มสมาชิก')
		);
		await click(addButton);
		expect(buttonByText('บันทึกคนนี้')).toBeDefined();
		expect(buttonByText('ถัดไป')).toBeUndefined();

		await click(buttonByText('ยกเลิก'));
		expect(document.querySelectorAll('[data-testid="wizard-member-row"]')).toHaveLength(1);
		expect(buttonByText('ถัดไป')).toBeDefined();
	});

	it('does not save a member without a name', async () => {
		renderOnsiteWizard();
		await click(railButton('สมาชิก'));
		const addButton = [...document.querySelectorAll<HTMLButtonElement>('button')].find((button) =>
			button.textContent?.includes('เพิ่มสมาชิก')
		);
		await click(addButton);
		await click(buttonByText('บันทึกคนนี้'));

		expect(stepAlert()).toMatch(/^แก้ไข \d+ ช่องก่อนบันทึก$/);
		expect(buttonByText('บันทึกคนนี้')).toBeDefined();
	});
});

describe('UnifiedRegistrationForm — wizard Enter key', () => {
	it('treats submitting a step before review as Next, not as sending the registration', async () => {
		const onsubmit = vi.fn();
		instance = mount(UnifiedRegistrationFormHarness, {
			target: document.body,
			props: {
				client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
				wizard: true,
				channel: 'onsite',
				includeVehiclesAssets: true,
				shelterCode: 'SH001',
				onsubmit
			}
		});
		flushSync();
		type('input[id$="first-name"]', 'สมหญิง');
		type('input[id="member-0-phone"]', '0812345678');

		document.querySelector('form')?.requestSubmit();
		await settle();

		expect(onsubmit).not.toHaveBeenCalled();
		expect(heading()).toBe('ที่อยู่เดิมของครอบครัว');
	});
});

describe('UnifiedRegistrationForm — wizard vehicles step', () => {
	it('asks first and shows vehicles and valuables only after "Yes"', async () => {
		renderOnsiteWizard();
		await click(railButton('ยานพาหนะและทรัพย์สิน'));

		expect(heading()).toBe('มียานพาหนะหรือทรัพย์สินมีค่ามาด้วยไหม?');
		expect(document.querySelector('#family-assets')).toBeNull();

		await click(
			[...document.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find(
				(button) => button.textContent?.trim() === 'มี'
			)
		);
		expect(document.querySelector('#family-assets')).not.toBeNull();

		await click(buttonByText('รถจักรยานยนต์'));
		expect(document.querySelectorAll('[data-testid="wizard-vehicle-row"]')).toHaveLength(1);
		expect(document.body.textContent).toContain('ยานพาหนะ 1 คัน');
	});
});
