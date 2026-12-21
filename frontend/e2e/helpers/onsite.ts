/**
 * Station 1 / 2 / 3 + scan helpers for the live onsite `@release` suite.
 * Locators mirror `registration-evacuee.test.ts` (UI-driven, no DB seeds).
 */
import { expect, type Browser, type Locator, type Page } from '@playwright/test';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import { type TestUser } from './couch';
import { injectSession, routeBrowserCouchThroughApp } from './login';
import { leaveWizardSubpage } from './pre-register';
import { pinActiveShelter } from './staff-ui';

export const INTAKE_SEARCH_LABEL = 'เลขบัตรประชาชน / หนังสือเดินทาง / ชื่อ-นามสกุล / เบอร์โทร';

export const STAY_STATUS = {
	arriving: 'รายงานตัวแล้ว · รอจัดโซน',
	active: 'เข้าพักแล้ว',
	roomConfirmed: 'ยืนยันถึงโซนแล้ว',
	checkedOut: 'ออกจากศูนย์แล้ว'
} as const;

export interface OnsitePerson {
	firstName: string;
	lastName: string;
	gender: 'male' | 'female';
	nationalId: string;
	phone?: string;
	age?: string;
}

export const fullName = (p: Pick<OnsitePerson, 'firstName' | 'lastName'>) =>
	`${p.firstName} ${p.lastName}`;

/** Open a fresh context signed in as `user`, pinned to `shelterCode`. */
export async function openAsShelterStaff(
	browser: Browser,
	user: Pick<TestUser, 'name' | 'roles'>,
	authSession: string,
	shelterCode: string
): Promise<Page> {
	const context = await browser.newContext();
	const page = await context.newPage();
	await routeBrowserCouchThroughApp(page);
	await injectSession(page, user, authSession);
	await pinActiveShelter(page, shelterCode);
	return page;
}

export async function openStation1(page: Page): Promise<Locator> {
	await page.goto('/onsite/people');
	await expect(page.getByRole('heading', { name: 'ทะเบียนผู้พักพิง' })).toBeVisible({
		timeout: 20_000
	});
	return page.getByLabel(INTAKE_SEARCH_LABEL);
}

export async function searchStation1(page: Page, query: string): Promise<void> {
	await (await openStation1(page)).fill(query);
}

export async function wizardNext(page: Page): Promise<void> {
	await leaveWizardSubpage(page);
	await page.getByRole('button', { name: 'ถัดไป', exact: true }).click();
}

export async function revealMemberIdentity(card: Locator): Promise<void> {
	const chip = card.getByRole('button', { name: 'เลขบัตร / ปีเกิด / ศาสนา' });
	if ((await chip.count()) > 0) {
		if ((await chip.getAttribute('aria-pressed')) === 'false') await chip.click();
		return;
	}
	const fold = card.getByRole('button', { name: /^ข้อมูลเพิ่มเติม/ });
	if ((await fold.count()) > 0 && (await fold.getAttribute('aria-expanded')) !== 'true') {
		await fold.click();
	}
}

export async function fillMemberCard(page: Page, index: number, m: OnsitePerson): Promise<void> {
	const card = page.locator(`#unified-member-${index}`);
	await expect(card).toBeVisible();
	await revealMemberIdentity(card);
	await card.locator(`#member-${index}-card-number`).fill(m.nationalId);
	await card.locator(`#member-${index}-first-name`).fill(m.firstName);
	await card.locator(`#member-${index}-last-name`).fill(m.lastName);
	await card.locator(`#member-${index}-gender-${m.gender}`).click({ force: true });
	if (m.age) await card.locator(`#member-${index}-age`).fill(m.age);
	const noPhone = card.locator(`#member-${index}-no-phone`);
	const noPhoneTicked = async () =>
		(await noPhone.count()) > 0 && (await noPhone.getAttribute('aria-checked')) === 'true';
	if (m.phone) {
		if (await noPhoneTicked()) await noPhone.click();
		await card.locator(`#member-${index}-phone`).fill(m.phone);
	} else if ((await noPhone.count()) > 0 && !(await noPhoneTicked())) {
		// The phone field opens ready to type; a member without one must tick "no phone".
		await noPhone.click();
	}
}

const ADDRESS_PICKS = [
	['province', 'สงขลา'],
	['district', 'หาดใหญ่'],
	['subdistrict', 'คอหงส์']
] as const;

export async function fillWalkInAddress(
	page: Page,
	addressNo: string,
	villageNo?: string
): Promise<void> {
	await page.locator('#address-no').fill(addressNo);
	if (villageNo) await page.locator('#village-no').fill(villageNo);
	for (const [id, option] of ADDRESS_PICKS) {
		await page.locator(`#${id}`).click();
		await page.getByRole('button', { name: option, exact: true }).click();
	}
}

