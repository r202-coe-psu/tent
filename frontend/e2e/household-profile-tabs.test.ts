/**
 * E2E: the household profile page — four folder tabs, its popups, moving the whole family to
 * another zone and the read-only state after a merge — on an own `E2E` shelter with real CouchDB
 * (nothing mocked).
 *
 * Arrange: the CouchDB server admin provisions an `E2E HouseholdTabs …` shelter through the UI;
 * two households at the same address, one booked ahead and one of a single person are written to
 * its database (existing families are the precondition of this page, not what the suite tests);
 * a shelter_manager is created in `_users`.
 *
 * Proves what only a real browser and a real database can:
 *   - tabs on desktop, the menu at 375px, no sideways scrolling, `?tab=` deep link;
 *   - every popup is centred and fits the screen on desktop and on a phone;
 *   - changing the main contact, adding and removing a member are stored, and each family's status
 *     follows who is in it: the family a person leaves empty is cancelled and opens view-only;
 *   - a zone move writes one `zone_change` movement per person staying and leaves the others alone;
 *   - after a merge the source family opens view-only and links to the family it joined.
 *
 * Teardown: ledger (`recordCreatedShelter`) + `teardownShelter` + user delete.
 *
 * Tags: `@back-office` + `@critical`. Local: `docker compose up -d`, `pnpm seed:master`, then
 *   pnpm exec vite build --mode test   (PUBLIC_COUCH_PROXY=/couch)
 *   pnpm exec playwright test e2e/household-profile-tabs.test.ts
 */
import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import {
	bootstrapAdminSession,
	couchLogin,
	couchReq,
	createCouchUser,
	deleteCouchUser,
	seedSecurityQuestion,
	shelterManagerRoles,
	type TestUser
} from './helpers/couch';
import { CAN_WRITE, LOCAL_RUN_ID as RUN_ID, READ_ONLY_REASON } from './helpers/e2e-env';
import { injectSession, routeBrowserCouchThroughApp } from './helpers/login';
import { openAsShelterStaff } from './helpers/onsite';
import {
	expectHealthy,
	fictitiousNationalId,
	mockSystemBanner,
	watchPage,
	type PageHealth
} from './helpers/pre-register';
import { purgeCreatedData, recordCreatedShelter, teardownShelter } from './helpers/public-cleanup';
import { createShelterViaUi } from './helpers/staff-ui';

/** Id of this spec's created-data ledger (see helpers/public-cleanup.ts). */
const LEDGER_SUITE = 'household-profile-tabs';

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 15_000 });

const MARKER = `E2E HouseholdTabs ${RUN_ID}`;
const UPPER = RUN_ID.toUpperCase();
const LAST_NAME = `Hh${RUN_ID}`;
const FAMILY = `E2E ครอบครัว ${RUN_ID}`;
const TWIN = `E2E ครอบครัวซ้ำ ${RUN_ID}`;
const BOOKED = `E2E ครอบครัวจอง ${RUN_ID}`;
const SOLO = `E2E ครอบครัวเดี่ยว ${RUN_ID}`;
const DESKTOP = { width: 1280, height: 900 };
const PHONE = { width: 375, height: 812 };

const id = {
	family: `household:E2EHH${UPPER}A`,
	twin: `household:E2EHH${UPPER}B`,
	booked: `household:E2EHH${UPPER}C`,
	solo: `household:E2EHH${UPPER}D`,
	head: `evacuee:E2EHH${UPPER}HEAD`,
	member: `evacuee:E2EHH${UPPER}MEMBER`,
	away: `evacuee:E2EHH${UPPER}AWAY`,
	twinHead: `evacuee:E2EHH${UPPER}TWIN`,
	bookedHead: `evacuee:E2EHH${UPPER}BOOKED`,
	mover: `evacuee:E2EHH${UPPER}MOVER`
};
const fullName = (first: string) => `${first} ${LAST_NAME}`;

let shelterCode: string | undefined;
let liveWritesStarted = false;
let manager: TestUser | undefined;
let session = '';
/** Closed after every test even when an assertion threw. */
const openContexts = new Set<BrowserContext>();

const shelterDb = () => `shelter_${shelterCode!.toLowerCase()}`;

