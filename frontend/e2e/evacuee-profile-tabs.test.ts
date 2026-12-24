/**
 * E2E: the redesigned evacuee profile (#1646) — six folder tabs, edit modals, photo modal and the
 * incident / referral drawers, on an own `E2E` shelter with real CouchDB (nothing mocked).
 *
 * Arrange: the CouchDB server admin provisions an `E2E ProfileTabs …` shelter through the UI;
 * one household with a head and a member is written to its database (a checked-in household is the
 * precondition of the profile, not what this suite tests); a shelter_manager (sees every tab and
 * may write) and a registration_staff (no incident capability) are created in `_users`.
 *
 * Proves:
 *   - render contract: header, six tabs in order, each panel's cards, desktop and 390px phone menu,
 *     `?tab=` deep link / fallback / keyboard, back-office route renders the same view;
 *   - forms: photo modal (upload button only), edit modals open + cancel write nothing, personal
 *     edit error contract + valid save, incident drawer (locked complainant, empty submit refused,
 *     valid create appears in the tab), referral drawer (same contract, draft shows in the list);
 *   - consent tab: what a person consented to, who gave it, and people never asked for consent;
 *   - photo: a chosen file is cropped, stored at the CR-054 sizes and can be removed again;
 *   - roles: the incidents tab is absent for registration_staff and a `?tab=incidents` link falls back.
 *
 * Teardown: ledger (`recordCreatedShelter`) + `teardownShelter` + user delete; the Z test asserts
 * the shelter DB, registry row and users are gone.
 *
 * Tags: `@onsite` + `@critical`. Local: `docker compose up -d`, `pnpm seed:master`, then
 *   pnpm exec vite build --mode test   (PUBLIC_COUCH_PROXY=/couch)
 *   pnpm exec playwright test e2e/evacuee-profile-tabs.test.ts
 */
import {
	test,
	expect,
	type Browser,
	type BrowserContext,
	type Locator,
	type Page
} from '@playwright/test';
import {
	bootstrapAdminSession,
	couchLogin,
	couchReq,
	createCouchUser,
	deleteCouchUser,
	registrationStaffRoles,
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
import { CONSENT_NOTICE_VERSION } from '../src/lib/features/consent/domain/consent-notice.i18n';
import { purgeCreatedData, recordCreatedShelter, teardownShelter } from './helpers/public-cleanup';
import { createShelterViaUi } from './helpers/staff-ui';

/** Id of this spec's created-data ledger (see helpers/public-cleanup.ts). */
const LEDGER_SUITE = 'evacuee-profile-tabs';

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 15_000 });

const PASSWORD = 'Password1!';
const MARKER = `E2E ProfileTabs ${RUN_ID}`;
const UPPER = RUN_ID.toUpperCase();
const LAST_NAME = `Tabs${RUN_ID}`;
const HEAD_FIRST = 'E2EHead';
const MEMBER_FIRST = 'E2EMember';
const HEAD_NAME = `${HEAD_FIRST} ${LAST_NAME}`;
const MEMBER_NAME = `${MEMBER_FIRST} ${LAST_NAME}`;
const HOUSEHOLD_LABEL = `E2E ครัวเรือน ${RUN_ID}`;
const INCIDENT_TITLE = `E2E เหตุทดสอบแท็บ ${RUN_ID}`;
const ORG_NAME = `E2E หน่วยงานทดสอบ ${RUN_ID}`;
const NICKNAME = `E2Enick${RUN_ID}`;

const TAB_LABELS = [
	'ข้อมูลทั่วไป',
	'ข้อมูลสุขภาพ',
	'ข้อมูลครัวเรือน',
	'การรับอาหาร',
	'บันทึกเหตุการณ์',
	'ความยินยอม'
] as const;
const TAB_IDS = ['general', 'health', 'family', 'food', 'incidents', 'consent'] as const;

let shelterCode: string | undefined;
let liveWritesStarted = false;
let manager: TestUser | undefined;
let registrar: TestUser | undefined;
let managerSession = '';
let registrarSession = '';
let headId = '';
let memberId = '';
let householdId = '';
/**
 * Referral docs live in the shared `central_ops` database, not the shelter database, so dropping
 * the shelter does not remove them. Their ids are recorded the moment the BFF answers 201 and
 * deleted by id in afterAll / Z. A test that dies between the 201 and the recording is covered by
 * a fallback lookup on `evacuee_id`, which is this run's own unique head id.
 */
const referralIds = new Set<string>();
/** Response bodies still being read by `trackReferralCreates`; cleanup waits for them. */
const pendingReferralReads = new Set<Promise<void>>();
/** Contexts opened by `openAs`; closed after every test even when an assertion threw. */
const openContexts = new Set<BrowserContext>();

const shelterDb = () => `shelter_${shelterCode!.toLowerCase()}`;
const profileUrl = (id: string, query = '') =>
	`/onsite/people/evacuee-profile-view/${encodeURIComponent(id)}${query}`;

/** The head registered the member: consent to everything except health data. */
const memberConsent = () => ({
	mode: 'full',
	health: false,
	ref: 'CS-E2E0PDPA',
	given_at: '2026-12-01T03:00:00.000Z',
	given_by: 'household_member',
	giver_evacuee_id: headId,
	recorded_verbally_by: null,
	channel: 'staff',
	notice_version: CONSENT_NOTICE_VERSION
});

function evacueeDoc(id: string, firstName: string, n: number) {
	const now = new Date().toISOString();
	return {
		_id: id,
		type: 'evacuee',
		schema_v: 15,
		shelter_code: shelterCode,
		created_at: now,
		updated_at: now,
		created_by: 'e2e',
		first_name: firstName,
		last_name: LAST_NAME,
		gender: n === 1 ? 'male' : 'female',
		phone: null,
		person_id: { cardType: 'national_id', number: fictitiousNationalId(Date.now() + n) },
		religion: 'buddhist',
		country: 'THAILAND',
		vulnerable_groups: [],
		special_needs: [],
		household_id: householdId,
		current_stay: { status: 'active', zone: null, since: now },
		privacy: { search_excluded: false },
		registered_via: 'staff'
	};
}