/** Quiet zone the Person QR is rendered with (`evacuee-qr-modal.svelte`, `margin: 1`). */
const PERSON_QR_MARGIN = 1;

/**
 * Read a QR `<img>` and return what it encodes.
 *
 * The page only paints the image on a canvas and hands back its pixels; the decoding (jsQR)
 * happens here in Node. Nothing is injected into the page, so the app's Content-Security-Policy
 * (`script-src 'self'` + nonce, #704) stays in force — injecting html5-qrcode as an inline
 * script tag is what it blocked (#733). A white border is added and a 2× copy is tried
 * too, so a QR rendered with a thin quiet zone still decodes.
 *
 * Person QRs keep a last-resort exact check: the enclosing card's `qr-identity-card-<ulid>` id
 * names the candidate, and the image must match the `qrcode` matrix for `evacuee:<ulid>` module
 * for module.
 */
export async function decodeQrImage(page: Page, img: Locator): Promise<string> {
	const src = await img.getAttribute('src');
	if (!src?.startsWith('data:image')) throw new Error('QR <img> has no data-URL source');
	let decoded: string | null = null;
	for (const scale of [1, 2]) {
		const pixels = await page.evaluate(
			async ({ dataUrl, scale }) => {
				const bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob());
				const pad = 16 * scale;
				const canvas = document.createElement('canvas');
				canvas.width = bitmap.width * scale + pad * 2;
				canvas.height = bitmap.height * scale + pad * 2;
				const ctx = canvas.getContext('2d')!;
				ctx.imageSmoothingEnabled = false;
				ctx.fillStyle = '#ffffff';
				ctx.fillRect(0, 0, canvas.width, canvas.height);
				ctx.drawImage(bitmap, pad, pad, bitmap.width * scale, bitmap.height * scale);
				const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
				return { data: Array.from(data), width, height };
			},
			{ dataUrl: src, scale }
		);
		decoded = jsQR(Uint8ClampedArray.from(pixels.data), pixels.width, pixels.height)?.data ?? null;
		if (decoded) break;
	}
	if (decoded) return decoded;

	const cardId = await img
		.locator('xpath=ancestor::*[starts-with(@id, "qr-identity-card-")][1]')
		.getAttribute('id');
	if (!cardId) throw new Error('QR could not be decoded and has no qr-identity-card ancestor');
	const candidate = `evacuee:${cardId.slice('qr-identity-card-'.length)}`;
	const { modules } = QRCode.create(candidate);
	const span = modules.size + PERSON_QR_MARGIN * 2;
	const dark = await page.evaluate(
		async ({ dataUrl, span, margin, size }) => {
			const bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob());
			const canvas = document.createElement('canvas');
			canvas.width = bitmap.width;
			canvas.height = bitmap.height;
			const ctx = canvas.getContext('2d')!;
			ctx.drawImage(bitmap, 0, 0);
			const { data } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
			const step = bitmap.width / span;
			const cells: boolean[] = [];
			for (let row = 0; row < size; row++) {
				for (let col = 0; col < size; col++) {
					const x = Math.floor((col + margin + 0.5) * step);
					const y = Math.floor((row + margin + 0.5) * step);
					const i = (y * bitmap.width + x) * 4;
					cells.push((data[i] + data[i + 1] + data[i + 2]) / 3 < 128);
				}
			}
			return cells;
		},
		{ dataUrl: src, span, margin: PERSON_QR_MARGIN, size: modules.size }
	);
	const expected = Array.from(modules.data, (bit) => bit === 1);
	if (dark.length !== expected.length || dark.some((d, i) => d !== expected[i])) {
		throw new Error(`QR could not be decoded and does not encode ${candidate}`);
	}
	return candidate;
}

/**
 * On the print screen, check every member has a label preview. CR-233 A3: the preview carries the
 * current Person QR — the bare `evacuee:{ULID}` for a just-registered person (nothing printed yet).
 */
export async function expectPrintScreen(page: Page, people: OnsitePerson[]): Promise<void> {
	await expect(page.getByRole('heading', { name: 'ลงทะเบียนสำเร็จ' })).toBeVisible({
		timeout: 30_000
	});
	await expect(page.getByText(`${people.length} คน`, { exact: true })).toBeVisible();
	for (const p of people) {
		const qr = page.getByAltText(`QR Code สำหรับ ${fullName(p)}`);
		await expect(qr).toBeVisible({ timeout: 15_000 });
		expect(await decodeQrImage(page, qr)).toMatch(/^evacuee:[0-9A-HJKMNP-TV-Z]{26}$/);
	}
}

/**
 * Evacuee ids (`evacuee:{ULID}`), read from the profile URL the Station 1 search result opens.
 * The caller must be free to leave the current page.
 */