const base = () => {
	const now = new Date().toISOString();
	return { shelter_code: shelterCode, created_at: now, updated_at: now, created_by: 'e2e' };
};

let person = 0;
function evacueeDoc(_id: string, firstName: string, household_id: string, status = 'active') {
	return {
		...base(),
		_id,
		type: 'evacuee',
		schema_v: 15,
		first_name: firstName,
		last_name: LAST_NAME,
		gender: 'female',
		age: 40,
		phone: null,
		person_id: { cardType: 'national_id', number: fictitiousNationalId(Date.now() + ++person) },
		religion: 'buddhist',
		country: 'THAILAND',
		vulnerable_groups: [],
		special_needs: [],
		household_id,
		current_stay: { status, zone: 'E1', since: new Date().toISOString() },
		privacy: { search_excluded: false },
		registered_via: 'staff'
	};
}

function householdDoc(_id: string, label: string, head_evacuee_id: string) {
	return {
		...base(),
		_id,
		type: 'household',
		schema_v: 5,
		label,
		head_evacuee_id,
		status: 'checked_in',
		checkout_destination: null,
		municipality_zone: 'เขตทดสอบ',
		community: null,
		pets: [{ species: 'cat', count: 2, has_cage: false }],
		assets: null,
		vehicles: [{ type: 'car', license_plate: 'กก 0000' }],
		housing_type: null,
		residence_landmark: null,
		address_no: '99',
		village_no: '1',
		subdistrict: 'คอหงส์',
		district: 'หาดใหญ่',
		province: 'สงขลา',
		postal_code: '90110'
	};
}

type Doc = Record<string, unknown> & { _id: string };

async function readDoc(docId: string): Promise<Doc> {
	const res = await couchReq('GET', `/${shelterDb()}/${encodeURIComponent(docId)}`);
	expect(res.status, `GET ${docId}`).toBe(200);
	return res.data as Doc;
}

async function zoneMoves(): Promise<Doc[]> {
	const selector = { type: 'movement', action: 'zone_change' };
	const res = await couchReq('POST', `/${shelterDb()}/_find`, { selector, limit: 100 });
	expect(res.status).toBe(200);
	return (res.data as { docs: Doc[] }).docs;
}

async function openHousehold(
	browser: Browser,
	viewport: { width: number; height: number },
	householdId = id.family,
	query = ''
): Promise<{ page: Page; health: PageHealth }> {
	const page = await openAsShelterStaff(browser, manager!, session, shelterCode!);
	openContexts.add(page.context());
	await mockSystemBanner(page, false);
	await page.setViewportSize(viewport);
	const health = watchPage(page);
	await page.goto(`/back-office/households/edit/${encodeURIComponent(householdId)}${query}`);
	await expect(page.getByRole('heading', { level: 1 }).last()).toBeVisible({ timeout: 30_000 });
	return { page, health };
}

const dialog = (page: Page) => page.getByRole('dialog');
const panel = (page: Page) => page.getByRole('tabpanel');
/** Everything on this page that opens an edit window (the sidebar has none). */
const editButtons = (page: Page) => page.locator('main [aria-haspopup="dialog"]');

/** The members tab's button for taking this person out of the family. */
const removeButton = (page: Page, first: string) =>
	panel(page).getByRole('button', { name: `นำสมาชิกออกจากครอบครัว ${fullName(first)}` });

async function expectNoSidewaysScroll(page: Page): Promise<void> {
	const overflow = await page.evaluate(
		() => document.documentElement.scrollWidth - document.documentElement.clientWidth
	);
	expect(overflow, 'page is wider than the screen').toBeLessThanOrEqual(0);
}

/** The open window sits in the middle of the screen and fits on it. */
async function expectCentred(page: Page, title: string): Promise<void> {
	await expect(dialog(page)).toBeVisible();
	await expect(dialog(page)).toHaveAccessibleName(title);
	const box = (await dialog(page).boundingBox())!;
	const { width, height } = page.viewportSize()!;
	expect(Math.abs(box.x + box.width / 2 - width / 2), `${title} centred across`).toBeLessThan(10);
	expect(Math.abs(box.y + box.height / 2 - height / 2), `${title} centred down`).toBeLessThan(2);
	expect(box.x, `${title} side margin`).toBeGreaterThan(8);
	expect(box.y, `${title} top margin`).toBeGreaterThan(8);
	expect(
		await dialog(page).evaluate((el) => el.scrollWidth - el.clientWidth),
		`${title} is wider than its window`
	).toBeLessThanOrEqual(0);
}

