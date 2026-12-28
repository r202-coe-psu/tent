/**
 * Public family search (/search) — true end-to-end, no seeding and no mocks
 * (except the thin server-error route in the smoke group).
 *
 * Writable target (local, or staging with `ALLOW_REMOTE_WRITES=true`): the critical group
 * does what staff do — create a per-run `E2E …` shelter in system management and register
 * households at Station 1 — and tears the shelter down through the CouchDB admin API (the UI
 * cannot delete shelters or evacuees); the Z test proves nothing is left in CouchDB or in
 * the public search. Read-only remote target (production): setup and teardown are skipped
 * and the tests search the provisioned E2E fixture (see helpers/e2e-env.ts).
 *
 * The public tests always go through the real path
 * (CouchDB → sync worker → Mongo → FastAPI → BFF).
 *
 * ── Tags ──────────────────────────────────────────────────────────────────────────
 *  @public    feature tag
 *  @smoke     read-only form / validation / server-error (safe on staging/prod)
 *  @critical  writes (shelter + households) + live search asserts; read-only when !CAN_WRITE
 *  @release   thin release-gate journey (search form + min-length error)
 *  @prod      compact production smoke subset of @release
 *
 * Local requirements: `docker compose up -d` (CouchDB, MongoDB, sync worker, FastAPI
 * :9000) plus platform init (`pnpm seed:master`, `pnpm db:sync`).
 * Locators are generated with Playwright codegen (`pnpm exec playwright codegen`).
 */
import { test, expect, type Page } from '@playwright/test';
import { bootstrapAdminSession, couchReq } from './helpers/couch';
import {
	assertFixtureProvisioned,
	CAN_WRITE,
	FIXTURE_LAST_NAME as LAST_NAME,
	FIXTURE_LAST_NAME_MASKED as LAST_NAME_MASKED,
	READ_ONLY_REASON,
	searchFixture
} from './helpers/e2e-env';
import { injectSession, routeBrowserCouchThroughApp } from './helpers/login';
import { mockSystemBanner } from './helpers/pre-register';
import {
	publicSearchCount,
	publicShelter,
	teardownShelter,
	waitForProjection
} from './helpers/public-cleanup';
import {
	admitArrivingEvacueesViaCouch,
	createShelterViaUi,
	registerHouseholdViaUi,
	selectActiveShelter
} from './helpers/staff-ui';

const FIXTURE = searchFixture();
const { prefix: PREFIX, phone: PHONE, head: HEAD, solo: SOLO, total: TOTAL } = FIXTURE;
const { member1: MEMBER_1, member2: MEMBER_2, shelterName: SHELTER_NAME } = FIXTURE;
const { nationalId: NATIONAL_ID, passport: PASSPORT } = FIXTURE;
/** The same ID written the way it is printed on the card: 0-1234-56789-01-2. */
const NATIONAL_ID_DASHED = [
	NATIONAL_ID.slice(0, 1),
	NATIONAL_ID.slice(1, 5),
	NATIONAL_ID.slice(5, 10),
	NATIONAL_ID.slice(10, 12),
	NATIONAL_ID.slice(12)
].join('-');

const SEARCH_BOX = 'พิมพ์ชื่อ สกุล เบอร์โทรศัพท์ หรือ รหัสบัตรประชาชน';

/**
 * CR-231: a search needs the consent dialog first. Live-result tests seed the confirmed value the
 * dialog would store (key/shape of `search-consent-session.ts`) so they exercise search, not the gate.
 */
async function seedSearchConsent(page: Page) {
	await page.addInitScript(() => {
		sessionStorage.setItem(
			'public-search-consent:v1',
			JSON.stringify({
				searcher: { first_name: 'E2E', last_name: 'Tester', phone: '0812345678' },
				purpose: 'find_family',
				consent_accepted: true
			})
		);
	});
}

let shelterCode: string | undefined;

test.afterAll(async () => {
	test.setTimeout(120_000);
	if (shelterCode) await teardownShelter(shelterCode);
});

