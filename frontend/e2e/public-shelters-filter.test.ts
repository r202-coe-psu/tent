/**
 * Public shelter directory (/shelters) filters — true end-to-end, no seeding and
 * no mocks (except the thin error-contract route in the smoke group).
 *
 * Writable target (local, or staging with `ALLOW_REMOTE_WRITES=true`): the critical group
 * creates three per-run `E2E…` shelters the way staff do (system management → create
 * shelter) — an evacuation centre and a host house next to the user, and an evacuation
 * centre ~7 km away — and tears them down through the CouchDB admin API (the UI cannot
 * delete shelters); the Z test proves they are gone from CouchDB and from the public list.
 * The host house must never show on the public list (#1419). Read-only remote target
 * (production): setup and teardown are skipped and the tests filter the provisioned E2E
 * fixture (see helpers/e2e-env.ts), which now needs an evacuation centre near the GPS fix
 * where it used to have a host house.
 *
 * Every public test narrows the list with the fixture's name marker so other
 * shelters never affect the assertions.
 *
 * ── Tags ──────────────────────────────────────────────────────────────────────────
 *  @public    feature tag
 *  @smoke     read-only render / error (safe on staging/prod)
 *  @critical  writes (two E2E shelters) + live filter asserts; read-only when !CAN_WRITE
 *  @release   thin release-gate journey (directory shell + filter panel)
 *  @prod      compact production smoke subset of @release
 *
 * Local requirements: `docker compose up -d` (CouchDB, MongoDB, sync worker, FastAPI
 * :9000) plus platform init (`pnpm seed:master`, `pnpm db:sync`).
 * Locators are generated with Playwright codegen (`pnpm exec playwright codegen`).
 */
import { test, expect } from '@playwright/test';
import { bootstrapAdminSession, couchReq } from './helpers/couch';
import {
	assertFixtureProvisioned,
	CAN_WRITE,
	READ_ONLY_REASON,
	sheltersFixture
} from './helpers/e2e-env';
import { injectSession, routeBrowserCouchThroughApp } from './helpers/login';
import { publicShelter, teardownShelter } from './helpers/public-cleanup';
import { createShelterViaUi } from './helpers/staff-ui';

const FIXTURE = sheltersFixture();
/**
 * GPS fix + filter commit + the `/shelters` load it triggers, on a cold preview server. The first
 * load renders every shelter (736 on staging) before the radius applies, which blocks the main
 * thread long enough on the CPU-starved CI agent to push the URL commit past 15 s.
 */
const GPS_URL_TIMEOUT_MS = 45_000;
const { marker: MARKER, evacNear: EVAC_NEAR, hostHidden: HOST_HIDDEN, evacFar: EVAC_FAR } = FIXTURE;
const USER_LOCATION = { latitude: 7.0086, longitude: 100.4968 };
/**
 * The GPS position as URL params. A visit without them asks for GPS, and a fix that lands while a
 * filter click is still loading rebuilds the URL from the params before the click, undoing it.
 */
const AT_USER = `user_lat=${USER_LOCATION.latitude}&user_lng=${USER_LOCATION.longitude}`;

let codes: string[] = [];

test.use({ geolocation: USER_LOCATION, permissions: ['geolocation'] });

test.afterAll(async () => {
	test.setTimeout(120_000);
	for (const code of codes) await teardownShelter(code);
});

test.describe(
	'Public shelter directory: render contract',
	{ tag: ['@public', '@smoke', '@release', '@prod'] },
	() => {
		test('R1 the directory shell and filter panel are rendered', async ({ page }) => {
			await page.goto('/shelters');
			// First visit: GPS → URL commit → page load re-runs before the URL changes (~3 s locally).
			await expect(page).toHaveURL(/user_lat=/, { timeout: GPS_URL_TIMEOUT_MS });
			// The 5 km default radius comes with the GPS position.
			await expect(page).toHaveURL(/distance=5/);
			await expect(page.getByRole('heading', { name: 'ค้นหาและตัวกรอง' })).toBeVisible();
			await expect(page.getByRole('textbox', { name: 'ค้นหา' })).toBeVisible();
			await expect(page.getByRole('radiogroup', { name: 'ประเภทศูนย์พักพิง' })).toBeVisible();
			await expect(page.getByRole('button', { name: 'ประเภทอาคาร' })).toBeVisible();
			// Province / district / subdistrict sit in a collapsed "advanced filters" section (#1419).
			await expect(page.getByRole('button', { name: 'ตัวกรองขั้นสูง' })).toHaveAttribute(
				'aria-expanded',
				'false'
			);
			await expect(page.getByRole('button', { name: 'จังหวัด', exact: true })).toBeHidden();
			await expect(
				page.getByTestId('radius-row').getByRole('button', { name: '5 กม' })
			).toBeVisible();
			await expect(
				page.getByTestId('radius-row').getByRole('button', { name: '5 กม' })
			).toHaveAttribute('aria-pressed', 'true');
		});
	}
);

