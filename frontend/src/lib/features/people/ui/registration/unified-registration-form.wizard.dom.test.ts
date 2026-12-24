// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { QueryClient } from '@tanstack/svelte-query';
import UnifiedRegistrationFormHarness from './__fixtures__/unified-registration-form-harness.svelte';
import { blankUnifiedMember } from '../../domain/unified-registration';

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

/** A primary contact and an address that pass, so Next can walk the steps in order. */
function renderFilledOnsiteWizard() {
	renderOnsiteWizard({
		initialMembers: [{ ...blankUnifiedMember(), first_name: 'สมหญิง', phone: '0812345678' }],
		initialHousehold: {
			address_no: '9/9',
			subdistrict: 'คอหงส์',
			district: 'หาดใหญ่',
			province: 'สงขลา',
			postal_code: '90110'
		}
	});
}

/** The rail only opens steps already reached, so tests walk there with Next. */
async function walkTo(title: string) {
	for (let i = 0; i < 6 && heading() !== title; i++) await click(buttonByText('ถัดไป'));
	if (heading() !== title) throw new Error(`stuck on ${heading()} (${stepAlert()})`);
}

describe('UnifiedRegistrationForm — onsite wizard', () => {
	it('starts on the primary contact step and lists six steps on the rail', () => {
		renderOnsiteWizard();
		expect(heading()).toBe('ผู้ติดต่อหลัก');
		expect(document.querySelectorAll('nav ol > li')).toHaveLength(6);
		expect(document.querySelector('nav [aria-current="step"]')?.textContent).toContain(
			'ผู้ติดต่อหลัก'
		);
	});

	it('keeps an empty primary contact on its step with an alert and no toast', async () => {
		renderOnsiteWizard();
		await click(buttonByText('ถัดไป'));

		expect(heading()).toBe('ผู้ติดต่อหลัก');
		expect(stepAlert()).toMatch(/^กรุณาแก้ไข \d+ ช่องก่อนดำเนินการต่อ$/);
		expect(toastLog.filter((entry) => entry.method === 'error')).toEqual([]);
	});

	it('moves on to the address once the primary contact is filled in', async () => {
		renderOnsiteWizard();
		type('input[id$="first-name"]', 'สมหญิง');
		type('input[id="member-0-phone"]', '0812345678');
		await click(buttonByText('ถัดไป'));

		expect(stepAlert()).toBeNull();
		expect(heading()).toBe('ที่อยู่เดิม');
	});

	it('does not open a step on the rail before it is reached (#1659)', () => {
		renderOnsiteWizard();
		expect(railButton('ยานพาหนะและทรัพย์สิน')?.disabled).toBe(true);
	});

	it('jumps back and forth on the rail between reached steps', async () => {
		renderFilledOnsiteWizard();
		await walkTo('ยานพาหนะและทรัพย์สิน');
		await click(railButton('ผู้ติดต่อหลัก'));
		expect(heading()).toBe('ผู้ติดต่อหลัก');

		await click(railButton('ยานพาหนะและทรัพย์สิน'));
		expect(heading()).toBe('ยานพาหนะและทรัพย์สิน');
	});

	it('drops the tick and closes later steps once a passed step is emptied (#1659)', async () => {
		renderFilledOnsiteWizard();
		await walkTo('ยานพาหนะและทรัพย์สิน');
		await click(railButton('ผู้ติดต่อหลัก'));
		expect(railButton('ที่อยู่เดิม')?.querySelector('svg.lucide-check')).not.toBeNull();

		type('input[id$="first-name"]', '');
		await settle();

		expect(railButton('ยานพาหนะและทรัพย์สิน')?.disabled).toBe(true);
		expect(railButton('ตรวจสอบและยินยอม')?.querySelector('svg.lucide-check')).toBeNull();
	});

	it('opens a new member on a page of its own and saves back to the list', async () => {
		renderFilledOnsiteWizard();
		await walkTo('สมาชิก');
		expect(document.querySelectorAll('[data-testid="wizard-member-row"]')).toHaveLength(1);

		await click(addMemberButton());

		expect(document.querySelectorAll('[data-testid="wizard-member-row"]')).toHaveLength(0);
		expect(buttonByText('ถัดไป')).toBeUndefined();

		type('#member-1-first-name', 'สมศรี');
		type('#member-1-phone', '0812345678');
		await click(buttonByText('บันทึก'));

		expect(document.querySelectorAll('[data-testid="wizard-member-row"]')).toHaveLength(2);
		expect(buttonByText('ถัดไป')).toBeDefined();
	});

	it('keeps the member page open when save finds errors in that member', async () => {
		renderFilledOnsiteWizard();
		await walkTo('สมาชิก');
		await click(addMemberButton());
		await click(buttonByText('บันทึก'));

		expect(document.querySelectorAll('[data-testid="wizard-member-row"]')).toHaveLength(0);
		expect(stepAlert()).toContain('ก่อนบันทึก');
	});

	it('drops a member that was added but never filled in when going back', async () => {
		renderFilledOnsiteWizard();
		await walkTo('สมาชิก');
		await click(addMemberButton());
		await click(buttonByText('ย้อนกลับไปหน้าสมาชิก'));

		expect(document.querySelectorAll('[data-testid="wizard-member-row"]')).toHaveLength(1);
	});

	it('drops a member that was added but never filled in when leaving through the rail', async () => {
		renderFilledOnsiteWizard();
		await walkTo('สมาชิก');
		await click(addMemberButton());
		await click(railButton('ที่อยู่เดิม'));
		await click(railButton('สมาชิก'));

		expect(document.querySelectorAll('[data-testid="wizard-member-row"]')).toHaveLength(1);
	});

	it('shows a member photo as the list row thumbnail', async () => {
		const photo = 'data:image/png;base64,iVBORw0KGgo=';
		renderOnsiteWizard({
			initialMembers: [
				{ ...blankUnifiedMember(), first_name: 'สมหญิง', phone: '0812345678', photo },
				{ ...blankUnifiedMember(), first_name: 'สมชาย', phone: null }
			],
			initialHousehold: {
				address_no: '9/9',
				subdistrict: 'คอหงส์',
				district: 'หาดใหญ่',
				province: 'สงขลา',
				postal_code: '90110'
			}
		});
		await walkTo('สมาชิก');
		await settle();

		const rows = [...document.querySelectorAll('[data-testid="wizard-member-row"]')];
		expect(rows[0]?.querySelector<HTMLImageElement>('[data-testid="wizard-row-thumb"]')?.src).toBe(
			photo
		);
		expect(rows[1]?.querySelector('[data-testid="wizard-row-thumb"]')).toBeNull();
		expect(rows[1]?.textContent).toContain('2');
	});

	it('names the members list on the member sub-page back button', async () => {
		renderFilledOnsiteWizard();
		await walkTo('สมาชิก');
		await click(addMemberButton());
		expect(buttonByText('ย้อนกลับไปหน้าสมาชิก')).toBeDefined();
		await click(buttonByText('ย้อนกลับไปหน้าสมาชิก'));
		expect(document.querySelectorAll('[data-testid="wizard-member-row"]').length).toBeGreaterThan(
			0
		);
	});

	it('names the pets list on the pet sub-page back button', async () => {
		renderFilledOnsiteWizard();
		await walkTo('สัตว์เลี้ยง');
		await click(
			[...document.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find(
				(button) => button.textContent?.trim() === 'มี'
			)
		);
		await click(buttonByText('สุนัข'));
		expect(buttonByText('ย้อนกลับไปหน้าสัตว์เลี้ยง')).toBeDefined();
	});

	it('flags a member without a name when going on from the members step', async () => {
		renderFilledOnsiteWizard();
		await walkTo('สมาชิก');
		await click(addMemberButton());
		type('#member-1-last-name', 'ใจดี');
		await click(buttonByText('ย้อนกลับไปหน้าสมาชิก'));
		await click(buttonByText('ถัดไป'));

		expect(stepAlert()).toBe(
			'มีสมาชิกที่ยังไม่ได้กรอกชื่อ กรุณาเลือกรายการที่มีป้าย "ต้องแก้" แล้วกรอกชื่อ'
		);
		expect(document.body.textContent).toContain('ต้องแก้');
	});

	it('opens optional member details from chips', async () => {
		renderFilledOnsiteWizard();
		await walkTo('สมาชิก');
		await click(addMemberButton());
		const chip = [...document.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')].find(
			(button) => button.textContent?.trim() === 'ผู้ติดต่อฉุกเฉิน'
		);
		expect(chip?.getAttribute('aria-pressed')).toBe('false');

		await click(chip);

		expect(chip?.getAttribute('aria-pressed')).toBe('true');
	});
});

describe('UnifiedRegistrationForm — onsite field order', () => {
	function expectPhoneAfterNames(index: number) {
		const fields = [
			...document.querySelectorAll<HTMLInputElement>(`#unified-member-${index} input`)
		]
			.map((input) => input.id)
			.filter(Boolean);
		const lastName = fields.indexOf(`member-${index}-last-name`);
		expect(lastName).toBeGreaterThan(fields.indexOf(`member-${index}-first-name`));
		expect(fields.indexOf(`member-${index}-phone`)).toBeGreaterThan(lastName);
		const phone = document.getElementById(`member-${index}-phone`)!;
		const country = document.getElementById(`member-${index}-country`)!;
		expect(phone.compareDocumentPosition(country) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
	}

	it('puts name, surname then phone on the primary contact step', () => {
		renderOnsiteWizard();
		expect(heading()).toBe('ผู้ติดต่อหลัก');
		expectPhoneAfterNames(0);
	});

	it('puts name, surname then phone in the member editor', async () => {
		renderFilledOnsiteWizard();
		await walkTo('สมาชิก');
		await click(addMemberButton());
		expectPhoneAfterNames(1);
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
		expect(heading()).toBe('ที่อยู่เดิม');
	});
});

describe('UnifiedRegistrationForm — wizard vehicles step', () => {
	it('asks first and shows vehicles and valuables only after "Yes"', async () => {
		renderFilledOnsiteWizard();
		await walkTo('ยานพาหนะและทรัพย์สิน');

		expect(heading()).toBe('ยานพาหนะและทรัพย์สิน');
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
	it('puts name and surname before phone on the primary contact step', async () => {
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

		expect(heading()).toBe('ผู้ติดต่อหลัก');
		const fields = [...document.querySelectorAll<HTMLInputElement>('#unified-member-0 input')]
			.map((input) => input.id)
			.filter(Boolean);
		expect(fields.indexOf('member-0-phone')).toBeGreaterThan(fields.indexOf('member-0-last-name'));
		expect(fields.indexOf('member-0-last-name')).toBeGreaterThan(-1);
	});

	it('puts name and surname before phone in the member editor too', async () => {
		instance = mount(UnifiedRegistrationFormHarness, {
			target: document.body,
			props: {
				client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
				wizard: true,
				channel: 'public',
				includeVehiclesAssets: false,
				onsubmit: vi.fn(),
				initialMembers: [{ ...blankUnifiedMember(), first_name: 'สมหญิง', phone: '0812345678' }],
				initialHousehold: {
					address_no: '9/9',
					subdistrict: 'คอหงส์',
					district: 'หาดใหญ่',
					province: 'สงขลา',
					postal_code: '90110'
				}
			}
		});
		flushSync();
		await walkTo('สมาชิก');
		await click(addMemberButton());

		const fields = [...document.querySelectorAll<HTMLInputElement>('#unified-member-1 input')]
			.map((input) => input.id)
			.filter(Boolean);
		expect(fields.indexOf('member-1-last-name')).toBeGreaterThan(-1);
		expect(fields.indexOf('member-1-phone')).toBeGreaterThan(fields.indexOf('member-1-last-name'));
		const phone = document.getElementById('member-1-phone')!;
		const country = document.getElementById('member-1-country')!;
		expect(phone.compareDocumentPosition(country) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
	});
});

describe('UnifiedRegistrationForm — public wizard, shelter without pets', () => {
	function renderNoPetsWizard(petsNotAllowed: boolean) {
		instance = mount(UnifiedRegistrationFormHarness, {
			target: document.body,
			props: {
				client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
				wizard: true,
				channel: 'public',
				includeVehiclesAssets: false,
				onsubmit: vi.fn(),
				shelterName: 'บ้านพักทดสอบ',
				petsNotAllowed,
				initialMembers: [{ ...blankUnifiedMember(), first_name: 'สมหญิง', phone: '0812345678' }],
				initialHousehold: {
					address_no: '9/9',
					subdistrict: 'คอหงส์',
					district: 'หาดใหญ่',
					province: 'สงขลา',
					postal_code: '90110'
				}
			}
		});
		flushSync();
	}
	const petsRadio = (label: string) =>
		[...document.querySelectorAll<HTMLButtonElement>('#unified-pets [role="radio"]')].find(
			(button) => button.textContent?.trim() === label
		);

	it('keeps the pets step but disables "Yes" with the shelter\'s no-pets note', async () => {
		renderNoPetsWizard(true);
		await walkTo('สัตว์เลี้ยง');

		expect(petsRadio('มี')?.disabled).toBe(true);
		expect(petsRadio('ไม่มี')?.getAttribute('aria-checked')).toBe('true');
		expect(document.querySelector('[data-testid="pets-not-allowed"]')?.textContent?.trim()).toBe(
			'ศูนย์พักพิงบ้านพักทดสอบ ไม่มีนโยบายรับสัตว์เลี้ยง'
		);
	});

	it('lets "Yes" be chosen when the shelter takes pets', async () => {
		renderNoPetsWizard(false);
		await walkTo('สัตว์เลี้ยง');

		expect(petsRadio('มี')?.disabled).toBe(false);
		expect(document.querySelector('[data-testid="pets-not-allowed"]')).toBeNull();
	});
});

describe('UnifiedRegistrationForm — wizard keeps yes/no answers', () => {
	it('still shows "No" for pets after leaving the step and coming back', async () => {
		renderFilledOnsiteWizard();
		await walkTo('สัตว์เลี้ยง');
		const petsNo = () =>
			[...document.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find(
				(button) => button.textContent?.trim() === 'ไม่มี'
			);
		await click(petsNo());
		expect(petsNo()?.getAttribute('aria-checked')).toBe('true');

		await click(buttonByText('ถัดไป'));
		await click(railButton('สัตว์เลี้ยง'));

		expect(petsNo()?.getAttribute('aria-checked')).toBe('true');
	});
});

describe('UnifiedRegistrationForm — onsite member editor state', () => {
	it('does not carry "no phone" from the primary contact over to a new member', async () => {
		renderFilledOnsiteWizard();
		type('input[id="member-0-phone"]', '');
		const headNoPhone = document.querySelector<HTMLElement>('#member-0-no-phone');
		headNoPhone?.click();
		await settle();
		expect(headNoPhone?.getAttribute('aria-checked')).toBe('true');

		await walkTo('สมาชิก');
		await click(addMemberButton());

		expect(document.querySelector('#member-1-no-phone')?.getAttribute('aria-checked')).toBe(
			'false'
		);
	});
});

describe('UnifiedRegistrationForm — wizard review footer consent notice (#1644)', () => {
	it('shows the Group A acknowledgement message before C1/C2 notices when Group A is unticked', async () => {
		const ackNeed = 'กรุณากดยืนยันการรับทราบเงื่อนไขและมาตรการด้านความปลอดภัยของศูนย์พักพิง';
		let ackChecked = false;
		const renderWithAck = () => {
			instance = mount(UnifiedRegistrationFormHarness, {
				target: document.body,
				props: {
					client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
					wizard: true,
					channel: 'public',
					includeVehiclesAssets: false,
					onsubmit: vi.fn(),
					consent: { channel: 'web', staff: null },
					consentAcknowledgement: () => ({
						checked: ackChecked,
						onchange: (value: boolean) => {
							ackChecked = value;
						},
						text: 'รับทราบและจะปฏิบัติตามกฎความปลอดภัยของศูนย์',
						needMessage: ackNeed
					}),
					initialMembers: [{ ...blankUnifiedMember(), first_name: 'สมหญิง', phone: '0812345678' }],
					initialHousehold: {
						address_no: '9/9',
						subdistrict: 'คอหงส์',
						district: 'หาดใหญ่',
						province: 'สงขลา',
						postal_code: '90110'
					}
				}
			});
			flushSync();
		};

		renderWithAck();
		await walkTo('ตรวจสอบและยืนยัน');

		const footerStatus = () =>
			document
				.querySelector('[data-testid="wizard-footer"] [role="status"]')
				?.textContent?.trim() ?? null;
		const submit = () =>
			document.querySelector<HTMLButtonElement>(
				'[data-testid="wizard-footer"] button[type="submit"]'
			);

		expect(submit()?.disabled).toBe(true);
		expect(footerStatus()).toBe(ackNeed);

		// Once Group A is acknowledged, unticking health shows the health notice and unticking main shows the terms notice.
		unmount(instance!);
		instance = null;
		document.body.innerHTML = '';
		ackChecked = true;
		renderWithAck();
		await walkTo('ตรวจสอบและยืนยัน');

		expect(submit()?.disabled).toBe(false);
		expect(footerStatus()).toBeNull();

		const checkboxes = [
			...document.querySelectorAll<HTMLButtonElement>('section [role="checkbox"]')
		];
		const mainCheckbox = checkboxes[1];
		const healthCheckbox = checkboxes[2];

		await click(healthCheckbox);
		expect(submit()?.disabled).toBe(true);
		expect(footerStatus()).toBe('กรุณายินยอมให้เก็บข้อมูลสุขภาพก่อนบันทึก');

		await click(healthCheckbox);
		await click(mainCheckbox);
		expect(submit()?.disabled).toBe(true);
		expect(footerStatus()).toBe('กรุณายอมรับข้อตกลงและนโยบายความเป็นส่วนตัวก่อนบันทึก');
	});
});