test.describe(
	'Public family search: render and error contract',
	{ tag: ['@public', '@smoke', '@release', '@prod'] },
	() => {
		test('R1 the search form is fully rendered', async ({ page }) => {
			await page.goto('/search');
			await expect(page).toHaveTitle(/ระบบค้นหาผู้พักพิง/);
			await expect(page.getByRole('heading', { name: 'กรอกข้อมูลเพื่อค้นหา' })).toBeVisible();
			await expect(page.getByRole('textbox', { name: SEARCH_BOX })).toBeVisible();
			await expect(page.getByRole('button', { name: 'ค้นหา' })).toBeVisible();
			await expect(page.getByRole('heading', { name: 'เริ่มการค้นหา' })).toBeVisible();
		});

		test('E01 rejects a word shorter than 2 characters', async ({ page }) => {
			await page.goto('/search');
			await page.getByRole('textbox', { name: SEARCH_BOX }).fill('ท');
			await page.getByRole('button', { name: 'ค้นหา' }).click();
			await expect(
				page.getByText('กรุณากรอกชื่อหรือนามสกุลอย่างน้อย 2 ตัวอักษรต่อคำ')
			).toBeVisible();
			await expect(page.getByRole('heading', { name: 'เริ่มการค้นหา' })).toBeVisible();
		});

		test('E03 judges every word, so a one-character word is rejected too', async ({ page }) => {
			await page.goto('/search');
			await page.getByRole('textbox', { name: SEARCH_BOX }).fill('สมหมาย ก');
			await page.getByRole('button', { name: 'ค้นหา' }).click();
			await expect(
				page.getByText('กรุณากรอกชื่อหรือนามสกุลอย่างน้อย 2 ตัวอักษรต่อคำ')
			).toBeVisible();
		});

		test('E02 hints at a full phone number for a partial phone without calling the API', async ({
			page
		}) => {
			let apiCalls = 0;
			await page.route('**/api/public/v1/occupants', (route) => {
				apiCalls += 1;
				return route.abort();
			});
			await page.goto('/search');
			await page.getByRole('textbox', { name: SEARCH_BOX }).fill('08236');
			await page.getByRole('button', { name: 'ค้นหา' }).click();
			await expect(page.getByText('กรุณากรอกเบอร์โทรศัพท์ให้ครบ 10 หลัก')).toBeVisible();
			await expect(page.getByText('เกิดข้อผิดพลาดในการค้นหา')).toHaveCount(0);
			expect(apiCalls).toBe(0);
		});
	}
);

test.describe('Public family search: server errors', { tag: ['@public', '@smoke'] }, () => {
	test('S1 a failing occupants search shows a readable error and keeps the query', async ({
		page
	}) => {
		await page.route('**/api/public/v1/occupants', (route) =>
			route.fulfill({
				status: 500,
				contentType: 'application/json',
				body: JSON.stringify({ error: 'UPSTREAM_DOWN' })
			})
		);
		await page.goto('/search');
		await page.getByRole('textbox', { name: SEARCH_BOX }).fill('นายทดสอบระบบ');
		await page.getByRole('button', { name: 'ค้นหา' }).click();
		// CR-231: the first search asks for consent + purpose; cancelling keeps the query.
		const dialog = page.getByRole('dialog', { name: 'ยืนยันตัวตนก่อนค้นหา' });
		await expect(dialog).toBeVisible();
		await dialog.getByRole('button', { name: 'ยกเลิก' }).click();
		await expect(dialog).toBeHidden();
		await expect(page.getByRole('textbox', { name: SEARCH_BOX })).toHaveValue('นายทดสอบระบบ');

		await page.getByRole('button', { name: 'ค้นหา' }).click();
		// By role, not label text: the label now also holds an aria-hidden "*" required mark.
		await dialog.getByRole('textbox', { name: 'ชื่อ', exact: true }).fill('E2E');
		await dialog.getByLabel('เบอร์โทรศัพท์มือถือ').fill('0812345678');
		await dialog.getByLabel('ตามหาญาติ/ครอบครัว').check();
		await dialog.getByLabel(/ข้าพเจ้ายินยอม/).check();
		await dialog.getByRole('button', { name: 'ยืนยันและค้นหา' }).click();
		await expect(page.getByText('เกิดข้อผิดพลาดในการค้นหา')).toBeVisible();
		await expect(page.getByRole('textbox', { name: SEARCH_BOX })).toHaveValue('นายทดสอบระบบ');
		await expect(page.getByRole('heading', { name: 'ไม่พบรายชื่อ' })).toHaveCount(0);
	});
});

