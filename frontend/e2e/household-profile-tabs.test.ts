/**
 * E2E: the household profile page — six folder tabs, its popups, moving the whole family to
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
 *   - belongings, vehicles and pets are saved one section at a time, the other two untouched, and
 *     an older pet row counting several animals survives a save as it was;
 *   - vehicles and belongings can be taken away again, and clearing the text keeps the photo;
 *   - a click beside an edit window neither closes it nor loses the typing;
 *   - cancelling a pre-registration cancels the family and its member, only after confirming;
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
const TABS = ['สมาชิก', 'ที่อยู่', 'ทรัพย์สิน', 'ยานพาหนะ', 'สัตว์เลี้ยง', 'ประวัติ'];
const NOTHING = `E2E ครอบครัวไม่มีของ ${RUN_ID}`;
const DESKTOP = { width: 1280, height: 900 };
const PHONE = { width: 375, height: 812 };

const id = {
	family: `household:E2EHH${UPPER}A`,
	twin: `household:E2EHH${UPPER}B`,
	booked: `household:E2EHH${UPPER}C`,
	solo: `household:E2EHH${UPPER}D`,
	empty: `household:E2EHH${UPPER}E`,
	head: `evacuee:E2EHH${UPPER}HEAD`,
	member: `evacuee:E2EHH${UPPER}MEMBER`,
	away: `evacuee:E2EHH${UPPER}AWAY`,
	twinHead: `evacuee:E2EHH${UPPER}TWIN`,
	bookedHead: `evacuee:E2EHH${UPPER}BOOKED`,
	mover: `evacuee:E2EHH${UPPER}MOVER`,
	emptyHead: `evacuee:E2EHH${UPPER}EMPTY`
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

/** Packed the way the registration form stores it, then an older hand-typed row counting several animals. */
const PETS = [
	{
		species: 'other',
		count: 1,
		notes: 'กระต่าย | ชื่อ: ปุยฝ้าย | ขนขาว',
		has_cage: true,
		image_url: null
	},
	{ species: 'cat', count: 2, notes: 'ชื่อ:ส้ม|กินอาหารเปียก' }
];
const BAG_PHOTO = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

const PNG = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
	'base64'
);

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
		pets: PETS,
		assets: { description: 'กระเป๋า 1 ใบ', image_url: BAG_PHOTO },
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

/** One animal's (or group's) fields in the pets window, by its heading. */
const petForm = (page: Page, heading: string) =>
	dialog(page)
		.locator('section')
		.filter({ has: page.getByRole('heading', { name: heading, exact: true }) });

