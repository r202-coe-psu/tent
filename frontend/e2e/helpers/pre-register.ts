/**
 * Page helpers for the public pre-register suites (`public-pre-register-flow.test.ts`):
 * fictitious identities, page-health watching, and the form-filling steps shared by
 * every scenario. Locators follow the real DOM (ids from `PersonalInfoFields`,
 * `HouseholdAddressFields`, …) — see the render contract in the suite header.
 */
import { expect, type Locator, type Page } from '@playwright/test';
import { CONSENT_COPY } from '../../src/lib/features/consent/domain/consent-notice.i18n';
import { acceptFullConsent } from './consent';
import { stubPsuConsent } from './psu-consent';

export const PRE_REGISTER_PATH = '/pre-register?shelter=unassigned';
export const SUBMIT_LABEL = 'ยืนยันการลงทะเบียน';
export const CONSENT_HEADING = CONSENT_COPY.heading;
export const CONSENT_MAIN_LABEL = CONSENT_COPY.main.short;

// ------------------------------------------------------------------ identities

/**
 * Thai national-ID checksum (mod 11) — same algorithm as `isValidThaiNationalId`.
 * IDs start with `0` (real Thai IDs start with 1–8, so a fictitious one can never belong to
 * a real person — see `e2e-env.ts`).
 */
export function fictitiousNationalId(seed: number): string {
	const body = `0${String(seed).padStart(11, '0').slice(-11)}`;
	let sum = 0;
	for (let i = 0; i < 12; i++) sum += Number(body[i]) * (13 - i);
	return `${body}${(11 - (sum % 11)) % 10}`;
}

/** Same ID with a wrong last digit — fails the checksum but is still 13 digits. */
export function withBrokenChecksum(nationalId: string): string {
	const last = Number(nationalId[12]);
	return `${nationalId.slice(0, 12)}${(last + 1) % 10}`;
}

/** Fictitious 10-digit mobile that differs per run and per `offset`. */
export function fictitiousPhone(offset = 0): string {
	return `08${String(Date.now() + offset).slice(-8)}`;
}

// ------------------------------------------------------------------ page health

export interface PageHealth {
	/** `pageerror` + console `error` / `warning` messages. */
	problems: string[];
	/** `<status> <url>` of every response with status >= 400. */
	failedResponses: string[];
	/** `<method> <path>` of every write the page sent to the registration BFF. */
	registrationWrites: string[];
}

/**
 * reCAPTCHA's own iframe (injected when the server has it enabled, e.g. staging) logs
 * `requestStorageAccess: Permission denied.` into the page console; it is third-party noise,
 * not an app problem. Matched on the console message's source URL so first-party errors still count.
 */
const RECAPTCHA_FRAME_URL =
	/^https:\/\/(www\.)?(google\.com|gstatic\.com|recaptcha\.net)\/recaptcha\//;

/** reCAPTCHA's report-only CSP `frame-ancestors` console noise about framing google.com (no usable source URL). */
const GOOGLE_REPORT_ONLY_CSP_TEXT =
	/^Framing 'https:\/\/(www\.)?google\.com\/[^']*' violates the following report-only Content Security Policy/;

const REGISTRATION_WRITE = /\/api\/public\/v1\/(unassigned-registrations|registrations)(\?|$)/;

/** Start collecting console problems, failed responses and registration writes on `page`. */
export function watchPage(page: Page): PageHealth {
	const health: PageHealth = { problems: [], failedResponses: [], registrationWrites: [] };
	void stubPsuConsent(page);
	page.on('pageerror', (err) => health.problems.push(`pageerror: ${err.message}`));
	page.on('console', (msg) => {
		if (RECAPTCHA_FRAME_URL.test(msg.location().url)) return;
		if (GOOGLE_REPORT_ONLY_CSP_TEXT.test(msg.text())) return;
		if (msg.type() === 'error' || msg.type() === 'warning') {
			health.problems.push(`console.${msg.type()}: ${msg.text()}`);
		}
	});
	page.on('response', (res) => {
		if (res.status() >= 400) health.failedResponses.push(`${res.status()} ${res.url()}`);
	});
	page.on('request', (req) => {
		if (req.method() === 'POST' && REGISTRATION_WRITE.test(req.url())) {
			health.registrationWrites.push(`POST ${new URL(req.url()).pathname}`);
		}
	});
	return health;
}

/** R6: nothing logged, no >=400 response — `allowFailed` lists intentional ones (substring). */
export function expectHealthy(health: PageHealth, allowFailed: string[] = []): void {
	expect(health.problems, `console / page errors:\n${health.problems.join('\n')}`).toEqual([]);
	const unexpected = health.failedResponses.filter((r) => !allowFailed.some((a) => r.includes(a)));
	expect(unexpected, `failed responses:\n${unexpected.join('\n')}`).toEqual([]);
}

// ------------------------------------------------------------------ navigation