function householdDoc() {
	const now = new Date().toISOString();
	return {
		_id: householdId,
		type: 'household',
		schema_v: 5,
		shelter_code: shelterCode,
		created_at: now,
		updated_at: now,
		created_by: 'e2e',
		label: HOUSEHOLD_LABEL,
		head_evacuee_id: headId,
		status: 'checked_in',
		checkout_destination: null,
		municipality_zone: null,
		community: null,
		pets: [],
		assets: null,
		vehicles: [],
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

async function readDoc(id: string): Promise<Record<string, unknown> & { _rev: string }> {
	const res = await couchReq('GET', `/${shelterDb()}/${encodeURIComponent(id)}`);
	expect(res.status, `GET ${id}`).toBe(200);
	return res.data as Record<string, unknown> & { _rev: string };
}

async function findDocs(selector: Record<string, unknown>): Promise<Record<string, unknown>[]> {
	const res = await couchReq('POST', `/${shelterDb()}/_find`, { selector, limit: 100 });
	expect(res.status).toBe(200);
	return (res.data as { docs: Record<string, unknown>[] }).docs;
}

/** Collect every write the page sends toward this run's shelter database or the referral BFF. */
function watchWrites(page: Page): string[] {
	const writes: string[] = [];
	const db = shelterDb();
	page.on('request', (req) => {
		const url = req.url();
		const method = req.method();
		const toDb = url.includes(`/${db}/`);
		const isWrite =
			(toDb && (method === 'PUT' || method === 'DELETE' || method === 'PATCH')) ||
			(toDb && method === 'POST' && url.endsWith('/_bulk_docs')) ||
			(method === 'POST' && /\/api\/back-office\/referral(\?|$)/.test(url));
		if (isWrite) writes.push(`${method} ${new URL(url).pathname}`);
	});
	return writes;
}

/** Record every referral the page creates (BFF 201) so teardown can delete it by id. */
function trackReferralCreates(page: Page): void {
	page.on('response', (res) => {
		const req = res.request();
		if (req.method() !== 'POST' || !/\/api\/back-office\/referral(\?|$)/.test(res.url())) return;
		if (res.status() !== 201) return;
		const read = (async () => {
			const doc = (await res.json()) as { _id?: string };
			if (doc._id) referralIds.add(doc._id);
		})()
			.catch(() => undefined)
			.finally(() => pendingReferralReads.delete(read));
		pendingReferralReads.add(read);
	});
}

/** Delete the referral docs this run created from `central_ops`. */
async function removeReferrals(): Promise<void> {
	await Promise.allSettled([...pendingReferralReads]);
	// Fallback: a referral whose 201 body was never recorded. `headId` is unique to this run.
	if (headId) {
		const found = await couchReq('POST', '/central_ops/_find', {
			selector: { type: 'referral', evacuee_id: headId },
			fields: ['_id'],
			limit: 100
		}).catch(() => undefined);
		if (found?.status === 200) {
			for (const doc of (found.data as { docs: { _id: string }[] }).docs) referralIds.add(doc._id);
		}
	}
	for (const id of [...referralIds]) {
		const path = `/central_ops/${encodeURIComponent(id)}`;
		const got = await couchReq('GET', path);
		if (got.status === 404) {
			referralIds.delete(id);
			continue;
		}
		const rev = (got.data as { _rev: string })._rev;
		const del = await couchReq('DELETE', `${path}?rev=${rev}`);
		if (del.status < 400 || del.status === 404) referralIds.delete(id);
	}
}

/** A fresh context signed in as `user`, pinned to the run's shelter, with hygiene watching. */
async function openAs(
	browser: Browser,
	user: TestUser,
	session: string
): Promise<{ page: Page; health: PageHealth }> {
	const page = await openAsShelterStaff(browser, user, session, shelterCode!);
	openContexts.add(page.context());
	await mockSystemBanner(page, false);
	return { page, health: watchPage(page) };
}

/**
 * Hygiene (README §5). A person who never had a card printed has no `evacuee_qr` doc, and the
 * profile asks for it to decide whether the card is outdated: that 404 (and the browser's own
 * "Failed to load resource" console line for it) is the expected "no print log" answer, so only
 * those are let through; anything else still fails. `extraAllowed` names further responses a test
 * accepts on purpose (each one also produces one console line).
 */
function expectProfileHealthy(health: PageHealth, extraAllowed: RegExp[] = []): void {
	const allowed = [/^404 .*\/evacuee_qr%3A/, ...extraAllowed];
	let budget = health.failedResponses.filter((r) => allowed.some((a) => a.test(r))).length;
	const problems = health.problems.filter(
		(p) => !(budget > 0 && p.includes('Failed to load resource') && budget--)
	);
	const failedResponses = health.failedResponses.filter((r) => !allowed.some((a) => a.test(r)));
	expectHealthy({ ...health, problems, failedResponses });
}

const tab = (page: Page, label: string) => page.getByRole('tab', { name: label, exact: true });
const panel = (page: Page) => page.getByRole('tabpanel');
const panelTitle = (page: Page, title: string) =>
	panel(page).getByRole('heading', { level: 2, name: title, exact: true });
const card = (page: Page, title: string) =>
	page.getByRole('heading', { level: 3, name: title, exact: true });
/** The bordered card section that owns the heading `title`. */
const cardBox = (page: Page, title: string) =>
	card(page, title).locator('xpath=ancestor::section[1]');
/** Geometry of a card once it is on screen (a box read before layout settles is `null`). */
async function boxOf(page: Page, title: string) {
	await expect(cardBox(page, title)).toBeVisible();
	return cardBox(page, title).boundingBox();
}

async function openProfile(page: Page, id: string, query = ''): Promise<void> {
	await page.goto(profileUrl(id, query));
	await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 30_000 });
}

async function selectTab(page: Page, label: string, id: string): Promise<void> {
	await tab(page, label).click();
	await expect(tab(page, label)).toHaveAttribute('aria-selected', 'true');
	await expect(page).toHaveURL(new RegExp(`[?&]tab=${id}(&|$)`));
}

/** The visible modal / drawer dialog. */
const dialog = (page: Page) => page.getByRole('dialog');

async function pickOption(page: Page, label: string, option: string): Promise<void> {
	await dialog(page)
		.getByLabel(new RegExp(`^${label}`))
		.click();
	await page.getByRole('option', { name: option, exact: true }).click();
}