async function saveDialog(page: Page, message: string): Promise<void> {
	await dialog(page).getByRole('button', { name: 'บันทึก', exact: true }).click();
	await expect(page.getByText(message).last()).toBeVisible();
	await expect(dialog(page)).toBeHidden();
}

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
				{
					...householdDoc(id.empty, NOTHING, id.emptyHead),
					address_no: '88',
					pets: [],
					vehicles: [],
					assets: null
				},
				evacueeDoc(id.head, 'E2EHead', id.family),
				evacueeDoc(id.member, 'E2EMember', id.family, 'room_confirmed'),
				evacueeDoc(id.away, 'E2EAway', id.family, 'temporary_leave'),
				evacueeDoc(id.twinHead, 'E2ETwin', id.twin),
				evacueeDoc(id.bookedHead, 'E2EBooked', id.booked, 'pre_registered'),
				evacueeDoc(id.mover, 'E2EMover', id.solo),
				evacueeDoc(id.emptyHead, 'E2EEmpty', id.empty)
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

	test('R1 desktop: header, six tabs and their panels', async ({ browser }) => {
		test.setTimeout(120_000);
		const { page, health } = await openHousehold(browser, DESKTOP);
		await expect(page.getByRole('heading', { level: 1, name: FAMILY })).toBeVisible();
		await expect(page.getByRole('tab')).toHaveCount(6);

		for (const [label, tab, text] of [
			['สมาชิก', 'members', fullName('E2EMember')],
			['ที่อยู่', 'address', 'คอหงส์'],
			['ทรัพย์สิน', 'assets', 'กระเป๋า 1 ใบ'],
			['ยานพาหนะ', 'vehicles', 'กก 0000'],
			['สัตว์เลี้ยง', 'pets', 'ปุยฝ้าย'],
			['ประวัติ', 'history', 'ลงทะเบียนครอบครัว']
		]) {
			await page.getByRole('tab', { name: label, exact: true }).click();
			await expect(page).toHaveURL(new RegExp(`[?&]tab=${tab}$`));
			await expect(panel(page)).toContainText(text);
			await expectNoSidewaysScroll(page);
		}
		expectHealthy(health);
	});

	test('?tab= opens the vehicles and the pets tab', async ({ browser }) => {
		const { page, health } = await openHousehold(browser, DESKTOP, id.family, '?tab=vehicles');
		await expect(page.getByRole('tab', { name: 'ยานพาหนะ' })).toHaveAttribute(
			'aria-selected',
			'true'
		);
		await expect(panel(page)).toContainText('กก 0000');
		await page.goto(page.url().replace('tab=vehicles', 'tab=pets'));
		await expect(page.getByRole('tab', { name: 'สัตว์เลี้ยง' })).toHaveAttribute(
			'aria-selected',
			'true'
		);
		await expect(panel(page)).toContainText('ปุยฝ้าย');
		expectHealthy(health);
	});

	test('R2 phone: tabs are a menu, a section opens and goes back', async ({ browser }) => {
		test.setTimeout(120_000);
		const { page, health } = await openHousehold(browser, PHONE);
		await expect(page.locator('[data-profile-menu-item]')).toHaveCount(6);
		await expect(panel(page)).toBeHidden();

		for (const tab of ['members', 'address', 'assets', 'vehicles', 'pets', 'history']) {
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

			for (const [tab, title] of [
				['assets', 'แก้ไขทรัพย์สิน'],
				['vehicles', 'แก้ไขยานพาหนะ'],
				['pets', 'แก้ไขสัตว์เลี้ยง']
			]) {
				await page.goto(page.url().replace(/tab=\w+/, `tab=${tab}`));
				await button(title!).click();
				await expectCentred(page, title!);
				await close();
			}

			expect(await zoneMoves(), 'looking changes nothing').toHaveLength(0);
			expectHealthy(health);
		});
	}

	test('the address is saved from the phone', async ({ browser }) => {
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

		expect(await readDoc(id.family)).toMatchObject({
			community: 'ชุมชนทดสอบ',
			address_no: '99',
			housing_type: null,
			status: 'checked_in'
		});
		expectHealthy(health);
	});

	test('each window saves its own section and leaves the other two as stored', async ({
		browser
	}) => {
		test.setTimeout(120_000);
		const { page, health } = await openHousehold(browser, PHONE, id.family, '?tab=assets');
		const stored = async () => {
			const { assets, vehicles, pets } = await readDoc(id.family);
			return { assets, vehicles, pets };
		};
		const before = await stored();

		await editButtons(page).filter({ hasText: 'แก้ไขทรัพย์สิน' }).click();
		await expect(dialog(page).getByRole('img')).toBeVisible();
		await dialog(page).getByLabel('ของมีค่าและสัมภาระ').fill('แฟ้มเอกสาร');
		await saveDialog(page, 'บันทึกทรัพย์สินแล้ว');
		await expect(panel(page)).toContainText('แฟ้มเอกสาร');
		const assets = { description: 'แฟ้มเอกสาร', image_url: BAG_PHOTO };
		expect(await stored()).toEqual({ ...before, assets });

		await page.goto(page.url().replace('tab=assets', 'tab=vehicles'));
		await editButtons(page).filter({ hasText: 'แก้ไขยานพาหนะ' }).click();
		await dialog(page).getByLabel('เลขทะเบียน').fill('ขข 0000');
		await dialog(page).getByRole('button', { name: 'เพิ่มยานพาหนะ' }).click();
		await dialog(page).getByLabel('ประเภทยานพาหนะ').last().click();
		await page.getByRole('option', { name: 'รถจักรยานยนต์' }).click();
		const type = dialog(page).getByLabel('ประเภทยานพาหนะ').last();
		await expect(type).toHaveText('รถจักรยานยนต์');
		expect(
			await type.evaluate((el) => el.scrollWidth - el.clientWidth),
			'the type is cut off on a phone'
		).toBeLessThanOrEqual(0);
		await saveDialog(page, 'บันทึกยานพาหนะแล้ว');
		await expect(panel(page)).toContainText('2 คัน');
		const vehicles = [
			{ type: 'car', license_plate: 'ขข 0000' },
			{ type: 'motorcycle', license_plate: null }
		];
		expect(await stored()).toEqual({ ...before, assets, vehicles });

		// The older row reads as one card, and a save without edits rewrites nothing.
		await page.goto(page.url().replace('tab=vehicles', 'tab=pets'));
		await expect(panel(page).getByRole('heading', { level: 3 })).toHaveText([
			'ปุยฝ้าย',
			'แมว 2 ตัว'
		]);
		await expect(panel(page)).toContainText('กรง / สายจูง: ไม่ระบุ');
		await editButtons(page).filter({ hasText: 'แก้ไขสัตว์เลี้ยง' }).click();
		await expect(petForm(page, 'ตัวที่ 2–3 (บันทึกรวมกัน)')).toBeVisible();
		await saveDialog(page, 'บันทึกสัตว์เลี้ยงแล้ว');
		expect(await stored()).toEqual({ ...before, assets, vehicles });
		expectHealthy(health);
	});

	test('pets are edited, added with a photo and removed, and stored as shown', async ({
		browser
	}) => {
		test.setTimeout(120_000);
		const { page, health } = await openHousehold(browser, DESKTOP, id.family, '?tab=pets');
		const edit = editButtons(page).filter({ hasText: 'แก้ไขสัตว์เลี้ยง' });
		await edit.click();
		const rabbit = petForm(page, 'ตัวที่ 1');
		await expect(rabbit.getByLabel('ชนิดสัตว์ *')).toHaveValue('กระต่าย');
		await rabbit.getByLabel('ชื่อสัตว์เลี้ยง').fill('ปุย');
		await rabbit.getByLabel('รายละเอียด').fill('ขนเทา');
		await rabbit.getByLabel('มีกรง สายจูง ตะกร้า').click();

		await dialog(page).getByRole('button', { name: 'สัตว์อื่นๆ', exact: true }).click();
		const added = petForm(page, 'ตัวที่ 4');
		await added.getByLabel('ชื่อสัตว์เลี้ยง').fill('จิ๊บ');
		await dialog(page).getByRole('button', { name: 'บันทึก', exact: true }).click();
		await expect(added).toContainText('กรุณาระบุชนิดสัตว์สำหรับสัตว์เลี้ยงอื่นๆ');
		await expect(added.getByLabel('ชนิดสัตว์ *')).toBeFocused();
		expect((await readDoc(id.family)).pets, 'nothing saved without a species').toEqual(PETS);

		await added.getByLabel('ชนิดสัตว์ *').fill('นก');
		await added
			.locator('input[type="file"]')
			.setInputFiles({ name: 'bird.png', mimeType: 'image/png', buffer: PNG });
		await expect(added.getByRole('img')).toBeVisible();
		await saveDialog(page, 'บันทึกสัตว์เลี้ยงแล้ว');

		await expect(panel(page).getByRole('heading', { level: 3 })).toHaveText([
			'ปุย',
			'แมว 2 ตัว',
			'จิ๊บ'
		]);
		await expect(panel(page)).toContainText('ไม่มีกรง / สายจูง');
		await expect(panel(page).getByRole('img', { name: 'รูปสัตว์เลี้ยง จิ๊บ' })).toBeVisible();
		const edited = { ...PETS[0], notes: 'กระต่าย | ชื่อ: ปุย | ขนเทา', has_cage: false };
		const bird = {
			species: 'other',
			count: 1,
			notes: 'นก | ชื่อ: จิ๊บ',
			has_cage: false,
			image_url: expect.stringMatching(/^image:/)
		};
		expect((await readDoc(id.family)).pets).toEqual([edited, PETS[1], bird]);

		await edit.click();
		await dialog(page).getByRole('button', { name: 'ลบสัตว์เลี้ยงตัวที่ 1', exact: true }).click();
		await saveDialog(page, 'บันทึกสัตว์เลี้ยงแล้ว');
		await expect(panel(page).getByRole('heading', { level: 3 })).toHaveText(['แมว 2 ตัว', 'จิ๊บ']);
		expect((await readDoc(id.family)).pets).toEqual([PETS[1], bird]);
		expectHealthy(health);
	});

	test('the first belongings, vehicle and pet are added from empty tabs', async ({ browser }) => {
		test.setTimeout(120_000);
		const { page, health } = await openHousehold(browser, PHONE, id.empty, '?tab=assets');
		const openEmpty = async (tab: string, label: string) => {
			await page.goto(page.url().replace(/tab=\w+/, `tab=${tab}`));
			await expect(panel(page)).toContainText(`ยังไม่มี${label}`);
			await expect(panel(page).getByRole('button', { name: `แก้ไข${label}` })).toHaveCount(0);
			await panel(page)
				.getByRole('button', { name: `เพิ่ม${label}` })
				.click();
		};

		await openEmpty('assets', 'ทรัพย์สิน');
		await dialog(page).getByLabel('ของมีค่าและสัมภาระ').fill('ร่ม 1 คัน');
		await saveDialog(page, 'บันทึกทรัพย์สินแล้ว');
		await expect(panel(page)).toContainText('ร่ม 1 คัน');

		await openEmpty('vehicles', 'ยานพาหนะ');
		await dialog(page).getByLabel('เลขทะเบียน').fill('คค 0000');
		await saveDialog(page, 'บันทึกยานพาหนะแล้ว');
		await expect(panel(page)).toContainText('คค 0000');

		await openEmpty('pets', 'สัตว์เลี้ยง');
		await dialog(page).getByRole('button', { name: 'สุนัข', exact: true }).click();
		await dialog(page).getByLabel('ชื่อสัตว์เลี้ยง').fill('ด่าง');
		await saveDialog(page, 'บันทึกสัตว์เลี้ยงแล้ว');
		await expect(panel(page).getByRole('heading', { level: 3 })).toHaveText(['ด่าง']);

		expect(await readDoc(id.empty)).toMatchObject({
			assets: { description: 'ร่ม 1 คัน', image_url: null },
			vehicles: [{ type: 'car', license_plate: 'คค 0000' }],
			pets: [{ species: 'dog', count: 1, notes: 'ชื่อ: ด่าง', has_cage: false, image_url: null }]
		});
		expectHealthy(health);
	});

	test('vehicles and belongings are taken away, and the photo outlives the text', async ({
		browser
	}) => {
		test.setTimeout(120_000);
		const { page, health } = await openHousehold(browser, DESKTOP, id.family, '?tab=vehicles');
		const removeVehicle = (n: number) =>
			dialog(page).getByRole('button', { name: `ลบยานพาหนะคันที่ ${n}`, exact: true });
		const clearBelongings = async () => {
			await editButtons(page).filter({ hasText: 'แก้ไขทรัพย์สิน' }).click();
			await dialog(page).getByLabel('ของมีค่าและสัมภาระ').fill('');
			await saveDialog(page, 'บันทึกทรัพย์สินแล้ว');
		};

		// One of two vehicles goes, the other stays.
		await editButtons(page).filter({ hasText: 'แก้ไขยานพาหนะ' }).click();
		await expect(dialog(page).getByLabel('เลขทะเบียน')).toHaveCount(2);
		await removeVehicle(1).click();
		await expect(dialog(page).getByLabel('เลขทะเบียน')).toHaveCount(1);
		await saveDialog(page, 'บันทึกยานพาหนะแล้ว');
		await expect(panel(page)).toContainText('รถจักรยานยนต์');
		await expect(panel(page)).not.toContainText('ขข 0000');

		await page.goto(page.url().replace('tab=vehicles', 'tab=assets'));
		await clearBelongings();
		await expect(panel(page)).toContainText('ไม่มีรายละเอียด');
		await expect(panel(page).getByRole('img', { name: 'รูปทรัพย์สินของครอบครัว' })).toBeVisible();
		expect(await readDoc(id.family)).toMatchObject({
			vehicles: [{ type: 'motorcycle', license_plate: null }],
			assets: { description: '', image_url: BAG_PHOTO }
		});

		// Without a photo nothing is left, and both tabs offer the first entry again.
		await page.goto(`/back-office/households/edit/${encodeURIComponent(id.empty)}?tab=assets`);
		await clearBelongings();
		await expect(panel(page).getByRole('button', { name: 'เพิ่มทรัพย์สิน' })).toBeVisible();
		await page.goto(page.url().replace('tab=assets', 'tab=vehicles'));
		await editButtons(page).filter({ hasText: 'แก้ไขยานพาหนะ' }).click();
		await removeVehicle(1).click();
		await expect(dialog(page)).toContainText('ไม่มียานพาหนะ');
		await saveDialog(page, 'บันทึกยานพาหนะแล้ว');
		await expect(panel(page).getByRole('button', { name: 'เพิ่มยานพาหนะ' })).toBeVisible();
		expect(await readDoc(id.empty)).toMatchObject({ assets: null, vehicles: [] });
		expectHealthy(health);
	});

	test('a click beside an edit window keeps it open with the typing', async ({ browser }) => {
		test.setTimeout(120_000);
		const { page, health } = await openHousehold(browser, DESKTOP, id.family, '?tab=assets');
		const before = await readDoc(id.family);
		const clickBeside = () => page.mouse.click(20, DESKTOP.height / 2);

		// The same click does close a window without a form, so it really lands outside.
		await page.getByRole('button', { name: 'จัดการ', exact: true }).click();
		await expect(dialog(page)).toBeVisible();
		await clickBeside();
		await expect(dialog(page)).toBeHidden();

		for (const [tab, title, field] of [
			['assets', 'แก้ไขทรัพย์สิน', 'ของมีค่าและสัมภาระ'],
			['vehicles', 'แก้ไขยานพาหนะ', 'เลขทะเบียน'],
			['pets', 'แก้ไขสัตว์เลี้ยง', 'รายละเอียด']
		]) {
			await page.goto(page.url().replace(/tab=\w+/, `tab=${tab}`));
			await page.getByRole('button', { name: title, exact: true }).click();
			const input = dialog(page).getByLabel(field!).first();
			await input.fill('พิมพ์ค้างไว้');
			await clickBeside();
			// Long enough for a closing window to be gone.
			await page.waitForTimeout(500);
			await expect(dialog(page), title).toBeVisible();
			await expect(input).toHaveValue('พิมพ์ค้างไว้');
			await dialog(page).getByRole('button', { name: 'ยกเลิก', exact: true }).click();
			await expect(dialog(page)).toBeHidden();
		}
		expect(await readDoc(id.family), 'closing without saving stores nothing').toEqual(before);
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
		for (const label of TABS) {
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

	test('cancelling a pre-registration cancels the family and its member once confirmed', async ({
		browser
	}) => {
		test.setTimeout(120_000);
		const { page, health } = await openHousehold(browser, DESKTOP, id.booked);
		const before = [await readDoc(id.booked), await readDoc(id.bookedHead)];
		const inDialog = (name: string | RegExp) =>
			dialog(page).getByRole('button', { name, exact: true });

		await page.getByRole('button', { name: 'จัดการ', exact: true }).click();
		await inDialog(/^ยกเลิกการลงทะเบียนล่วงหน้า/).click();
		await expect(dialog(page)).toHaveAccessibleName('ยกเลิกการลงทะเบียนล่วงหน้า?');
		await expect(dialog(page)).toContainText('สมาชิก 1 คน');
		await inDialog('กลับ').click();
		await expect(dialog(page)).toHaveAccessibleName('จัดการครอบครัว');
		expect(
			[await readDoc(id.booked), await readDoc(id.bookedHead)],
			'nothing is cancelled before confirming'
		).toEqual(before);

		await inDialog(/^ยกเลิกการลงทะเบียนล่วงหน้า/).click();
		await inDialog('ยกเลิกการลงทะเบียน').click();
		await expect(page.getByText('ยกเลิกการลงทะเบียนล่วงหน้าแล้ว')).toBeVisible();
		await expect(dialog(page)).toBeHidden();
		await expect(
			page.getByText('การลงทะเบียนนี้ถูกยกเลิกแล้ว จึงเปิดดูได้อย่างเดียว')
		).toBeVisible();
		await expect(editButtons(page)).toHaveCount(0);

		expect(await readDoc(id.booked)).toMatchObject({ status: 'cancelled' });
		expect(await readDoc(id.bookedHead)).toMatchObject({
			household_id: id.booked,
			current_stay: { status: 'cancelled' }
		});
		expect(await readDoc(id.mover), 'the person taken out earlier still stays').toMatchObject({
			household_id: null,
			current_stay: { status: 'active' }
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
		for (const label of TABS) {
			await page.getByRole('tab', { name: label, exact: true }).click();
			await expect(page.getByRole('tab', { name: label, exact: true })).toHaveAttribute(
				'aria-selected',
				'true'
			);
			await expect(editButtons(page)).toHaveCount(0);
		}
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