export const NEXT_LABEL = 'ถัดไป';
export const STEP_TITLES = {
	shelter: 'ศูนย์พักพิง',
	contact: 'ผู้ติดต่อหลัก',
	address: 'ที่อยู่เดิม',
	members: 'สมาชิก',
	pets: 'สัตว์เลี้ยง',
	review: 'ตรวจสอบและยืนยัน'
} as const;
export type WizardStep = keyof typeof STEP_TITLES;
const STEP_ORDER: WizardStep[] = ['shelter', 'contact', 'address', 'members', 'pets', 'review'];

export function wizard(page: Page): Locator {
	return page.getByTestId('registration-wizard');
}

export function stepHeading(page: Page): Locator {
	return wizard(page).getByRole('heading', { level: 2 }).first();
}

export async function expectStep(page: Page, step: WizardStep): Promise<void> {
	await expect(
		wizard(page).getByRole('heading', { name: STEP_TITLES[step], level: 2 })
	).toBeVisible({ timeout: 20_000 });
}

export function stepAlert(page: Page): Locator {
	return page.getByTestId('wizard-step-alert');
}

export function nextButton(page: Page): Locator {
	return page.getByRole('button', { name: NEXT_LABEL, exact: true });
}

/** Saves the open member/pet page. False when the save found errors and the page stayed open. */
export async function leaveWizardSubpage(page: Page): Promise<boolean> {
	const save = page
		.getByTestId('wizard-footer')
		.getByRole('button', { name: 'บันทึก', exact: true });
	if (!(await save.isVisible())) return true;
	await save.click();
	return save.waitFor({ state: 'hidden', timeout: 3_000 }).then(
		() => true,
		() => false
	);
}

export async function nextStep(page: Page): Promise<void> {
	if (!(await leaveWizardSubpage(page))) return;
	await nextButton(page).click();
}

export async function openPreRegister(page: Page, path = PRE_REGISTER_PATH): Promise<void> {
	await page.goto(path);
	await expectStep(page, 'shelter');
}

export function unassignedChoice(page: Page): Locator {
	return page.getByRole('radio', { name: /^ไม่ระบุศูนย์/ });
}

export function specificShelterChoice(page: Page): Locator {
	return page.getByRole('radio', { name: /^ระบุศูนย์ที่ต้องการ/ });
}

export function shelterSearch(page: Page): Locator {
	return page.getByRole('combobox', { name: 'ค้นหาศูนย์พักพิง' });
}

export async function chooseShelter(
	page: Page,
	name: string | RegExp,
	query?: string
): Promise<void> {
	await specificShelterChoice(page).click();
	const text = query ?? (typeof name === 'string' ? name : '');
	await shelterSearch(page).fill(text);
	await page.getByRole('option', { name }).first().click();
	await expect(page.getByTestId('shelter-picked')).toBeVisible();
}

export function primaryCard(page: Page): Locator {
	return page.locator('#unified-member-0');
}

export function memberCard(page: Page, n: number): Locator {
	return page.locator(`#unified-member-${n - 1}`);
}

export function memberRows(page: Page): Locator {
	return page.getByTestId('wizard-member-row');
}

export function submitButton(page: Page): Locator {
	return page.getByTestId('wizard-footer').getByRole('button', { name: SUBMIT_LABEL });
}

/** Ticks the main consent (C1). Central-queue pre-register has no group A row. */
export async function acceptDisclaimer(page: Page): Promise<void> {
	await acceptFullConsent(page);
}

// ------------------------------------------------------------------ form steps

export interface AddressInput {
	houseNo?: string;
	landmark?: string;
	villageNo?: string;
	province?: string;
	district?: string;
	subdistrict?: string;
}

/** Pick one option of a SearchSelect (`#province`, `#district`, `#subdistrict`). */
export async function pickSearchSelect(page: Page, id: string, option: string): Promise<void> {
	await page.locator(`#${id}`).click();
	await page.getByRole('button', { name: option, exact: true }).click();
}

export async function fillAddress(page: Page, a: AddressInput = {}): Promise<void> {
	const v = {
		houseNo: '123/45',
		villageNo: 'หมู่ 4 ถ.กาญจนวนิช',
		province: 'สงขลา',
		district: 'หาดใหญ่',
		subdistrict: 'คอหงส์',
		...a
	};
	if (v.landmark) await page.locator('#residence-landmark').fill(v.landmark);
	if (v.houseNo) await page.locator('#address-no').fill(v.houseNo);
	if (v.villageNo) await page.locator('#village-no').fill(v.villageNo);
	if (v.province) await pickSearchSelect(page, 'province', v.province);
	if (v.district) await pickSearchSelect(page, 'district', v.district);
	if (v.subdistrict) await pickSearchSelect(page, 'subdistrict', v.subdistrict);
}

export interface MemberInput {
	firstName?: string;
	lastName?: string;
	nickname?: string;
	nationalId?: string;
	gender?: 'male' | 'female';
	phone?: string;
	birthYear?: string;
	age?: string;
}