export async function evacueeIdsFromSearch(
	page: Page,
	people: OnsitePerson[]
): Promise<Record<string, string>> {
	const ids: Record<string, string> = {};
	for (const p of people) {
		await expect(async () => {
			await searchStation1(page, p.nationalId);
			await expect(page.getByText('กำลังค้นหา...')).toHaveCount(0, { timeout: 25_000 });
			const hit = page
				.getByRole('listitem')
				.filter({ hasText: fullName(p) })
				.first();
			await expect(hit).toBeVisible({ timeout: 10_000 });
			await hit.getByRole('button', { name: 'ดูสถานะ' }).click();
			await page.waitForURL(/\/onsite\/people\/evacuee-profile-view\/evacuee:/, {
				timeout: 15_000
			});
		}).toPass({ timeout: 75_000, intervals: [1_000, 3_000] });
		const id = decodeURIComponent(new URL(page.url()).pathname.split('/').pop()!);
		expect(id).toMatch(/^evacuee:[0-9A-Z]{26}$/);
		ids[p.firstName] = id;
	}
	return ids;
}

export async function finishPrintScreen(page: Page): Promise<void> {
	await page.getByRole('button', { name: 'กลับคิวทะเบียน' }).first().click();
	await expect(page).toHaveURL(/\/onsite\/people$/);
}

export async function expectStay(
	desk: Page,
	p: OnsitePerson,
	status: string,
	zoneName?: string
): Promise<void> {
	// The hit list renders only after BOTH the local and the central-pool search settle, so a slow
	// pool search (BFF -> FastAPI) hides a perfectly good local hit. Wait for the spinner to clear,
	// and if the hit is still absent re-issue the search instead of waiting on a stale one.
	await expect(async () => {
		await searchStation1(desk, p.nationalId);
		await expect(desk.getByText('กำลังค้นหา...')).toHaveCount(0, { timeout: 25_000 });
		const hit = desk
			.getByRole('listitem')
			.filter({ hasText: fullName(p) })
			.first();
		await expect(hit).toBeVisible({ timeout: 10_000 });
		await expect(hit).toContainText(`สถานะ: ${status}`, { timeout: 5_000 });
		if (zoneName) await expect(hit).toContainText(`โซน ${zoneName}`, { timeout: 5_000 });
	}).toPass({ timeout: 75_000, intervals: [1_000, 3_000] });
}

export interface ScreeningFill {
	conditions: string;
	medications?: string;
	allergies?: string;
	notes?: string;
	careTrack?: 'normal' | 'fast_track';
}

/**
 * Enter tags through a `MasterTagInput` picker (CR-186/187). `raw` is comma-separated;
 * each value goes through the picker's "เพิ่ม" option, which stores a master code when
 * the text matches an active master label and free text otherwise.
 */
async function fillMasterTags(
	page: Page,
	inputId: string,
	searchPlaceholder: string,
	raw: string
): Promise<void> {
	const values = raw
		.split(',')
		.map((v) => v.trim())
		.filter(Boolean);
	for (const value of values) {
		await page.locator(`#${inputId}`).click();
		await page.getByPlaceholder(searchPlaceholder).fill(value);
		await page.getByRole('option', { name: `เพิ่ม “${value}”` }).click();
		await page.keyboard.press('Escape');
	}
}

/** Enter โรคประจำตัว through the `chronic_disease` tag picker (CR-186). */
export async function fillConditionTags(
	page: Page,
	conditions: string,
	idPrefix = 'med'
): Promise<void> {
	await fillMasterTags(page, `${idPrefix}-conditions`, 'ค้นหาโรคประจำตัว...', conditions);
}

/** Enter อาการแพ้ through the `allergy` tag picker (CR-187). */
export async function fillAllergyTags(
	page: Page,
	allergies: string,
	idPrefix = 'med'
): Promise<void> {
	await fillMasterTags(page, `${idPrefix}-allergies`, 'ค้นหาสิ่งที่แพ้...', allergies);
}

export async function screenEvacuee(
	page: Page,
	evacueeId: string,
	fill: ScreeningFill
): Promise<void> {
	await page.goto(`/onsite/medical-screening/${evacueeId}`);
	await expect(page.getByText('จุดคัดกรองสุขภาพ', { exact: true }).first()).toBeVisible({
		timeout: 20_000
	});
	await fillConditionTags(page, fill.conditions);
	if (fill.medications) await page.locator('#med-medications').fill(fill.medications);
	if (fill.allergies) await fillAllergyTags(page, fill.allergies);
	if (fill.notes) await page.locator('#med-general-symptoms').fill(fill.notes);
	if (fill.careTrack) await page.locator(`label[for="med-care-track-${fill.careTrack}"]`).click();
	await page.getByRole('button', { name: 'บันทึกผลคัดกรอง' }).click();
	await expect(page.getByRole('heading', { name: 'บันทึกผลคัดกรองแล้ว' })).toBeVisible({
		timeout: 20_000
	});
}

