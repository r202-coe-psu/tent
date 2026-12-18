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

function renderOnsiteWizard(extraProps: Record<string, unknown> = {}) {
	instance = mount(UnifiedRegistrationFormHarness, {
		target: document.body,
		props: {
			client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
			wizard: true,
			channel: 'onsite',
			includeVehiclesAssets: true,
			shelterCode: 'SH001',
			onsubmit: vi.fn(),
			...extraProps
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

const addMemberButton = () =>
	[...document.querySelectorAll<HTMLButtonElement>('button')].find((button) =>
		button.textContent?.includes('เพิ่มสมาชิก')
	);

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

	it('shows the member list beside the editor and selects a new member', async () => {
		renderOnsiteWizard();
		await click(railButton('สมาชิก'));
		expect(document.querySelectorAll('[data-testid="wizard-member-row"]')).toHaveLength(1);
		expect(
			document.querySelector('[data-testid="wizard-member-row"][aria-current="true"]')
		).not.toBeNull();

		await click(addMemberButton());

		const rows = document.querySelectorAll('[data-testid="wizard-member-row"]');
		expect(rows).toHaveLength(2);
		expect(rows[1]?.getAttribute('aria-current')).toBe('true');
		expect(buttonByText('บันทึกคนนี้')).toBeUndefined();
		expect(buttonByText('ถัดไป')).toBeDefined();
	});

	it('flags a member without a name when going on from the members step', async () => {
		renderOnsiteWizard();
		await click(railButton('สมาชิก'));
		await click(addMemberButton());
		await click(buttonByText('ถัดไป'));

		expect(stepAlert()).toBe('มีสมาชิกที่ยังไม่มีชื่อ — เลือกคนที่มีป้าย "ต้องแก้" แล้วกรอกชื่อ');
		expect(document.body.textContent).toContain('ต้องแก้');
	});

	it('opens optional member details from chips', async () => {
		renderOnsiteWizard();
		await click(railButton('สมาชิก'));
		await click(addMemberButton());
		const chip = [...document.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')].find(
			(button) => button.textContent?.trim() === 'ผู้ติดต่อฉุกเฉิน'
		);
		expect(chip?.getAttribute('aria-pressed')).toBe('false');

		await click(chip);

		expect(chip?.getAttribute('aria-pressed')).toBe('true');
	});
});

describe('UnifiedRegistrationForm — onsite primary contact entry', () => {
	it('shows the card reader entry and a banner once a card fills the primary contact', async () => {
		renderOnsiteWizard({ scannerEnabled: true });
		expect(document.querySelector('[data-testid="entry-card-reader"]')).not.toBeNull();
		expect(document.querySelector('[data-testid="card-read-banner"]')).toBeNull();

		window.dispatchEvent(
			new CustomEvent('scanner:card-read', {
				cancelable: true,
				detail: {
					citizen_id: '1234567890123',
					first_name_th: 'สมหญิง',
					last_name_th: 'ใจดี',
					gender: 'female',
					birth_date: '2535-04-12',
					birth_year_ce: 1992,
					age: 34,
					address_no: '99/1',
					village_no: '3',
					lane: '',
					road: '',
					subdistrict: 'ในเมือง',
					district: 'เมือง',
					province: 'ขอนแก่น',
					scanned_at: '2026-11-11T09:00:00+07:00'
				}
			})
		);
		await settle();

		expect(document.querySelector('[data-testid="card-read-banner"]')?.textContent).toContain(
			'อ่านบัตรสำเร็จ'
		);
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

describe('UnifiedRegistrationForm — public wizard', () => {
	it('puts the phone field first on the primary contact step', async () => {
		instance = mount(UnifiedRegistrationFormHarness, {
			target: document.body,
			props: {
				client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
				wizard: true,
				channel: 'public',
				includeVehiclesAssets: false,
				onsubmit: vi.fn()
			}
		});
		flushSync();
		expect(document.querySelector('nav [aria-current="step"]')?.textContent).toContain(
			'ศูนย์พักพิง'
		);

		await click(buttonByText('ถัดไป'));

		expect(heading()).toBe('ใครเป็นผู้ติดต่อหลัก?');
		const fields = [...document.querySelectorAll<HTMLInputElement>('#unified-member-0 input')]
			.map((input) => input.id)
			.filter(Boolean);
		expect(fields[0]).toBe('member-0-phone');
	});
});

describe('UnifiedRegistrationForm — wizard keeps yes/no answers', () => {
	it('still shows "No" for pets after leaving the step and coming back', async () => {
		renderOnsiteWizard();
		await click(railButton('สัตว์เลี้ยง'));
		const petsNo = () =>
			[...document.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find(
				(button) => button.textContent?.trim() === 'ไม่มี'
			);
		await click(petsNo());
		expect(petsNo()?.getAttribute('aria-checked')).toBe('true');

		await click(railButton('ตรวจสอบและความยินยอม'));
		await click(railButton('สัตว์เลี้ยง'));

		expect(petsNo()?.getAttribute('aria-checked')).toBe('true');
	});
});

describe('UnifiedRegistrationForm — onsite member editor state', () => {
	it('does not carry "no phone" from the primary contact over to a new member', async () => {
		renderOnsiteWizard();
		const headNoPhone = document.querySelector<HTMLElement>('#member-0-no-phone');
		headNoPhone?.click();
		await settle();
		expect(headNoPhone?.getAttribute('aria-checked')).toBe('true');

		await click(railButton('สมาชิก'));
		await click(addMemberButton());

		expect(document.querySelector('#member-1-no-phone')?.getAttribute('aria-checked')).toBe(
			'false'
		);
	});
});