test.describe('Public shelter directory: error contract', { tag: ['@public', '@smoke'] }, () => {
	test('a failing shelters list still shows the filter panel and the empty state', async ({
		page
	}) => {
		await page.route('**/api/public/v1/shelters**', (route) =>
			route.fulfill({
				status: 500,
				contentType: 'application/json',
				body: JSON.stringify({ error: 'UPSTREAM_DOWN' })
			})
		);
		await page.goto('/shelters');
		await expect(page.getByRole('heading', { name: 'ค้นหาและตัวกรอง' })).toBeVisible();
		await expect(page.getByText('ไม่พบข้อมูลศูนย์พักพิง')).toBeVisible();
	});

	test.fixme('GAP: /shelters does not surface a distinct load-error message when the shelters API fails (silently degrades to the empty "ไม่พบข้อมูลศูนย์พักพิง" state)', async ({
		page
	}) => {
		await page.route('**/api/public/v1/shelters**', (route) =>
			route.fulfill({
				status: 500,
				contentType: 'application/json',
				body: JSON.stringify({ error: 'UPSTREAM_DOWN' })
			})
		);
		await page.goto('/shelters');
		await expect(page.getByText('ไม่สามารถโหลดรายการศูนย์พักพิงได้')).toBeVisible();
	});
});