test.afterAll(async () => {
	test.setTimeout(180_000);
	if (!CAN_WRITE || !liveWritesStarted) return;
	if (shelterCode) await teardownShelter(shelterCode).catch(() => undefined);
	shelterCode = undefined;
	if (manager) await deleteCouchUser(manager.name).catch(() => undefined);
});

test.describe('Household profile (own E2E shelter)', { tag: ['@critical', '@back-office'] }, () => {
	test.afterEach(async () => {
		for (const context of openContexts) await context.close().catch(() => undefined);
		openContexts.clear();
	});

	// eslint-disable-next-line no-empty-pattern -- Playwright needs a destructured first argument
	test.beforeEach(({}, testInfo) => {
		test.skip(!CAN_WRITE, READ_ONLY_REASON);
		test.skip(
			!shelterCode && !testInfo.title.startsWith('arrange'),
			'no E2E shelter this run (arrange failed)'
		);
	});

	test('arrange: an E2E shelter with two zones, its families and a manager', async ({ page }) => {
		test.setTimeout(240_000);
		liveWritesStarted = true;
		const admin = await bootstrapAdminSession();
		await routeBrowserCouchThroughApp(page);
		await injectSession(page, admin.user, admin.cookie);
		shelterCode = await createShelterViaUi(page, {
			name: `${MARKER} ศูนย์ทดสอบครอบครัว`,
			siteKind: 'host_house',
			lat: 7.006,
			lng: 100.498,
			subdistrict: 'คอหงส์',
			capacity: 40
		});
		recordCreatedShelter(shelterCode, LEDGER_SUITE);

		const found = await couchReq('POST', '/registry/_find', {
			selector: { type: 'shelter', code: shelterCode },
			limit: 1
		});
		const [shelter] = (found.data as { docs: Doc[] }).docs;
		const zones = ['E1', 'E2'].map((code) => ({
			...(shelter.zones as object[])[0],
			code,
			name: code,
			type: 'general',
			capacity: 20,
			status: 'active'
		}));
		const saved = await couchReq('PUT', `/registry/${encodeURIComponent(shelter._id)}`, {
			...shelter,
			zones
		});
		expect(saved.status).toBeLessThan(300);

		const seeded = await couchReq('POST', `/${shelterDb()}/_bulk_docs`, {
			docs: [
				householdDoc(id.family, FAMILY, id.head),
				householdDoc(id.twin, TWIN, id.twinHead),
				// Other addresses, so only TWIN is offered as a duplicate of FAMILY.
				{
					...householdDoc(id.booked, BOOKED, id.bookedHead),
					status: 'pre_registered',
					address_no: '55'
				},
				{ ...householdDoc(id.solo, SOLO, id.mover), address_no: '77' },
				evacueeDoc(id.head, 'E2EHead', id.family),
				evacueeDoc(id.member, 'E2EMember', id.family, 'room_confirmed'),
				evacueeDoc(id.away, 'E2EAway', id.family, 'temporary_leave'),
				evacueeDoc(id.twinHead, 'E2ETwin', id.twin),
				evacueeDoc(id.bookedHead, 'E2EBooked', id.booked, 'pre_registered'),
				evacueeDoc(id.mover, 'E2EMover', id.solo)
			]
		});
		for (const row of seeded.data as { ok?: boolean; error?: string; reason?: string }[]) {
			expect(row.ok, `seed row ${row.error} ${row.reason}`).toBe(true);
		}

		manager = {
			name: `hhtabs_mgr_${RUN_ID}`,
			password: 'Password1!',
			roles: shelterManagerRoles(shelterCode),
			display_name: `${MARKER} manager`
		};
		await createCouchUser(manager);
		await seedSecurityQuestion(manager.name);
		session = await couchLogin(manager.name, manager.password);
	});

	test('R1 desktop: header, four tabs and their panels', async ({ browser }) => {
		test.setTimeout(120_000);
		const { page, health } = await openHousehold(browser, DESKTOP);
		await expect(page.getByRole('heading', { level: 1, name: FAMILY })).toBeVisible();
		await expect(page.getByRole('tab')).toHaveCount(4);

		for (const [label, tab, text] of [
			['สมาชิก', 'members', fullName('E2EMember')],
			['ที่อยู่', 'address', 'คอหงส์'],
			['ทรัพย์สินและสัตว์เลี้ยง', 'assets', 'กก 0000'],
			['ประวัติ', 'history', 'ลงทะเบียนครอบครัว']
		]) {
			await page.getByRole('tab', { name: label, exact: true }).click();
			await expect(page).toHaveURL(new RegExp(`[?&]tab=${tab}$`));
			await expect(panel(page)).toContainText(text);
			await expectNoSidewaysScroll(page);
		}
		expectHealthy(health);
	});

	test('R2 phone: tabs are a menu, a section opens and goes back', async ({ browser }) => {
		test.setTimeout(120_000);
		const { page, health } = await openHousehold(browser, PHONE);
		await expect(page.locator('[data-profile-menu-item]')).toHaveCount(4);
		await expect(panel(page)).toBeHidden();

		for (const tab of ['members', 'address', 'assets', 'history']) {
			await page.locator(`[data-profile-menu-item="${tab}"]`).click();
			await expect(panel(page)).toBeVisible();
			await expectNoSidewaysScroll(page);
			await page.getByRole('button', { name: 'กลับไปเมนู' }).click();
			await expect(panel(page)).toBeHidden();
		}
		expectHealthy(health);
	});

	for (const [device, viewport] of [
		['desktop', DESKTOP],
		['phone', PHONE]
	] as const) {
		test(`every popup is centred and fits the screen on ${device}`, async ({ browser }) => {
			test.setTimeout(180_000);
			const { page, health } = await openHousehold(browser, viewport, id.family, '?tab=members');
			const close = async () => {
				await page.keyboard.press('Escape');
				await expect(dialog(page)).toBeHidden();
			};
			const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true });
			const inDialog = (name: string | RegExp) =>
				dialog(page).getByRole('button', { name, exact: true });

			await button('จัดการ').click();
			await expectCentred(page, 'จัดการครอบครัว');
			await inDialog(/^ย้ายโซน/).click();
			await expectCentred(page, 'ย้ายโซน');
			await close();

			await button('ตรวจและรวมครอบครัว').click();
			await expectCentred(page, 'รวมครอบครัว');
			await inDialog(`รวม ${TWIN} เข้าที่นี่`).click();
			await expectCentred(page, 'รวมครอบครัว?');
			await close();

			await button('เปลี่ยน').click();
			await expectCentred(page, 'เลือกผู้ติดต่อหลัก');
			await close();

			await button('จัดการสมาชิก').click();
			await expectCentred(page, 'จัดการสมาชิก');
			await inDialog(`นำ ${fullName('E2EMember')} ออกจากครอบครัว`).click();
			await expectCentred(page, 'นำออกจากครอบครัว?');
			await inDialog('กลับ').click();
			await expectCentred(page, 'จัดการสมาชิก');
			await close();

			await page.goto(page.url().replace('tab=members', 'tab=address'));
			await button('แก้ไขที่อยู่').click();
			await expectCentred(page, 'แก้ไขที่อยู่ครอบครัว');
			await close();

			await page.goto(page.url().replace('tab=address', 'tab=assets'));
			await button('แก้ไขรายการ').click();
			await expectCentred(page, 'แก้ไขทรัพย์สินและสัตว์เลี้ยง');
			await close();

			expect(await zoneMoves(), 'looking changes nothing').toHaveLength(0);
			expectHealthy(health);
		});
	}

	test('address and belongings are saved from the phone', async ({ browser }) => {
		test.setTimeout(120_000);
		const { page, health } = await openHousehold(browser, PHONE, id.family, '?tab=address');
		await page.getByRole('button', { name: 'แก้ไขที่อยู่', exact: true }).click();
		// This window does not save the housing type or landmark, so it must not offer them.
		await expect(dialog(page).getByLabel('ประเภทที่อยู่อาศัย')).toHaveCount(0);
		await expect(dialog(page).getByLabel(/^จุดสังเกต/)).toHaveCount(0);
		await dialog(page).getByLabel('ชุมชน').fill('ชุมชนทดสอบ');
		await dialog(page).getByRole('button', { name: 'บันทึก', exact: true }).click();
		await expect(page.getByText('บันทึกที่อยู่แล้ว')).toBeVisible();
		await expect(panel(page)).toContainText('ชุมชนทดสอบ');

		await page.goto(page.url().replace('tab=address', 'tab=assets'));
		await page.getByRole('button', { name: 'แก้ไขรายการ', exact: true }).click();
		await dialog(page)
			.getByRole('textbox', { name: /สัมภาระ/ })
			.fill('แฟ้มเอกสาร');
		await dialog(page).getByRole('button', { name: 'บันทึก', exact: true }).click();
		await expect(page.getByText('บันทึกทรัพย์สินและสัตว์เลี้ยงแล้ว')).toBeVisible();
		await expect(panel(page)).toContainText('แฟ้มเอกสาร');

		expect(await readDoc(id.family)).toMatchObject({
			community: 'ชุมชนทดสอบ',
			address_no: '99',
			housing_type: null,
			assets: { description: 'แฟ้มเอกสาร' },
			vehicles: [{ type: 'car', license_plate: 'กก 0000' }],
			status: 'checked_in'
		});
		expectHealthy(health);
	});

	test('the main contact changes to another member and is stored', async ({ browser }) => {
		test.setTimeout(120_000);
		const { page, health } = await openHousehold(browser, DESKTOP);
		await page.getByRole('button', { name: 'เปลี่ยน', exact: true }).click();
		await dialog(page)
			.getByRole('button', { name: `เลือก ${fullName('E2EMember')}` })
			.click();
		await expect(page.getByText('เปลี่ยนผู้ติดต่อหลักแล้ว')).toBeVisible();
		await expect(dialog(page)).toBeHidden();
		// The main contact is the one person the members tab does not offer to remove.
		await expect(removeButton(page, 'E2EHead')).toBeVisible();
		await expect(removeButton(page, 'E2EMember')).toHaveCount(0);

		expect(await readDoc(id.family)).toMatchObject({
			head_evacuee_id: id.member,
			label: FAMILY,
			status: 'checked_in'
		});
		expect(await readDoc(id.head), 'the former contact stays in the family').toMatchObject({
			household_id: id.family
		});
		expectHealthy(health);
	});

	test('adding a person moves them in and cancels the family they left empty', async ({
		browser
	}) => {
		test.setTimeout(120_000);
		const { page, health } = await openHousehold(browser, DESKTOP, id.booked);
		await page.getByRole('button', { name: 'จัดการสมาชิก', exact: true }).click();
		await dialog(page).getByLabel('ค้นหาผู้พักพิงเพื่อเพิ่ม').fill(fullName('E2EMover'));
		await dialog(page)
			.getByRole('button', { name: `เพิ่ม ${fullName('E2EMover')}` })
			.click();
		await expect(dialog(page).getByRole('status')).toHaveText(`เพิ่ม ${fullName('E2EMover')} แล้ว`);
		await dialog(page).getByRole('button', { name: 'เสร็จสิ้น' }).click();
		await expect(panel(page)).toContainText(fullName('E2EMover'));

		expect(await readDoc(id.mover)).toMatchObject({ household_id: id.booked });
		expect(await readDoc(id.booked), 'someone staying makes the family checked in').toMatchObject({
			head_evacuee_id: id.bookedHead,
			status: 'checked_in'
		});
		expect(await readDoc(id.solo)).toMatchObject({ head_evacuee_id: null, status: 'cancelled' });
		expectHealthy(health);
	});

	test('a cancelled family opens view-only on every tab', async ({ browser }) => {
		test.setTimeout(120_000);
		const { page, health } = await openHousehold(browser, DESKTOP, id.solo);
		await expect(page.getByRole('heading', { level: 1, name: SOLO })).toBeVisible();
		await expect(
			page.getByText('การลงทะเบียนนี้ถูกยกเลิกแล้ว จึงเปิดดูได้อย่างเดียว')
		).toBeVisible();
		for (const label of ['สมาชิก', 'ที่อยู่', 'ทรัพย์สินและสัตว์เลี้ยง', 'ประวัติ']) {
			await page.getByRole('tab', { name: label, exact: true }).click();
			await expect(page.getByRole('tab', { name: label, exact: true })).toHaveAttribute(
				'aria-selected',
				'true'
			);
			await expect(editButtons(page)).toHaveCount(0);
		}
		expectHealthy(health);
	});

	test('removing a person leaves their stay alone and updates the family', async ({ browser }) => {
		test.setTimeout(120_000);
		const before = await readDoc(id.mover);
		const { page, health } = await openHousehold(browser, DESKTOP, id.booked);
		await removeButton(page, 'E2EMover').click();
		await dialog(page).getByRole('button', { name: 'นำออก', exact: true }).click();
		await expect(page.getByText('นำออกจากครอบครัวแล้ว')).toBeVisible();
		await expect(dialog(page)).toBeHidden();
		await expect(panel(page)).not.toContainText(fullName('E2EMover'));

		expect(await readDoc(id.mover)).toMatchObject({
			household_id: null,
			current_stay: before.current_stay
		});
		expect(await readDoc(id.booked), 'only the person booked ahead is left').toMatchObject({
			head_evacuee_id: id.bookedHead,
			status: 'pre_registered'
		});
		expectHealthy(health);
	});

	test('moving the family records a zone change for each person staying', async ({ browser }) => {
		test.setTimeout(120_000);
		const { page, health } = await openHousehold(browser, DESKTOP);
		await page.getByRole('button', { name: 'จัดการ', exact: true }).click();
		await dialog(page)
			.getByRole('button', { name: /^ย้ายโซน/ })
			.click();
		await dialog(page).getByRole('button', { name: /E2/ }).first().click();
		await dialog(page)
			.getByRole('button', { name: /^ย้าย 2 คนไป/ })
			.click();
		await expect(page.getByText(/^ย้าย 2 คนไป.*แล้ว$/)).toBeVisible();
		await expect(dialog(page)).toBeHidden();

		const moves = await zoneMoves();
		expect(moves.map((m) => [m.evacuee_id, m.zone]).sort()).toEqual([
			[id.head, 'E2'],
			[id.member, 'E2']
		]);
		const zoneOf = async (docId: string) =>
			((await readDoc(docId)).current_stay as { zone: string }).zone;
		expect(await zoneOf(id.head)).toBe('E2');
		expect(await zoneOf(id.away), 'a person on leave keeps their zone').toBe('E1');
		expectHealthy(health);
	});

	test('a merged family opens view-only and links to the family it joined', async ({ browser }) => {
		test.setTimeout(120_000);
		const { page, health } = await openHousehold(browser, DESKTOP);
		await expect(editButtons(page)).not.toHaveCount(0);
		await page.getByRole('button', { name: 'ตรวจและรวมครอบครัว' }).click();
		await dialog(page)
			.getByRole('button', { name: `รวม ${TWIN} เข้าที่นี่` })
			.click();
		await dialog(page).getByRole('button', { name: 'รวมครอบครัว', exact: true }).click();
		await expect(page.getByText('รวมครอบครัวแล้ว')).toBeVisible();
		await expect(panel(page)).toContainText(fullName('E2ETwin'));

		await page.goto(`/back-office/households/edit/${encodeURIComponent(id.twin)}`);
		await expect(page.getByText('ครอบครัวนี้ถูกรวมแล้ว จึงเปิดดูได้อย่างเดียว')).toBeVisible();
		await expect(editButtons(page)).toHaveCount(0);
		await page.getByRole('link', { name: 'เปิดครอบครัวปลายทาง' }).click();
		await expect(page.getByRole('heading', { level: 1, name: FAMILY })).toBeVisible();
		expectHealthy(health);
	});

	test('Z teardown leaves no E2E shelter or staff of this run', async () => {
		test.setTimeout(240_000);
		const code = shelterCode!;
		const created = await purgeCreatedData(LEDGER_SUITE, MARKER);
		if (!created.shelters.includes(code)) await teardownShelter(code);
		shelterCode = undefined;
		expect((await couchReq('GET', `/shelter_${code.toLowerCase()}`)).status).toBe(404);

		await deleteCouchUser(manager!.name);
		const user = await couchReq(
			'GET',
			`/_users/org.couchdb.user:${encodeURIComponent(manager!.name)}`
		);
		expect(user.status).toBe(404);
		manager = undefined;
	});
});