test.afterAll(async () => {
	test.setTimeout(180_000);
	if (!CAN_WRITE || !liveWritesStarted) return;
	await removeReferrals().catch(() => undefined);
	if (shelterCode) {
		await teardownShelter(shelterCode).catch(() => undefined);
		shelterCode = undefined;
	}
	for (const user of [manager, registrar]) {
		if (user) await deleteCouchUser(user.name).catch(() => undefined);
	}
});

test.describe('Evacuee profile tabs (own E2E shelter)', { tag: ['@critical', '@onsite'] }, () => {
	test.afterEach(async () => {
		// Closes on the failure path too — the in-test close below is skipped when an assertion throws.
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

	test('arrange: an E2E shelter, a household of two, a manager and a registration staff', async ({
		page
	}) => {
		test.setTimeout(240_000);
		liveWritesStarted = true;
		const admin = await bootstrapAdminSession();
		await routeBrowserCouchThroughApp(page);
		await injectSession(page, admin.user, admin.cookie);
		shelterCode = await createShelterViaUi(page, {
			name: `${MARKER} ศูนย์ทดสอบโปรไฟล์`,
			siteKind: 'evacuation_center',
			lat: 7.006,
			lng: 100.498,
			subdistrict: 'คอหงส์',
			capacity: 40
		});
		recordCreatedShelter(shelterCode, LEDGER_SUITE);

		headId = `evacuee:E2EPT${UPPER}HEAD`;
		memberId = `evacuee:E2EPT${UPPER}MEMBER`;
		householdId = `household:E2EPT${UPPER}HH`;
		const seeded = await couchReq('POST', `/${shelterDb()}/_bulk_docs`, {
			docs: [
				householdDoc(),
				evacueeDoc(headId, HEAD_FIRST, 1),
				{ ...evacueeDoc(memberId, MEMBER_FIRST, 2), consent: memberConsent() }
			]
		});
		expect(seeded.status).toBeLessThan(300);
		for (const row of seeded.data as { ok?: boolean; error?: string; reason?: string }[]) {
			expect(row.ok, `seed row ${row.error} ${row.reason}`).toBe(true);
		}

		manager = {
			name: `ptabs_mgr_${RUN_ID}`,
			password: PASSWORD,
			roles: shelterManagerRoles(shelterCode),
			display_name: `${MARKER} manager`
		};
		registrar = {
			name: `ptabs_reg_${RUN_ID}`,
			password: PASSWORD,
			roles: registrationStaffRoles(shelterCode),
			display_name: `${MARKER} registrar`
		};
		for (const user of [manager, registrar]) {
			await createCouchUser(user);
			await seedSecurityQuestion(user.name);
		}
		managerSession = await couchLogin(manager.name, manager.password);
		registrarSession = await couchLogin(registrar.name, registrar.password);
	});

	test('R1 desktop: header and every tab shows its own panel', async ({ browser }) => {
		test.setTimeout(180_000);
		const { page, health } = await openAs(browser, manager!, managerSession);
		await page.setViewportSize({ width: 1280, height: 900 });
		await openProfile(page, headId);

		// Header: name, back link, role chip, action buttons, photo button.
		await expect(page.getByRole('heading', { level: 1 })).toContainText(HEAD_NAME);
		await expect(page.getByRole('button', { name: 'ย้อนกลับ' })).toBeVisible();
		await expect(page.getByRole('button', { name: 'QR ผู้พักพิง' })).toBeVisible();
		await expect(page.getByRole('button', { name: 'การดำเนินการ' })).toBeVisible();
		await expect(page.getByRole('button', { name: 'แก้ไขรูปโปรไฟล์' })).toBeVisible();
		await expect(page.getByText('หัวหน้าครัวเรือน', { exact: true }).first()).toBeVisible();

		// Six folder tabs in order; General is the default.
		const tabs = page.getByRole('tablist', { name: 'หมวดข้อมูลผู้พักพิง' }).getByRole('tab');
		await expect(tabs).toHaveCount(6);
		expect(await tabs.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).toEqual([
			...TAB_LABELS
		]);
		await expect(tab(page, 'ข้อมูลทั่วไป')).toHaveAttribute('aria-selected', 'true');
		await expect(panelTitle(page, 'ข้อมูลทั่วไป')).toBeVisible();

		// general
		await expect(card(page, 'ข้อมูลส่วนบุคคล')).toBeVisible();
		await expect(card(page, 'พิกัดโซนและศูนย์พักพิง')).toBeVisible();
		await expect(card(page, 'สิ่งที่นำมาด้วย')).toBeVisible();
		await expect(card(page, 'การส่งต่อ')).toBeVisible();
		await expect(card(page, 'ประวัติการเข้า-ออกศูนย์ (Movement History)')).toBeVisible();
		await expect(card(page, 'ประวัติการแก้ไข')).toBeVisible();

		// health
		await selectTab(page, 'ข้อมูลสุขภาพ', 'health');
		await expect(panelTitle(page, 'ข้อมูลสุขภาพ')).toBeVisible();
		await expect(card(page, 'ข้อมูลสุขภาพ')).toBeVisible();
		await expect(tab(page, 'ข้อมูลทั่วไป')).toHaveAttribute('aria-selected', 'false');

		// household: info and members side by side, plus emergency contact
		await selectTab(page, 'ข้อมูลครัวเรือน', 'family');
		await expect(panelTitle(page, 'ข้อมูลครัวเรือน')).toBeVisible();
		const info = card(page, 'ข้อมูลครัวเรือน');
		const members = card(page, `สมาชิกครัวเรือน ${HOUSEHOLD_LABEL}`);
		await expect(info).toBeVisible();
		await expect(members).toBeVisible();
		const [a, b] = [
			await boxOf(page, 'ข้อมูลครัวเรือน'),
			await boxOf(page, `สมาชิกครัวเรือน ${HOUSEHOLD_LABEL}`)
		];
		expect(Math.abs(a!.y - b!.y), 'two columns share a row').toBeLessThan(4);
		expect(b!.x).toBeGreaterThan(a!.x + a!.width - 4);
		await expect(card(page, 'ข้อมูลติดต่อฉุกเฉิน')).toBeVisible();
		await expect(panel(page).getByRole('link', { name: MEMBER_NAME })).toBeVisible();

		// food: history card with its empty state
		await selectTab(page, 'การรับอาหาร', 'food');
		await expect(panelTitle(page, 'การรับอาหาร')).toBeVisible();
		await expect(card(page, 'ประวัติการรับอาหาร')).toBeVisible();
		await expect(page.getByText('ยังไม่มีบันทึกการรับอาหารในศูนย์นี้')).toBeVisible();

		// incidents
		await selectTab(page, 'บันทึกเหตุการณ์', 'incidents');
		await expect(panelTitle(page, 'บันทึกเหตุการณ์')).toBeVisible();
		await expect(card(page, 'เหตุการณ์ที่เกี่ยวข้อง')).toBeVisible();
		await expect(page.getByText(`ยังไม่มีเหตุการณ์ที่เกี่ยวข้องกับ ${HEAD_NAME}`)).toBeVisible();
		await expect(panel(page).getByRole('button', { name: 'แจ้งเหตุใหม่' }).first()).toBeVisible();

		// consent
		await selectTab(page, 'ความยินยอม', 'consent');
		await expect(panelTitle(page, 'ความยินยอมและความเป็นส่วนตัว')).toBeVisible();
		await expect(card(page, 'ความยินยอมเรื่องข้อมูล (PDPA)')).toBeVisible();
		await expect(page.getByRole('switch', { name: 'แสดงในระบบค้นหาญาติ' })).toBeChecked();

		expectProfileHealthy(health);
		await page.context().close();
	});

	test('R2 phone 390px: the tabs are a menu, each section opens and goes back', async ({
		browser
	}) => {
		test.setTimeout(120_000);
		const { page, health } = await openAs(browser, manager!, managerSession);
		await page.setViewportSize({ width: 390, height: 844 });
		await openProfile(page, headId);

		const menu = page.getByRole('navigation', { name: 'เมนูข้อมูลผู้พักพิง' });
		await expect(menu).toBeVisible();
		await expect(page.getByRole('tablist')).toBeHidden();
		await expect(page.locator('[data-profile-menu-item]')).toHaveCount(6);
		await expect(page.getByRole('tabpanel')).toBeHidden();

		for (const [i, id] of TAB_IDS.entries()) {
			await page.locator(`[data-profile-menu-item="${id}"]`).click();
			await expect(menu).toBeHidden();
			await expect(panel(page)).toBeVisible();
			await expect(page).toHaveURL(new RegExp(`[?&]tab=${id}(&|$)`));
			await expect(
				panelTitle(page, id === 'consent' ? 'ความยินยอมและความเป็นส่วนตัว' : TAB_LABELS[i])
			).toBeVisible();
			await page.getByRole('button', { name: 'กลับไปเมนู' }).click();
			await expect(menu).toBeVisible();
			await expect(panel(page)).toBeHidden();
		}

		// household: the two cards stack in one column on a phone
		await page.locator('[data-profile-menu-item="family"]').click();
		const [a, b] = [
			await boxOf(page, 'ข้อมูลครัวเรือน'),
			await boxOf(page, `สมาชิกครัวเรือน ${HOUSEHOLD_LABEL}`)
		];
		expect(b!.y).toBeGreaterThanOrEqual(a!.y + a!.height - 1);
		// nothing wider than the viewport
		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		);
		expect(overflow).toBeLessThanOrEqual(1);

		expectProfileHealthy(health);
		await page.context().close();
	});

	test('tab state lives in ?tab=: deep link, unknown value, keyboard', async ({ browser }) => {
		test.setTimeout(120_000);
		const { page, health } = await openAs(browser, manager!, managerSession);
		await page.setViewportSize({ width: 1280, height: 900 });

		await openProfile(page, headId, '?tab=food');
		await expect(tab(page, 'การรับอาหาร')).toHaveAttribute('aria-selected', 'true');
		await expect(card(page, 'ประวัติการรับอาหาร')).toBeVisible();

		await openProfile(page, headId, '?tab=nonsense');
		await expect(tab(page, 'ข้อมูลทั่วไป')).toHaveAttribute('aria-selected', 'true');

		// Arrow keys move the selection and the focus (roving tabindex).
		await tab(page, 'ข้อมูลทั่วไป').focus();
		await page.keyboard.press('ArrowRight');
		await expect(tab(page, 'ข้อมูลสุขภาพ')).toHaveAttribute('aria-selected', 'true');
		await expect(tab(page, 'ข้อมูลสุขภาพ')).toBeFocused();
		await page.keyboard.press('End');
		await expect(tab(page, 'ความยินยอม')).toHaveAttribute('aria-selected', 'true');
		await page.keyboard.press('Home');
		await expect(tab(page, 'ข้อมูลทั่วไป')).toHaveAttribute('aria-selected', 'true');
		await expect(page).toHaveURL(/[?&]tab=general(&|$)/);

		expectProfileHealthy(health);
		await page.context().close();
	});

	test('the back-office route renders the same header and tabs', async ({ browser }) => {
		test.setTimeout(120_000);
		const { page, health } = await openAs(browser, manager!, managerSession);
		await page.setViewportSize({ width: 1280, height: 900 });
		await page.goto(`/back-office/evacuee-management/edit/evacuee/${encodeURIComponent(memberId)}`);
		await expect(page.getByRole('heading', { level: 1, name: MEMBER_NAME })).toBeVisible({
			timeout: 30_000
		});
		await expect(
			page
				.getByRole('link', { name: 'กลับไปรายชื่อผู้เข้าพัก' })
				.or(page.getByRole('button', { name: 'กลับไปรายชื่อผู้เข้าพัก' }))
		).toBeVisible();
		await expect(page.getByRole('tab')).toHaveCount(6);
		await selectTab(page, 'ข้อมูลครัวเรือน', 'family');
		await expect(card(page, `สมาชิกครัวเรือน ${HOUSEHOLD_LABEL}`)).toBeVisible();
		await expect(page.getByText('สมาชิกครัวเรือน', { exact: true }).first()).toBeVisible();

		expectProfileHealthy(health);
		await page.context().close();
	});

	test('photo modal offers upload only (no photo to remove) and closes without writing', async ({
		browser
	}) => {
		test.setTimeout(120_000);
		const { page, health } = await openAs(browser, manager!, managerSession);
		await page.setViewportSize({ width: 1280, height: 900 });
		await openProfile(page, headId);
		const before = (await readDoc(headId))._rev;
		const writes = watchWrites(page);

		await page.getByRole('button', { name: 'แก้ไขรูปโปรไฟล์' }).click();
		const modal = page.getByRole('dialog', { name: 'รูปโปรไฟล์' });
		await expect(modal).toBeVisible();
		await expect(modal.getByRole('button', { name: 'อัปโหลดจากเครื่อง' })).toBeEnabled();
		await expect(modal.getByRole('button', { name: 'ลบรูป' })).toHaveCount(0);
		// the only <button>s are upload and close (the hidden file input is not one)
		await expect(modal.locator('button')).toHaveCount(2);

		await modal.getByRole('button', { name: 'ปิด' }).click();
		await expect(modal).toBeHidden();
		expect(writes).toEqual([]);
		expect((await readDoc(headId))._rev).toBe(before);

		expectProfileHealthy(health);
		await page.context().close();
	});

	test('photo: a chosen file is cropped, saved at the standard sizes, and can be removed', async ({
		browser
	}) => {
		test.setTimeout(120_000);
		const { page, health } = await openAs(browser, manager!, managerSession);
		await page.setViewportSize({ width: 1280, height: 900 });
		await openProfile(page, headId);
		const base64 = await page.evaluate(() => {
			const canvas = document.createElement('canvas');
			canvas.width = 1600;
			canvas.height = 1200;
			const ctx = canvas.getContext('2d')!;
			ctx.fillStyle = '#0369a1';
			ctx.fillRect(0, 0, 1600, 1200);
			return canvas.toDataURL('image/png').split(',')[1]!;
		});
		const writes = watchWrites(page);

		await page.getByRole('button', { name: 'แก้ไขรูปโปรไฟล์' }).click();
		const modal = page.getByRole('dialog', { name: 'รูปโปรไฟล์' });
		const choose = () =>
			modal.locator('input[type="file"]').setInputFiles({
				name: 'e2e-photo.png',
				mimeType: 'image/png',
				buffer: Buffer.from(base64, 'base64')
			});

		// Back discards the choice.
		await choose();
		await expect(modal.getByRole('button', { name: 'ใช้รูปนี้' })).toBeEnabled();
		await modal.getByRole('button', { name: 'ย้อนกลับ' }).click();
		await expect(modal.getByRole('button', { name: 'อัปโหลดจากเครื่อง' })).toBeVisible();
		expect(writes).toEqual([]);

		// Zoom in, then save: the modal stays open on the new photo.
		await choose();
		await expect(modal.getByRole('button', { name: 'ใช้รูปนี้' })).toBeEnabled();
		await modal.getByRole('slider', { name: 'ซูมรูป' }).press('ArrowRight');
		await modal.getByRole('button', { name: 'ใช้รูปนี้' }).click();
		await expect(page.getByText('บันทึกรูปโปรไฟล์เรียบร้อย')).toBeVisible();
		await expect(modal.getByRole('button', { name: 'ลบรูป' })).toBeVisible();

		const photoId = (await readDoc(headId)).photo as string;
		const image = await readDoc(photoId);
		// 1200px short edge zoomed to 1.01 is a 1188px square, stored at the 1024px maximum.
		expect([image.width, image.height]).toEqual([1024, 1024]);
		const thumb = await page.evaluate(
			async (url) => {
				const bitmap = await createImageBitmap(await (await fetch(url)).blob());
				return [bitmap.width, bitmap.height];
			},
			`/couch/${shelterDb()}/${encodeURIComponent(photoId)}/thumb`
		);
		expect(thumb).toEqual([200, 200]);

		await modal.getByRole('button', { name: 'ลบรูป' }).click();
		await modal.getByRole('button', { name: 'ยืนยันลบรูป' }).click();
		await expect(modal.getByRole('button', { name: 'ลบรูป' })).toHaveCount(0);
		await expect(modal.getByRole('button', { name: 'อัปโหลดจากเครื่อง' })).toBeEnabled();
		expect((await readDoc(headId)).photo ?? null).toBeNull();
		await modal.getByRole('button', { name: 'ปิด' }).click();
		await expect(modal).toBeHidden();

		expectProfileHealthy(health);
		await page.context().close();
	});

	test('consent tab: shows each answer, who gave it, and people who were never asked', async ({
		browser
	}) => {
		test.setTimeout(120_000);
		const { page, health } = await openAs(browser, manager!, managerSession);
		await page.setViewportSize({ width: 1280, height: 900 });
		const row = (key: string) => panel(page).locator(`[data-choice="${key}"]`);
		const answer = (key: string, text: string) => row(key).getByText(text, { exact: true });

		// The head consented for the member, to everything except health data.
		await openProfile(page, memberId, '?tab=consent');
		await expect(answer('main', 'ยินยอม')).toBeVisible();
		await expect(answer('health', 'ไม่ยินยอม')).toBeVisible();
		await expect(answer('search', 'แสดงอยู่')).toBeVisible();
		await expect(panel(page).getByText('(สมาชิกครัวเรือน)')).toBeVisible();
		await expect(panel(page).getByRole('link', { name: HEAD_NAME })).toHaveAttribute(
			'href',
			new RegExp(`/onsite/people/evacuee-profile-view/${headId}`)
		);
		await expect(panel(page).getByText('เจ้าหน้าที่ลงทะเบียนให้')).toBeVisible();
		// A record, not a form: the search switch is the only control that changes anything.
		await expect(panel(page).getByRole('checkbox')).toHaveCount(0);
		await expect(panel(page).getByRole('switch')).toHaveCount(1);

		const full = row('main').getByText(/^ข้าพเจ้ายินยอมให้ระบบเก็บรวบรวม/);
		await expect(full).toBeHidden();
		await row('main').getByRole('button', { name: 'ดูข้อความเต็ม' }).click();
		await expect(full).toBeVisible();

		// No consent record: say so instead of implying a refusal.
		await openProfile(page, headId, '?tab=consent');
		await expect(panel(page).getByText('ยังไม่มีบันทึกความยินยอมของคนนี้')).toBeVisible();
		for (const key of ['main', 'health']) {
			await expect(answer(key, 'ยังไม่มีบันทึก')).toBeVisible();
		}
		// The search row follows its switch, which is on.
		await expect(answer('search', 'แสดงอยู่')).toBeVisible();
		await expect(panel(page).getByText('ผู้ให้ความยินยอม')).toHaveCount(0);
		await expect(panel(page).getByText('ให้ความยินยอมแทน', { exact: true })).toBeVisible();
		await expect(panel(page).getByRole('link', { name: MEMBER_NAME })).toBeVisible();

		expectProfileHealthy(health);
		await page.context().close();
	});

	test('every edit modal opens with its title and Cancel writes nothing', async ({ browser }) => {
		test.setTimeout(240_000);
		const { page, health } = await openAs(browser, manager!, managerSession);
		await page.setViewportSize({ width: 1280, height: 900 });
		await openProfile(page, headId);
		const revs = async () => [(await readDoc(headId))._rev, (await readDoc(householdId))._rev];
		const before = await revs();
		const writes = watchWrites(page);

		const cases: { tab?: [string, string]; open: (p: Page) => Locator; title: string }[] = [
			{
				open: (p) => p.getByRole('button', { name: 'แก้ไขข้อมูลส่วนบุคคล' }),
				title: 'แก้ไขข้อมูลส่วนบุคคล'
			},
			{
				open: (p) => p.getByRole('button', { name: 'แก้ไขโซนพักอาศัย' }),
				title: 'ย้ายโซน'
			},
			{
				open: (p) => p.getByRole('button', { name: 'แก้ไขทรัพย์สิน ยานพาหนะ และสัตว์เลี้ยง' }),
				title: 'แก้ไขสิ่งที่นำมาด้วย'
			},
			{
				tab: ['ข้อมูลสุขภาพ', 'health'],
				open: (p) => cardBox(p, 'ข้อมูลสุขภาพ').getByRole('button', { name: 'แก้ไขข้อมูลสุขภาพ' }),
				title: 'แก้ไขข้อมูลสุขภาพ'
			},
			{
				tab: ['ข้อมูลครัวเรือน', 'family'],
				open: (p) => p.getByRole('button', { name: 'แก้ไขสังกัดครอบครัว' }),
				title: 'จัดการครัวเรือน'
			},
			{
				tab: ['ข้อมูลครัวเรือน', 'family'],
				open: (p) => p.getByRole('button', { name: 'แก้ไขที่อยู่', exact: true }),
				title: 'แก้ไขที่อยู่ครอบครัว'
			},
			{
				tab: ['ข้อมูลครัวเรือน', 'family'],
				open: (p) => p.getByRole('button', { name: 'แก้ไขข้อมูลติดต่อฉุกเฉิน' }),
				title: 'แก้ไขผู้ติดต่อฉุกเฉิน'
			}
		];
		for (const c of cases) {
			if (c.tab) await selectTab(page, c.tab[0], c.tab[1]);
			else await selectTab(page, 'ข้อมูลทั่วไป', 'general');
			await c.open(page).click();
			const modal = dialog(page);
			await expect(modal, c.title).toBeVisible();
			await expect(modal.getByRole('heading', { name: c.title, exact: true })).toBeVisible();
			await expect(modal.locator('[aria-invalid="true"]')).toHaveCount(0);
			await modal.getByRole('button', { name: 'ยกเลิก' }).click();
			await expect(modal, `${c.title} closed`).toBeHidden();
		}

		// Actions sheet opens and closes too.
		await page.getByRole('button', { name: 'การดำเนินการ' }).click();
		await expect(dialog(page)).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(dialog(page)).toBeHidden();

		expect(writes).toEqual([]);
		expect(await revs()).toEqual(before);
		expectProfileHealthy(health);
		await page.context().close();
	});

	test('personal edit: empty name is refused with a Thai message, a valid nickname saves', async ({
		browser
	}) => {
		test.setTimeout(180_000);
		const { page, health } = await openAs(browser, manager!, managerSession);
		await page.setViewportSize({ width: 1280, height: 900 });
		await openProfile(page, headId);
		const before = (await readDoc(headId))._rev;
		const writes = watchWrites(page);

		await page.getByRole('button', { name: 'แก้ไขข้อมูลส่วนบุคคล' }).click();
		const modal = dialog(page);
		const first = modal.locator('#first-name');
		await expect(first).toHaveValue(HEAD_FIRST);
		await expect(first).toHaveAttribute('aria-invalid', 'false');
		await expect(modal.getByText('กรุณากรอกชื่อ', { exact: true })).toHaveCount(0);

		await first.fill('');
		await modal.getByRole('button', { name: 'บันทึก', exact: true }).click();
		await expect(modal.getByText('กรุณากรอกชื่อ', { exact: true })).toBeVisible();
		await expect(first).toHaveAttribute('aria-invalid', 'true');
		await expect(first).toHaveAttribute('aria-describedby', 'first-name-error');
		await expect(modal).toBeVisible();
		expect(writes).toEqual([]);
		expect((await readDoc(headId))._rev).toBe(before);

		await first.fill(HEAD_FIRST);
		await modal.locator('#nickname').fill(NICKNAME);
		await modal.getByRole('button', { name: 'บันทึก', exact: true }).click();
		await expect(page.getByText('บันทึกข้อมูลส่วนบุคคลเรียบร้อย')).toBeVisible();
		await expect(modal).toBeHidden();
		await expect(page.getByRole('heading', { level: 1 })).toContainText(`(${NICKNAME})`);
		const saved = await readDoc(headId);
		expect(saved.nickname).toBe(NICKNAME);
		expect(saved.first_name).toBe(HEAD_FIRST);

		expectProfileHealthy(health);
		await page.context().close();
	});

	test('incident drawer: complainant locked, empty submit refused, valid create appears in the tab', async ({
		browser
	}) => {
		test.setTimeout(240_000);
		const { page, health } = await openAs(browser, manager!, managerSession);
		await page.setViewportSize({ width: 1280, height: 900 });
		await openProfile(page, headId, '?tab=incidents');
		await expect(card(page, 'เหตุการณ์ที่เกี่ยวข้อง')).toBeVisible();
		const incidentDocs = () => findDocs({ type: 'shelter_incident' });
		expect(await incidentDocs()).toHaveLength(0);
		const writes = watchWrites(page);

		// Cancel closes without writing.
		await panel(page).getByRole('button', { name: 'แจ้งเหตุใหม่' }).first().click();
		let drawer = dialog(page);
		await expect(drawer.getByRole('heading', { name: 'แจ้งเหตุใหม่' })).toBeVisible();
		await drawer.getByLabel('หัวข้อเหตุการณ์').fill('E2E ร่างที่ยกเลิก');
		await drawer.getByRole('button', { name: 'ยกเลิก' }).filter({ visible: true }).click();
		await expect(drawer).toBeHidden();
		expect(writes).toEqual([]);
		expect(await incidentDocs()).toHaveLength(0);

		// Open again: no error text, complainant fixed to this evacuee.
		await panel(page).getByRole('button', { name: 'แจ้งเหตุใหม่' }).first().click();
		drawer = dialog(page);
		await expect(drawer).toBeVisible();
		await expect(drawer.locator('[aria-invalid="true"]')).toHaveCount(0);
		await expect(drawer.getByText('กรุณาระบุหัวข้อเหตุการณ์')).toHaveCount(0);
		await expect(drawer.getByLabel('หัวข้อเหตุการณ์')).toHaveValue('');
		const type = drawer.getByLabel(/^ประเภท/);
		const who = drawer.getByLabel(/^ผู้เข้าพัก/);
		await expect(type).toHaveAttribute('readonly', '');
		await expect(type).toHaveValue('ผู้เข้าพัก');
		await expect(who).toHaveAttribute('readonly', '');
		await expect(who).toHaveValue(HEAD_NAME);
		await expect(
			drawer
				.locator('#evacuee-incident-form')
				.getByText('ผู้แจ้งเป็นผู้พักพิงคนนี้', { exact: true })
		).toBeVisible();
		await expect(drawer.getByRole('button', { name: 'ล้างผู้เข้าพักที่เลือก' })).toHaveCount(0);
		await expect(drawer.getByPlaceholder('ค้นหาผู้เข้าพัก')).toHaveCount(0);

		// Empty submit: Thai field messages + aria-invalid, nothing sent.
		await drawer.getByRole('button', { name: 'บันทึกเหตุการณ์' }).click();
		await expect(page.getByText('กรุณาตรวจสอบข้อมูลในฟอร์ม').first()).toBeVisible();
		for (const [label, message] of [
			['หัวข้อเหตุการณ์', 'กรุณาระบุหัวข้อเหตุการณ์'],
			['จุดเกิดเหตุ', 'กรุณาระบุจุดเกิดเหตุ'],
			['รายละเอียดตามข้อเท็จจริง', 'กรุณาระบุรายละเอียดเหตุการณ์']
		] as const) {
			await expect(drawer.getByText(message, { exact: true })).toBeVisible();
			const field = drawer.getByLabel(label);
			await expect(field).toHaveAttribute('aria-invalid', 'true');
			await expect(field).toHaveAttribute('aria-describedby', /./);
		}
		await expect(drawer).toBeVisible();
		expect(writes).toEqual([]);
		expect(await incidentDocs()).toHaveLength(0);

		// Valid create.
		await drawer.getByLabel('หัวข้อเหตุการณ์').fill(INCIDENT_TITLE);
		await pickOption(page, 'หมวดหมู่', 'ข้อพิพาททั่วไป');
		await pickOption(page, 'ระดับความรุนแรง', 'สูง');
		await drawer.getByLabel('จุดเกิดเหตุ').fill('หน้าโรงอาหาร E2E');
		await drawer.getByLabel('รายละเอียดตามข้อเท็จจริง').fill('ทดสอบแจ้งเหตุจากโปรไฟล์');
		await drawer.getByRole('button', { name: 'บันทึกเหตุการณ์' }).click();
		await expect(page.getByText(/บันทึกเหตุการณ์ INC-\d{8}-\d{3} แล้ว/)).toBeVisible();
		await expect(drawer).toBeHidden();

		const rows = panel(page).getByRole('row').filter({ hasText: 'ข้อพิพาททั่วไป' });
		await expect(rows).toHaveCount(1);
		await expect(rows.first()).toContainText('ผู้แจ้ง / ผู้เสียหาย');
		await expect(rows.first()).toContainText('สูง');
		await expect(panel(page).getByText(/เหตุที่คนนี้เป็นผู้แจ้ง.*1 รายการ/)).toBeVisible();
		const docs = await incidentDocs();
		expect(docs).toHaveLength(1);
		expect(docs[0]).toMatchObject({
			title: INCIDENT_TITLE,
			category: 'dispute',
			severity: 'high',
			shelter_code: shelterCode,
			complainant: { type: 'evacuee', evacuee_id: headId }
		});

		expectProfileHealthy(health);
		await page.context().close();
	});

	test('referral drawer: cancel writes nothing, empty submit refused, a draft appears in the list', async ({
		browser
	}) => {
		test.setTimeout(240_000);
		const { page, health } = await openAs(browser, manager!, managerSession);
		await page.setViewportSize({ width: 1280, height: 900 });
		await openProfile(page, headId);
		await expect(card(page, 'การส่งต่อ')).toBeVisible();
		await expect(page.getByText(`ยังไม่มีการส่งต่อของ ${HEAD_NAME}`)).toBeVisible();
		trackReferralCreates(page);
		// Read-only look at central_ops for this run's own (unique) evacuee id.
		const referralDocs = async () => {
			const res = await couchReq('POST', '/central_ops/_find', {
				selector: { type: 'referral', evacuee_id: headId },
				limit: 20
			});
			expect(res.status).toBe(200);
			return (res.data as { docs: Record<string, unknown>[] }).docs;
		};
		expect(await referralDocs()).toHaveLength(0);
		const writes = watchWrites(page);
		const openDrawer = () =>
			panel(page).getByRole('button', { name: 'สร้างการส่งต่อ' }).first().click();

		// Cancel closes without writing.
		await openDrawer();
		let drawer = dialog(page);
		await expect(drawer.getByRole('heading', { name: 'สร้างการส่งต่อ' })).toBeVisible();
		// The desktop footer has no Cancel (only draft / send); the header close button dismisses.
		await drawer.getByRole('button', { name: 'ปิด', exact: true }).click();
		await expect(drawer).toBeHidden();
		expect(writes).toEqual([]);

		// Open: the evacuee is fixed, no error text, no resource type (CR-274 D-1), medical chosen.
		await openDrawer();
		drawer = dialog(page);
		await expect(drawer.getByText('ส่งต่อผู้พักพิง').locator('xpath=..')).toContainText(HEAD_NAME);
		await expect(drawer.locator('[aria-invalid="true"]')).toHaveCount(0);
		await expect(drawer.locator('[data-referral-type="resource"]')).toHaveCount(0);
		await drawer.locator('[data-referral-type="medical-emergency"]').click();
		await expect(drawer.locator('[data-referral-type="medical-emergency"]')).toHaveAttribute(
			'aria-checked',
			'true'
		);
		// Sending through M5 goes to the referrals create page, not the old /onedata/m5 redirect.
		await expect(
			drawer.getByRole('link', { name: 'ส่งผ่านระบบส่งต่อผู้ป่วย (OneData M5)' })
		).toHaveAttribute('href', /\/back-office\/referrals\/new\?task=hospital&dispatch_mode=m5$/);
		await expect(drawer.getByText('กรุณากรอกเหตุผลการส่งต่อ')).toHaveCount(0);

		// Empty submit: Thai messages + aria-invalid, nothing sent.
		await drawer.getByRole('button', { name: 'บันทึกร่าง' }).filter({ visible: true }).click();
		await expect(drawer.getByText('กรุณากรอกเหตุผลการส่งต่อ', { exact: true })).toBeVisible();
		await expect(drawer.getByLabel('เหตุผลการส่งต่อ / ความจำเป็น')).toHaveAttribute(
			'aria-invalid',
			'true'
		);
		await expect(drawer.getByLabel('ชื่อสถานพยาบาลปลายทาง')).toHaveAttribute(
			'aria-invalid',
			'true'
		);
		await expect(drawer).toBeVisible();
		expect(writes).toEqual([]);
		expect(await referralDocs()).toHaveLength(0);

		// Valid draft.
		await drawer.getByLabel('ชื่อสถานพยาบาลปลายทาง').fill(ORG_NAME);
		await drawer.getByLabel('เหตุผลการส่งต่อ / ความจำเป็น').fill('E2E ทดสอบสร้างการส่งต่อ');
		await drawer.getByRole('button', { name: 'บันทึกร่าง' }).filter({ visible: true }).click();
		await expect(page.getByText('บันทึกร่างสำเร็จ')).toBeVisible();
		await expect(drawer).toBeHidden();

		const timeline = page.getByRole('list', { name: 'ไทม์ไลน์การส่งต่อ เรียงจากล่าสุด' });
		await expect(timeline.getByRole('link', { name: 'ส่งต่อทางการแพทย์' })).toBeVisible();
		await expect(timeline).toContainText(`ไป ${ORG_NAME}`);
		await expect(timeline).toContainText('ฉบับร่าง');
		const docs = await referralDocs();
		expect(docs).toHaveLength(1);
		await Promise.allSettled([...pendingReferralReads]);
		expect([...referralIds]).toEqual([docs[0]._id]);
		expect(docs[0]).toMatchObject({
			referral_type: 'medical-emergency',
			evacuee_id: headId,
			status: 'draft',
			to_org: { name: ORG_NAME }
		});

		expectProfileHealthy(health);
		await page.context().close();
	});

	test('registration staff has no incidents tab and a ?tab=incidents link falls back', async ({
		browser
	}) => {
		test.setTimeout(120_000);
		const { page, health } = await openAs(browser, registrar!, registrarSession);
		await page.setViewportSize({ width: 1280, height: 900 });
		await openProfile(page, headId, '?tab=incidents');

		await expect(page.getByRole('tab')).toHaveCount(5);
		await expect(page.getByRole('tab', { name: 'บันทึกเหตุการณ์' })).toHaveCount(0);
		await expect(tab(page, 'ข้อมูลทั่วไป')).toHaveAttribute('aria-selected', 'true');
		await expect(page.getByText('เหตุการณ์ที่เกี่ยวข้อง')).toHaveCount(0);

		// phone menu lists five sections too
		await page.setViewportSize({ width: 390, height: 844 });
		await openProfile(page, headId);
		await expect(page.locator('[data-profile-menu-item]')).toHaveCount(5);
		await expect(page.locator('[data-profile-menu-item="incidents"]')).toHaveCount(0);

		expectProfileHealthy(health);
		await page.context().close();
	});

	test('registration staff sees no referrals card and no refused referral request', async ({
		browser
	}) => {
		test.setTimeout(120_000);
		const { page, health } = await openAs(browser, registrar!, registrarSession);
		await page.setViewportSize({ width: 1280, height: 900 });
		await openProfile(page, headId);
		await expect(card(page, 'การส่งต่อ')).toHaveCount(0);
		expectProfileHealthy(health);
		await page.context().close();
	});

	test('Z teardown leaves no E2E shelter or staff of this run', async () => {
		test.setTimeout(240_000);
		await removeReferrals();
		expect(referralIds.size, 'every referral this run created was deleted').toBe(0);
		const code = shelterCode;
		const created = await purgeCreatedData(LEDGER_SUITE, MARKER);
		if (code && !created.shelters.includes(code)) {
			await teardownShelter(code);
			created.shelters.push(code);
		}
		shelterCode = undefined;

		expect(created.shelters.length).toBeGreaterThan(0);
		for (const c of created.shelters) {
			expect((await couchReq('GET', `/shelter_${c.toLowerCase()}`)).status).toBe(404);
			const byCode = await couchReq(
				'GET',
				`/registry/_design/app/_view/by_code?key=${encodeURIComponent(JSON.stringify(c))}`
			);
			expect((byCode.data as { rows: unknown[] }).rows).toEqual([]);
		}
		for (const user of [manager, registrar]) {
			if (!user) continue;
			await deleteCouchUser(user.name);
			const gone = await couchReq(
				'GET',
				`/_users/org.couchdb.user:${encodeURIComponent(user.name)}`
			);
			expect(gone.status).toBe(404);
		}
		manager = undefined;
		registrar = undefined;
	});
});