test.describe(
	'Public shelter directory filters: live results',
	{ tag: ['@public', '@critical'] },
	() => {
		test.describe.configure({ mode: 'serial' });

		test.beforeAll(() => assertFixtureProvisioned(FIXTURE));

		test('staff creates a nearby evacuation centre, a nearby host house and a distant evacuation centre', async ({
			page
		}) => {
			test.skip(!CAN_WRITE, READ_ONLY_REASON);
			test.setTimeout(120_000);
			const admin = await bootstrapAdminSession();
			await routeBrowserCouchThroughApp(page);
			await injectSession(page, admin.user, admin.cookie);

			codes.push(await createShelterViaUi(page, EVAC_NEAR));
			codes.push(await createShelterViaUi(page, HOST_HIDDEN));
			codes.push(await createShelterViaUi(page, EVAC_FAR));
		});

		test('filters the list by shelter name', async ({ page }) => {
			// GPS commit + the 60 s projection wait below + margin
			test.setTimeout(GPS_URL_TIMEOUT_MS + 60_000 + 15_000);
			await page.goto('/shelters');
			// First visit: GPS → URL commit → page load re-runs before the URL changes (~3 s locally).
			await expect(page).toHaveURL(/distance=5/, { timeout: GPS_URL_TIMEOUT_MS });
			await expect(page.getByRole('heading', { name: 'ค้นหาและตัวกรอง' })).toBeVisible();

			// These shelters were just created — the worker's registry listener only
			// polls for brand-new shelter databases every 30s (listeners/registry.py),
			// so this first wait needs headroom past that; retry the filter until it does.
			// Reload with the position already in the URL: a bare `/shelters` asks for GPS again, and
			// that fix rewrites the URL and the filter panel, wiping a search typed before it lands.
			const withPosition = `/shelters?user_lat=${USER_LOCATION.latitude}&user_lng=${USER_LOCATION.longitude}&distance=5`;
			await expect(async () => {
				await page.goto(withPosition);
				await page.getByRole('textbox', { name: 'ค้นหา' }).fill(MARKER);
				await expect(page.getByRole('heading', { name: EVAC_NEAR.name })).toBeVisible({
					timeout: 3_000
				});
			}).toPass({ intervals: [2_000], timeout: 60_000 });
			await expect(page).toHaveURL(/q=/);
			// Default 5 km: the far centre (~7 km) is out, the host house never shows (#1419).
			await expect(page.getByRole('heading', { name: EVAC_FAR.name })).toBeHidden();
			await expect(page.getByRole('heading', { name: HOST_HIDDEN.name })).toHaveCount(0);
			await expect(page.getByRole('heading', { name: MARKER })).toHaveCount(1);
		});

		test('widens and narrows the GPS radius', async ({ page }) => {
			// GPS commit + radius reloads of the full list
			test.setTimeout(GPS_URL_TIMEOUT_MS + 60_000);
			await page.goto(`/shelters?q=${encodeURIComponent(MARKER)}`);
			// Default 5 km radius once the GPS position lands.
			await expect(page).toHaveURL(/distance=5/, { timeout: GPS_URL_TIMEOUT_MS });
			await expect(page.getByRole('heading', { name: EVAC_NEAR.name })).toBeVisible();
			await expect(page.getByRole('heading', { name: EVAC_FAR.name })).toBeHidden();
			await expect(page.getByRole('heading', { name: MARKER })).toHaveCount(1);

			await page.getByTestId('radius-row').getByRole('button', { name: '10 กม' }).click();
			await expect(page).toHaveURL(/distance=10/);
			await expect(page.getByRole('heading', { name: EVAC_FAR.name })).toBeVisible();
			await expect(page.getByRole('heading', { name: MARKER })).toHaveCount(2);

			await page.getByTestId('radius-row').getByRole('button', { name: '1 กม' }).click();
			await expect(page).toHaveURL(/distance=1(&|$)/);
			await expect(page.getByRole('heading', { name: EVAC_NEAR.name })).toBeVisible();
			await expect(page.getByRole('heading', { name: MARKER })).toHaveCount(1);

			// Pressing the active radius again clears it (`distance=`, no 5 km fallback): everything.
			await page.getByTestId('radius-row').getByRole('button', { name: '1 กม' }).click();
			await expect(page).toHaveURL(/distance=(&|$)/);
			await expect(
				page.getByTestId('radius-row').getByRole('button', { name: '1 กม' })
			).toHaveAttribute('aria-pressed', 'false');
			await expect(page.getByRole('heading', { name: MARKER })).toHaveCount(2);
		});

		test('filters by shelter type radio', async ({ page }) => {
			await page.goto(`/shelters?q=${encodeURIComponent(MARKER)}&distance=10&${AT_USER}`);
			await expect(page.getByRole('heading', { name: MARKER })).toHaveCount(2);

			// "Evacuation centres" (in this system) starts chosen, so the URL carries no group flag
			// (CR-261 decision sync 2026-11-24). The radios are always visible.
			const group = page.getByTestId('group-radio');
			await expect(group.getByRole('radio', { name: 'ศูนย์พักพิง', exact: true })).toBeChecked();
			await expect(page).not.toHaveURL(/show_external|hide_/);

			// "External" hides the evacuation centres: this run's list empties (the host house never shows).
			await group.getByRole('radio', { name: 'ศูนย์พักพิงภายนอก' }).click();
			await expect(page).toHaveURL(/show_external=on/);
			await expect(page).toHaveURL(/hide_evacuation=on/);
			await expect(page.getByRole('heading', { name: MARKER })).toHaveCount(0);

			// The choice survives a reload (hydrated from the URL).
			await page.reload();
			await expect(
				page.getByTestId('group-radio').getByRole('radio', { name: 'ศูนย์พักพิงภายนอก' })
			).toBeChecked();
			await expect(page.getByRole('heading', { name: MARKER })).toHaveCount(0);

			await page.getByTestId('group-radio').getByRole('radio', { name: 'ทั้งหมด' }).click();
			await expect(page).toHaveURL(/show_external=on/);
			await expect(page).not.toHaveURL(/hide_evacuation/);
			await expect(page.getByRole('heading', { name: EVAC_NEAR.name })).toBeVisible();
			await expect(page.getByRole('heading', { name: EVAC_FAR.name })).toBeVisible();
		});

		test('never shows a host house, and has no option for one (#1419)', async ({ page }) => {
			await page.goto(`/shelters?q=${encodeURIComponent(MARKER)}&distance=10&${AT_USER}`);
			await expect(page.getByRole('heading', { name: EVAC_NEAR.name })).toBeVisible();
			await expect(page.getByRole('heading', { name: EVAC_FAR.name })).toBeVisible();
			await expect(page.getByRole('heading', { name: HOST_HIDDEN.name })).toHaveCount(0);

			await expect(page.getByTestId('group-radio').getByRole('radio')).toHaveCount(3);
			await expect(page.getByRole('radio', { name: 'บ้านพี่เลี้ยง' })).toHaveCount(0);

			// A stale link from before the option was removed gives the same list, not an error.
			await page.goto(
				`/shelters?q=${encodeURIComponent(MARKER)}&hide_host_house=on&distance=10&${AT_USER}`
			);
			await expect(page.getByRole('heading', { name: EVAC_NEAR.name })).toBeVisible();
			await expect(page.getByRole('heading', { name: HOST_HIDDEN.name })).toHaveCount(0);
			await expect(page).not.toHaveURL(/hide_host_house=on&hide_host_house/);
		});

		test('cascades province → district → subdistrict and opens the detail page', async ({
			page
		}) => {
			await page.goto(`/shelters?q=${encodeURIComponent(MARKER)}&distance=10&${AT_USER}`);
			await expect(page.getByRole('heading', { name: MARKER })).toHaveCount(2);

			await page.getByRole('button', { name: 'ตัวกรองขั้นสูง' }).click();
			await page.getByRole('button', { name: 'จังหวัด', exact: true }).click();
			await page.getByRole('textbox', { name: 'ค้นหา...' }).fill('สงขลา');
			await page.getByRole('button', { name: 'สงขลา' }).click();
			await expect(page).toHaveURL(/province=/);

			await page.getByRole('button', { name: 'อำเภอ/เขต' }).click();
			await page.getByRole('button', { name: 'หาดใหญ่' }).click();
			await expect(page).toHaveURL(/district=/);

			await page.getByRole('button', { name: 'ตำบล/แขวง' }).click();
			await page.getByRole('button', { name: 'บ้านพรุ' }).click();
			await expect(page).toHaveURL(/subdistrict=/);
			// The active area filter stays in view after the reload the filter triggers.
			await expect(page.getByRole('button', { name: 'ตัวกรองขั้นสูง' })).toHaveAttribute(
				'aria-expanded',
				'true'
			);
			await expect(page.getByRole('heading', { name: EVAC_FAR.name })).toBeVisible();
			await expect(page.getByRole('heading', { name: MARKER })).toHaveCount(1);

			await page.getByRole('link', { name: 'ดูรายละเอียด' }).click();
			await expect(page).toHaveURL(/\/shelters\/SH\d+$/);
			await expect(page.getByRole('heading', { name: EVAC_FAR.name })).toBeVisible();
		});

		test('clears every filter', async ({ page }) => {
			await page.goto(
				`/shelters?q=${encodeURIComponent(MARKER)}&show_external=on&hide_evacuation=on&distance=10`
			);
			await expect(page.getByRole('heading', { name: MARKER })).toHaveCount(0);

			// Let the first-visit GPS commit land first, or it re-applies the old filters after the clear.
			await expect(page).toHaveURL(/user_lat=/, { timeout: GPS_URL_TIMEOUT_MS });
			await page.getByRole('link', { name: 'ล้างค่า' }).click();
			await expect(page).not.toHaveURL(/q=|hide_|show_external/);
			await expect(page.getByRole('textbox', { name: 'ค้นหา' })).toHaveValue('');
			await expect(page.getByRole('heading', { name: EVAC_NEAR.name })).toBeVisible();
		});

		test('Z teardown leaves no shelter of this run', async () => {
			test.skip(!CAN_WRITE, READ_ONLY_REASON);
			test.setTimeout(180_000);
			expect(codes, 'setup created all three shelters').toHaveLength(3);
			const created = codes;
			for (const code of created) await teardownShelter(code);
			codes = [];

			for (const code of created) {
				expect((await couchReq('GET', `/shelter_${code.toLowerCase()}`)).status).toBe(404);
				const byCode = await couchReq(
					'GET',
					`/registry/_design/app/_view/by_code?key=${encodeURIComponent(JSON.stringify(code))}`
				);
				expect((byCode.data as { rows: unknown[] }).rows).toEqual([]);
				// the worker cascades the registry delete to the public plane asynchronously
				// The row itself stays as `closed` until the worker's retention job (every 5 min,
				// reconcile_closed_shelters) removes it — never as anything a citizen could book.
				const row = await publicShelter(code);
				expect(row === undefined || row.status === 'closed', `${code} left as ${row?.status}`).toBe(
					true
				);
			}
		});
	}
);