export async function fillMember(page: Page, n: number, m: MemberInput): Promise<void> {
	const id = (name: string) => page.locator(`#member-${n}-${name}`);
	if (m.firstName !== undefined) await id('first-name').fill(m.firstName);
	if (m.lastName !== undefined) await id('last-name').fill(m.lastName);
	if (m.nickname !== undefined && (await id('nickname').count()) > 0) {
		await id('nickname').fill(m.nickname);
	}
	if (m.nationalId !== undefined || m.birthYear !== undefined || m.age !== undefined) {
		await openMoreDetails(page.locator(`#unified-member-${n}`));
	}
	if (m.nationalId !== undefined) await id('card-number').fill(m.nationalId);
	if (m.birthYear !== undefined) await id('birth-year').fill(m.birthYear);
	if (m.age !== undefined) await id('age').fill(m.age);
	if (m.gender) await page.locator(`label[for="member-${n}-gender-${m.gender}"]`).click();
	if (m.phone !== undefined) await id('phone').fill(m.phone);
}

/** The member editor shows optional sections as toggle chips ("+ ความต้องการพิเศษ"). */
async function openMemberPart(card: Locator, chip: string): Promise<void> {
	const toggle = card.getByRole('button', { name: chip, exact: true });
	if ((await toggle.count()) === 0) return;
	if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click();
}

export async function openMemberFold(
	card: Locator,
	name: 'ความต้องการพิเศษ' | 'ข้อมูลเพิ่มเติม'
): Promise<void> {
	if (name === 'ความต้องการพิเศษ') return openMemberPart(card, name);
	await openMemberPart(card, 'เลขบัตร / ปีเกิด / ศาสนา');
	await openMemberPart(card, 'ผู้ติดต่อฉุกเฉิน');
}

export async function openMoreDetails(card: Locator): Promise<void> {
	await openMemberFold(card, 'ข้อมูลเพิ่มเติม');
}

export async function editMember(page: Page, n: number): Promise<void> {
	await memberRows(page)
		.nth(n - 1)
		.click();
	await expect(memberCard(page, n)).toBeVisible();
}

export async function addMember(page: Page): Promise<void> {
	await page.getByRole('button', { name: 'เพิ่มสมาชิก', exact: true }).click();
}

/** Edits apply as typed; the editor is a page of its own, so go back to the list. */
export async function closeMemberPage(page: Page): Promise<void> {
	await leaveWizardSubpage(page);
}

export async function fillEmergencyContact(
	page: Page,
	c: { name?: string; phone?: string; relation?: string },
	{ save = true }: { save?: boolean } = {}
): Promise<void> {
	await editMember(page, 1);
	await openMoreDetails(primaryCard(page));
	if (c.name !== undefined) await page.locator('#emergency-name').fill(c.name);
	if (c.phone !== undefined) await page.locator('#emergency-phone').fill(c.phone);
	if (c.relation !== undefined) await page.locator('#emergency-relation').fill(c.relation);
	if (save) await closeMemberPage(page);
}

export async function openPets(page: Page): Promise<void> {
	const yes = page.getByRole('radio', { name: 'มี', exact: true });
	if ((await yes.getAttribute('aria-checked')) !== 'true') await yes.click();
}

export async function addPet(page: Page, kind: 'สุนัข' | 'แมว' | 'สัตว์อื่นๆ'): Promise<void> {
	await openPets(page);
	await page.locator('#unified-pets').getByRole('button', { name: kind, exact: true }).click();
}

export async function closePetPage(page: Page): Promise<void> {
	await leaveWizardSubpage(page);
}

export async function toContactStep(page: Page): Promise<void> {
	await nextStep(page);
	await expectStep(page, 'contact');
}

export const BASE_HEAD: MemberInput = {
	firstName: 'ทดสอบ',
	lastName: 'ระบบ',
	gender: 'male',
	phone: '0899999999'
};

export async function walkTo(
	page: Page,
	target: Exclude<WizardStep, 'shelter'>,
	o: { head?: MemberInput; address?: AddressInput } = {}
): Promise<void> {
	const stop = STEP_ORDER.indexOf(target);
	await toContactStep(page);
	if (stop === STEP_ORDER.indexOf('contact')) return;
	await fillMember(page, 0, { ...BASE_HEAD, ...o.head });
	await nextStep(page);
	await expectStep(page, 'address');
	if (stop === STEP_ORDER.indexOf('address')) return;
	await fillAddress(page, o.address);
	await nextStep(page);
	await expectStep(page, 'members');
	if (stop === STEP_ORDER.indexOf('members')) return;
	await nextStep(page);
	await expectStep(page, 'pets');
	if (stop === STEP_ORDER.indexOf('pets')) return;
	await nextStep(page);
	await expectStep(page, 'review');
}

export async function fillMinimalValid(
	page: Page,
	m: MemberInput & { phone: string } = { phone: fictitiousPhone() }
): Promise<void> {
	await walkTo(page, 'review', { head: m });
}

export function invalidFields(page: Page): Locator {
	return page.locator('form [aria-invalid="true"]');
}

/** Mock the system banner so layout checks do not depend on the target's live setting. */
export async function mockSystemBanner(page: Page, enabled: boolean): Promise<void> {
	await page.route('**/api/public/v1/system-banner', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(
				enabled
					? { enabled: true, message: 'ทดสอบระบบ', variant: 'warning' }
					: { enabled: false, message: '', variant: 'warning' }
			)
		})
	);
}