test.describe('Public family search: live results', { tag: ['@public', '@critical'] }, () => {
	test.describe.configure({ mode: 'serial' });

	test.beforeAll(() => assertFixtureProvisioned(FIXTURE));

	// The PII checks below assert the full fixture surname never appears anywhere on the page, so
	// the target's live system banner must not be able to say the same words (it reads
	// "ทดสอบระบบ" on a dev stack that left its banner on).
	test.beforeEach(async ({ page }) => {
		await seedSearchConsent(page);
		await mockSystemBanner(page, false);
	});

	test('staff creates a shelter and registers households', async ({ page }) => {
		test.skip(!CAN_WRITE, READ_ONLY_REASON);
		test.setTimeout(180_000);
		const admin = await bootstrapAdminSession();
		await routeBrowserCouchThroughApp(page);
		await injectSession(page, admin.user, admin.cookie);

		shelterCode = await createShelterViaUi(page, {
			name: SHELTER_NAME,
			siteKind: 'evacuation_center',
			lat: 7.0,
			lng: 100.47,
			subdistrict: 'คอหงส์',
			capacity: 50
		});
		await selectActiveShelter(page, shelterCode);
		for (const household of FIXTURE.households) await registerHouseholdViaUi(page, household);
		// Station 1 leaves them `arriving`, which public search hides (#1536).
		await admitArrivingEvacueesViaCouch(shelterCode, TOTAL);
	});

	test('finds everyone by name prefix and paginates 5 per page', async ({ page }) => {
		test.setTimeout(75_000); // outlasts the 60 s projection wait below
		// The shelter was just created — the worker's registry listener only polls for
		// brand-new shelter databases every 30s (listeners/registry.py), so this first
		// wait needs headroom past that (more on a shared remote worker); retry until it does.
		await expect(async () => {
			await page.goto(`/search?q=${encodeURIComponent(PREFIX)}`);
			await expect(page.getByText(`พบข้อมูลทั้งหมด ${TOTAL} รายการ`)).toBeVisible({
				timeout: 3_000
			});
		}).toPass({ intervals: [2_000], timeout: 60_000 });

		const currentPage = page.locator('[data-slot="pagination-link"][aria-current="page"]');
		await expect(page.getByRole('heading', { name: PREFIX })).toHaveCount(5);
		await expect(currentPage).toHaveText('1');
		await expect(page.getByRole('button', { name: 'ไปหน้าก่อนหน้า' })).toBeDisabled();

		await page.getByRole('button', { name: 'ไปหน้าถัดไป' }).click();
		await expect(currentPage).toHaveText('2');
		await expect(page.getByRole('heading', { name: PREFIX })).toHaveCount(1);
		await expect(page.getByRole('button', { name: 'ไปหน้าถัดไป' })).toBeDisabled();

		await page.getByRole('button', { name: 'ไปหน้าก่อนหน้า' }).click();
		await expect(currentPage).toHaveText('1');
	});

	test('rejects a short query then recovers with a valid search', async ({ page }) => {
		await page.goto('/search');
		await page.getByRole('textbox', { name: SEARCH_BOX }).fill('ท');
		await page.getByRole('button', { name: 'ค้นหา' }).click();
		await expect(page.getByText('กรุณากรอกชื่อหรือนามสกุลอย่างน้อย 2 ตัวอักษรต่อคำ')).toBeVisible();

		await page.getByRole('textbox', { name: SEARCH_BOX }).fill(PREFIX);
		await page.getByRole('button', { name: 'ค้นหา' }).click();
		await expect(page.getByText(`พบข้อมูลทั้งหมด ${TOTAL} รายการ`)).toBeVisible();
		await expect(page.getByText('กรุณากรอกชื่อหรือนามสกุลอย่างน้อย 2 ตัวอักษรต่อคำ')).toBeHidden();
	});

	test('first name AND full surname must both match (CR-166)', async ({ page }) => {
		const search = async (query: string) => {
			await page.goto('/search');
			await page.getByRole('textbox', { name: SEARCH_BOX }).fill(query);
			await page.getByRole('button', { name: 'ค้นหา' }).click();
		};

		await search(`${HEAD} ${LAST_NAME}`);
		await expect(page.getByText('พบข้อมูลทั้งหมด 1 รายการ')).toBeVisible();
		await expect(page.getByRole('heading', { name: `${HEAD} ${LAST_NAME_MASKED}` })).toBeVisible();

		// A first-name prefix with the whole surname still finds the same person.
		await search(`${PREFIX} ${LAST_NAME}`);
		await expect(page.getByText(`พบข้อมูลทั้งหมด ${TOTAL} รายการ`)).toBeVisible();

		// The right first name with a wrong or partial surname finds nobody (#533).
		for (const wrongSurname of ['ผิดนามสกุล', 'ทดสอบ']) {
			await search(`${HEAD} ${wrongSurname}`);
			await expect(page.getByRole('heading', { name: 'ไม่พบรายชื่อ' })).toBeVisible();
		}
	});

	test('shows only the person searched for, never their household (#1536)', async ({ page }) => {
		await page.goto('/search');
		await page.getByRole('textbox', { name: SEARCH_BOX }).fill(HEAD);
		await page.getByRole('button', { name: 'ค้นหา' }).click();
		await expect(page.getByText('พบข้อมูลทั้งหมด 1 รายการ')).toBeVisible();
		await expect(page.getByRole('heading', { name: `${HEAD} ${LAST_NAME_MASKED}` })).toBeVisible();
		await expect(page.getByText(SHELTER_NAME, { exact: true })).toBeVisible();
		// The head came with two more people; none of them, nor a family section, is shown.
		await expect(page.getByText(MEMBER_1)).toHaveCount(0);
		await expect(page.getByText(MEMBER_2)).toHaveCount(0);
		await expect(page.getByText(/ข้อมูลสมาชิกในครอบครัว/)).toHaveCount(0);
	});

	test('finds a person by exact phone number without revealing PII', async ({ page }) => {
		await page.goto('/search');
		await page.getByRole('textbox', { name: SEARCH_BOX }).fill(PHONE);
		await page.getByRole('button', { name: 'ค้นหา' }).click();
		await expect(page.getByText('พบข้อมูลทั้งหมด 1 รายการ')).toBeVisible();
		await expect(page.getByRole('heading', { name: `${HEAD} ${LAST_NAME_MASKED}` })).toBeVisible();
		await expect(page.getByText(PHONE)).toHaveCount(0);
		await expect(page.getByText(LAST_NAME)).toHaveCount(0);
	});

	test('finds a person by national ID, with or without dashes, without revealing it', async ({
		page
	}) => {
		for (const query of [NATIONAL_ID, NATIONAL_ID_DASHED]) {
			await page.goto('/search');
			await page.getByRole('textbox', { name: SEARCH_BOX }).fill(query);
			await page.getByRole('button', { name: 'ค้นหา' }).click();
			await expect(page.getByText('พบข้อมูลทั้งหมด 1 รายการ')).toBeVisible();
			await expect(
				page.getByRole('heading', { name: `${HEAD} ${LAST_NAME_MASKED}` })
			).toBeVisible();
			await expect(page.getByText(NATIONAL_ID)).toHaveCount(0);
			await expect(page.getByText(NATIONAL_ID_DASHED)).toHaveCount(0);
		}
	});

	test('finds a person by passport number regardless of letter case', async ({ page }) => {
		await page.goto('/search');
		await page.getByRole('textbox', { name: SEARCH_BOX }).fill(PASSPORT.toLowerCase());
		await page.getByRole('button', { name: 'ค้นหา' }).click();
		await expect(page.getByText('พบข้อมูลทั้งหมด 1 รายการ')).toBeVisible();
		await expect(page.getByRole('heading', { name: `${SOLO} ${LAST_NAME_MASKED}` })).toBeVisible();
		await expect(page.getByText(PASSPORT)).toHaveCount(0);
	});

	test('shows the empty state when nobody matches', async ({ page }) => {
		await page.goto('/search');
		await page.getByRole('textbox', { name: SEARCH_BOX }).fill(`${PREFIX}ไม่มีคนนี้`);
		await page.getByRole('button', { name: 'ค้นหา' }).click();
		await expect(page.getByRole('heading', { name: 'ไม่พบรายชื่อ' })).toBeVisible();
		await expect(
			page.getByText('ไม่พบข้อมูลที่ตรงกับการค้นหา กรุณาตรวจสอบความถูกต้องอีกครั้ง')
		).toBeVisible();
	});

	test('searches straight from the ?q= deep link', async ({ page }) => {
		await page.goto(`/search?q=${encodeURIComponent(HEAD)}`);
		await expect(page.getByRole('textbox', { name: SEARCH_BOX })).toHaveValue(HEAD);
		await expect(page.getByText('พบข้อมูลทั้งหมด 1 รายการ')).toBeVisible();
		await expect(page.getByRole('heading', { name: `${HEAD} ${LAST_NAME_MASKED}` })).toBeVisible();
	});

	test('replaces the results when searching again', async ({ page }) => {
		await page.goto('/search');
		await page.getByRole('textbox', { name: SEARCH_BOX }).fill(HEAD);
		await page.getByRole('button', { name: 'ค้นหา' }).click();
		await expect(page.getByRole('heading', { name: `${HEAD} ${LAST_NAME_MASKED}` })).toBeVisible();

		await page.getByRole('textbox', { name: SEARCH_BOX }).fill(SOLO);
		await page.getByRole('button', { name: 'ค้นหา' }).click();
		await expect(page.getByRole('heading', { name: `${SOLO} ${LAST_NAME_MASKED}` })).toBeVisible();
		await expect(page.getByRole('heading', { name: HEAD })).toHaveCount(0);
	});

	test('Z teardown leaves no shelter or searchable person of this run', async () => {
		test.skip(!CAN_WRITE, READ_ONLY_REASON);
		test.setTimeout(180_000);
		const code = shelterCode;
		expect(code, 'setup created no shelter').toBeTruthy();
		await teardownShelter(code!);
		shelterCode = undefined;

		expect((await couchReq('GET', `/shelter_${code!.toLowerCase()}`)).status).toBe(404);
		const byCode = await couchReq(
			'GET',
			`/registry/_design/app/_view/by_code?key=${encodeURIComponent(JSON.stringify(code))}`
		);
		expect((byCode.data as { rows: unknown[] }).rows).toEqual([]);
		// the worker cascades the registry delete to the public plane asynchronously
		await waitForProjection(
			`${PREFIX} gone from public search`,
			async () => (await publicSearchCount(PREFIX)) === 0,
			{ timeoutMs: 60_000, intervalMs: 2_000 }
		);
		// The row itself stays as `closed` until the worker's retention job (every 5 min,
		// reconcile_closed_shelters) removes it — never as anything a citizen could book.
		const row = await publicShelter(code!);
		expect(row === undefined || row.status === 'closed', `${code} left as ${row?.status}`).toBe(
			true
		);
	});
});