export async function assignZone(page: Page, evacueeId: string, zoneName: string): Promise<void> {
	await page.goto(`/onsite/zoning/${evacueeId}`);
	await expect(page.getByText('จุดจัดโซน', { exact: true }).first()).toBeVisible({
		timeout: 20_000
	});
	await page.locator('div.grid button', { hasText: zoneName }).first().click();
	await page.getByRole('button', { name: 'จัดเข้าโซน (รอยืนยันถึงโซน)' }).click();
	await expect(page).toHaveURL(/\/onsite\/zoning$/, { timeout: 20_000 });
}

export async function confirmArrivalInZone(page: Page, evacueeId: string): Promise<void> {
	await page.goto(`/onsite/zoning/${evacueeId}`);
	await expect(page.getByText('จุดจัดโซน', { exact: true }).first()).toBeVisible({
		timeout: 20_000
	});
	await page.getByRole('button', { name: 'ยืนยันถึงโซน', exact: true }).click();
	await expect(page).toHaveURL(/\/onsite\/zoning$/, { timeout: 20_000 });
}

async function scanAndSelectOnly(page: Page, payload: string, others: string[]): Promise<void> {
	await page.goto('/onsite/scan-check-in-out');
	await expect(page.getByRole('heading', { name: /สแกนเข้า-ออกศูนย์/ })).toBeVisible({
		timeout: 20_000
	});
	await page.getByPlaceholder('กรอกรหัส หรือ สแกน QR...').fill(payload);
	await page.getByRole('button', { name: 'ตกลง' }).click();
	if (others.length > 0) {
		await expect(page.getByText('จัดการเช็คอิน/เช็คเอาต์พร้อมกับครอบครัว')).toBeVisible({
			timeout: 15_000
		});
	}
	for (const other of others) {
		const box = page.locator('label', { hasText: other }).locator('input[type=checkbox]');
		if (await box.isEnabled()) await box.uncheck();
	}
}

/** Open the scan page and submit `payload` once, without touching anyone selected afterwards. */
export async function submitScan(page: Page, payload: string): Promise<void> {
	await page.goto('/onsite/scan-check-in-out');
	await expect(page.getByRole('heading', { name: /สแกนเข้า-ออกศูนย์/ })).toBeVisible({
		timeout: 20_000
	});
	await page.getByPlaceholder('กรอกรหัส หรือ สแกน QR...').fill(payload);
	await page.getByRole('button', { name: 'ตกลง' }).click();
}

/** Check out through the scan page; the reason goes in the check-out dialog. */
export async function checkOutByScan(
	page: Page,
	id: string,
	others: string[],
	reason: string
): Promise<void> {
	await scanAndSelectOnly(page, id, others);
	await page.getByRole('button', { name: 'เช็คเอาต์', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'เหตุผลการเช็คเอาต์' });
	let matchedPreset = false;
	for (const radio of await dialog.getByRole('radio').all()) {
		if ((await radio.getAttribute('data-reason')) === reason) {
			await radio.click();
			matchedPreset = true;
			break;
		}
	}
	if (!matchedPreset) {
		await dialog.locator('[data-reason="other"]').click();
		await dialog.getByLabel(/รายละเอียดเพิ่มเติม/).fill(reason);
	}
	await dialog.getByRole('button', { name: 'ยืนยันเช็คเอาต์' }).click();
	await expect(page.getByText('เช็คเอาต์สำเร็จ 1 คน')).toBeVisible({ timeout: 15_000 });
}

/** Check in through the scan page; someone with no zone to return to gets the zone dialog. */
export async function checkInByScan(
	page: Page,
	id: string,
	others: string[],
	zoneCode: string
): Promise<void> {
	await scanAndSelectOnly(page, id, others);
	await page.getByRole('button', { name: 'เช็คอิน', exact: true }).click();
	const success = page.getByText('เช็คอินสำเร็จ 1 คน');
	const zoneDialog = page.getByRole('dialog', { name: 'เลือกโซนสำหรับเช็คอิน' });
	await expect(success.or(zoneDialog)).toBeVisible({ timeout: 15_000 });
	if (await zoneDialog.isVisible()) {
		const picker = zoneDialog.locator('[aria-label="โซนสำหรับเช็คอิน"]');
		if ((await picker.count()) > 0) {
			await picker.click();
			await page.getByRole('option', { name: new RegExp(`\\(${zoneCode}\\)$`) }).click();
		} else {
			await zoneDialog.getByLabel('รหัสโซน').fill(zoneCode);
		}
		await zoneDialog.getByRole('button', { name: 'ยืนยันเช็คอิน' }).click();
	}
	await expect(success).toBeVisible({ timeout: 15_000 });
}
