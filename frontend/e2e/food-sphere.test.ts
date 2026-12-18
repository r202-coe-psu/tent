/**
 * E2E Tests: Food Sphere Standard, Requirement Group & Replenishment Policy
 * (PLAN-DEV-FOOD-SPHERE-REPLENISHMENT-001 / CR-093)
 *
 * Strategy: real CouchDB auth (injectSession), BFF/CouchDB routes fully mocked.
 * Reason: catalog docs are global singletons — real writes would race.
 *
 * Coverage:
 * [Guard]     non-system_admin redirected away from /system-management/sop-parameters
 * [Sphere]    create → auto-fill UOM → edit → deactivate
 * [Replen]    create with reactive reorder days → validation blocks invalid submit
 * [DoC Badge] covered by food-sphere-analysis.test.ts on the supply analysis page
 */
import { test, expect, type Page, type Route } from '@playwright/test';
import {
	createCouchUser,
	deleteCouchUser,
	couchLogin,
	seedSecurityQuestion,
	SA_ROLES,
	STAFF_SH001_ROLES
} from './helpers/couch';
import { injectSession, clearSession, routeBrowserCouchThroughApp } from './helpers/login';
import { pinActiveShelter } from './helpers/staff-ui';

const BASE = process.env.PLAYWRIGHT_TEST_BASE_URL ?? 'http://localhost:4173';
const SOP_PATH = '/system-management/sop-parameters';
const BACK_OFFICE_SOP_PATH = '/back-office/sop-parameters';
const FOOD_SPHERE_ANALYSIS_PATH = '/back-office/supply?tab=food-sphere';
const FOOD_SPHERE_STATUSES = [
	'เสี่ยงขาดของ',
	'ควรจัดหาเพิ่ม',
	'เพียงพอ',
	'ของเกินจำเป็น',
	'ยังไม่ตั้งนโยบาย'
];

const RUN_ID = Date.now().toString(36) + Math.random().toString(36).substring(2, 6);
const SA = {
	name: `fs_sa_${RUN_ID}`,
	password: 'Password1!',
	roles: SA_ROLES,
	display_name: 'FS System Admin'
};
const MANAGER = {
	name: `fs_mgr_${RUN_ID}`,
	password: 'Password1!',
	roles: STAFF_SH001_ROLES, // shelter_manager, ไม่ใช่ system_admin
	display_name: 'FS Shelter Manager'
};

const sessions: Record<string, string> = {};

test.beforeAll(async () => {
	await createCouchUser(SA);
	await createCouchUser(MANAGER);
	await seedSecurityQuestion(SA.name);
	await seedSecurityQuestion(MANAGER.name);
	sessions[SA.name] = await couchLogin(SA.name, SA.password);
	sessions[MANAGER.name] = await couchLogin(MANAGER.name, MANAGER.password);
});

test.afterAll(async () => {
	await deleteCouchUser(SA.name);
	await deleteCouchUser(MANAGER.name);
});

test.afterEach(async ({ page }) => {
	await clearSession(page);
});

async function selectOption(page: Page, label: RegExp, option: RegExp) {
	await page.getByLabel(label).click();
	await page.getByRole('option', { name: option }).click();
}

async function openFoodSphereAnalysis(page: Page) {
	await routeBrowserCouchThroughApp(page);
	await injectSession(page, SA, sessions[SA.name]);
	await pinActiveShelter(page, 'SH001');
	const ids = ['critical', 'warning', 'adequate', 'overstock', 'unconfigured'];
	const docs: Record<string, Record<string, unknown>[]> = {
		requirement_group: ids.map((id) => ({
			_id: `requirement_group:${id}`,
			type: 'requirement_group',
			name: id,
			standard_uom: 'piece',
			source: 'SPHERE_BASELINE',
			item_maps: [
				{
					item_id: `item_master:${id}`,
					base_uom: 'piece',
					conversion_factor: '1',
					share_percent: '100'
				}
			]
		})),
		food_sphere_standard: ids.map((id) => ({
			_id: `food_sphere_standard:ALL:${id}`,
			type: 'food_sphere_standard',
			target_segment: 'ALL',
			req_group_id: id,
			daily_demand: '1',
			source: 'SPHERE_BASELINE'
		})),
		replenishment_policy: ids.slice(0, 4).map((id) => ({
			_id: `replenishment_policy:REQUIREMENT_GROUP:${id}`,
			type: 'replenishment_policy',
			scope_type: 'REQUIREMENT_GROUP',
			target_id: id,
			lead_time_days: 2,
			review_period_days: 2,
			safety_days: 1,
			min_doc_days: 1,
			max_doc_days: 10,
			source: 'SPHERE_BASELINE'
		})),
		stock_ledger: [1, 4, 8, 20].map((qty, i) => ({
			_id: `stock_ledger:${ids[i]}`,
			type: 'stock_ledger',
			item_id: `item_master:${ids[i]}`,
			qty: String(qty),
			occurred_at: '2026-01-01T00:00:00.000Z'
		})),
		evacuee: [],
		volunteer: [],
		item_master: [],
		item: []
	};
	await page.route('**/api/v1/shelters/SH001/staff*', (route) =>
		route.fulfill({ json: [{ name: 'fixture-staff' }] })
	);
	// Without this the page reads SH001's real age groups from the database: demand is multiplied
	// by that headcount (~280 people), so every group with a policy falls to "เสี่ยงขาดของ" — the
	// counts read 1 for ~100 ms and then settle on 4/0/0/0/1 instead of the fixture's one per status.
	await page.route('**/api/back-office/shelter/SH001/dashboard/demographics', (route) =>
		route.fulfill({
			json: {
				shelter_code: 'SH001',
				age_groups: { '<1': 0, '1-5': 0, '6-11': 0, '12-19': 0, '20-59': 0, '60+': 0, unknown: 0 },
				countries: { UNKNOWN: 0 }
			}
		})
	);
	await page.route('**/_all_docs?**', async (route) => {
		const start = new URL(route.request().url()).searchParams.get('startkey') ?? '';
		const type = Object.keys(docs).find((key) => start.includes(`${key}:`));
		if (!type) return route.fallback();
		return route.fulfill({ json: { rows: docs[type].map((doc) => ({ id: doc._id, doc })) } });
	});
	await page.goto(`${BASE}${FOOD_SPHERE_ANALYSIS_PATH}`);
	await expect(page.getByRole('heading', { name: 'วิเคราะห์เสบียงอาหาร' })).toBeVisible({
		timeout: 30_000
	});
	await expect(
		page.getByRole('status', { name: /กำลังโหลดข้อมูลการวิเคราะห์เสบียงอาหาร/ })
	).toHaveCount(0, { timeout: 30_000 });
}

// ─── Types ────────────────────────────────────────────────────────────────────
type SphereDoc = {
	_id: string;
	type: 'food_sphere_standard';
	target_segment: string;
	req_group_id: string;
	daily_demand: number | string; // Legacy seed documents may contain numbers.
	standard_uom?: string;
	effective_date: string;
	status?: 'active' | 'inactive';
	source: 'SPHERE_BASELINE' | 'SHELTER_OVERRIDE';
};
type ReqGroupDoc = {
	_id: string;
	type: 'requirement_group';
	name: string;
	standard_uom: string;
	item_maps?: unknown[];
	source: 'SPHERE_BASELINE' | 'SHELTER_OVERRIDE';
};
type PolicyDoc = {
	_id: string;
	type: 'replenishment_policy';
	scope_type: 'GLOBAL' | 'REQUIREMENT_GROUP' | 'ITEM';
	target_id: string;
	lead_time_days: number;
	review_period_days: number;
	safety_days: number;
	min_doc_days: number;
	max_doc_days: number;
	source: 'SPHERE_BASELINE' | 'SHELTER_OVERRIDE';
};

// ─── Mock ────────────────────────────────────────────────────────────────────
/**
 * Intercepts CouchDB direct calls (/catalog/, /shelter_[id]/) and
 * /api/back-office/sop-parameters/* to serve from in-memory stores.
 */
async function mockSopApi(
	page: Page,
	seed: {
		spheres?: SphereDoc[];
		reqGroups?: ReqGroupDoc[];
		policies?: PolicyDoc[];
	}
): Promise<{
	spheres: SphereDoc[];
	reqGroups: ReqGroupDoc[];
	policies: PolicyDoc[];
}> {
	const spheres: SphereDoc[] = seed.spheres ? [...seed.spheres] : [];
	const reqGroups: ReqGroupDoc[] = seed.reqGroups ? [...seed.reqGroups] : [];
	const policies: PolicyDoc[] = seed.policies ? [...seed.policies] : [];

	// Intercept CouchDB direct calls for catalog and shelter DBs
	await page.route(
		/^(http:\/\/localhost:5984\/(catalog|shelter_[^/]+)|\/couch\/(catalog|shelter_[^/]+))(\/.*)?$/,
		async (route: Route) => {
			const req = route.request();
			const url = new URL(req.url());
			const method = req.method();
			const path = url.pathname;

			// Handle _all_docs queries
			if (path.includes('/_all_docs')) {
				const startkey = url.searchParams.get('startkey') ?? '';
				if (startkey.includes('food_sphere_standard:')) {
					return route.fulfill({
						status: 200,
						contentType: 'application/json',
						body: JSON.stringify({
							rows: spheres.map((s) => ({ id: s._id, doc: s }))
						})
					});
				}
				if (startkey.includes('requirement_group:')) {
					return route.fulfill({
						status: 200,
						contentType: 'application/json',
						body: JSON.stringify({
							rows: reqGroups.map((g) => ({ id: g._id, doc: g }))
						})
					});
				}
				if (startkey.includes('replenishment_policy:')) {
					return route.fulfill({
						status: 200,
						contentType: 'application/json',
						body: JSON.stringify({
							rows: policies.map((p) => ({ id: p._id, doc: p }))
						})
					});
				}
				// Default empty rows for other types (e.g. sop_profile)
				return route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify({ rows: [] })
				});
			}

			// Extract document ID from path
			const parts = path.split('/').filter(Boolean);
			const docId = parts.length >= 2 ? decodeURIComponent(parts[parts.length - 1]) : '';

			if (method === 'PUT') {
				const body = req.postDataJSON() as Record<string, unknown>;
				if (docId.startsWith('food_sphere_standard:') || body?.type === 'food_sphere_standard') {
					const idx = spheres.findIndex((s) => s._id === docId);
					if (idx !== -1) {
						spheres[idx] = { ...spheres[idx], ...(body as unknown as SphereDoc) };
					} else {
						spheres.push(body as unknown as SphereDoc);
					}
					return route.fulfill({
						status: 201,
						contentType: 'application/json',
						body: JSON.stringify({ ok: true, id: docId, rev: '1-mock' })
					});
				}
				if (docId.startsWith('requirement_group:') || body?.type === 'requirement_group') {
					const idx = reqGroups.findIndex((g) => g._id === docId);
					if (idx !== -1) {
						reqGroups[idx] = { ...reqGroups[idx], ...(body as unknown as ReqGroupDoc) };
					} else {
						reqGroups.push(body as unknown as ReqGroupDoc);
					}
					return route.fulfill({
						status: 201,
						contentType: 'application/json',
						body: JSON.stringify({ ok: true, id: docId, rev: '1-mock' })
					});
				}
				if (docId.startsWith('replenishment_policy:') || body?.type === 'replenishment_policy') {
					const idx = policies.findIndex((p) => p._id === docId);
					if (idx !== -1) {
						policies[idx] = { ...policies[idx], ...(body as unknown as PolicyDoc) };
					} else {
						policies.push(body as unknown as PolicyDoc);
					}
					return route.fulfill({
						status: 201,
						contentType: 'application/json',
						body: JSON.stringify({ ok: true, id: docId, rev: '1-mock' })
					});
				}
			}

			if (method === 'DELETE') {
				if (docId.startsWith('food_sphere_standard:')) {
					const idx = spheres.findIndex((s) => s._id === docId);
					if (idx !== -1) spheres.splice(idx, 1);
					return route.fulfill({
						status: 200,
						contentType: 'application/json',
						body: JSON.stringify({ ok: true, id: docId, rev: '2-mock' })
					});
				}
				if (docId.startsWith('requirement_group:')) {
					const idx = reqGroups.findIndex((g) => g._id === docId);
					if (idx !== -1) reqGroups.splice(idx, 1);
					return route.fulfill({
						status: 200,
						contentType: 'application/json',
						body: JSON.stringify({ ok: true, id: docId, rev: '2-mock' })
					});
				}
				if (docId.startsWith('replenishment_policy:')) {
					const idx = policies.findIndex((p) => p._id === docId);
					if (idx !== -1) policies.splice(idx, 1);
					return route.fulfill({
						status: 200,
						contentType: 'application/json',
						body: JSON.stringify({ ok: true, id: docId, rev: '2-mock' })
					});
				}
			}

			if (method === 'GET') {
				if (docId.startsWith('food_sphere_standard:')) {
					const found = spheres.find((s) => s._id === docId);
					if (found) {
						return route.fulfill({
							status: 200,
							contentType: 'application/json',
							body: JSON.stringify(found)
						});
					}
				}
				if (docId.startsWith('requirement_group:')) {
					const found = reqGroups.find((g) => g._id === docId);
					if (found) {
						return route.fulfill({
							status: 200,
							contentType: 'application/json',
							body: JSON.stringify(found)
						});
					}
				}
				if (docId.startsWith('replenishment_policy:')) {
					const found = policies.find((p) => p._id === docId);
					if (found) {
						return route.fulfill({
							status: 200,
							contentType: 'application/json',
							body: JSON.stringify(found)
						});
					}
				}
			}

			await route.continue();
		}
	);

	// Also mock /api/back-office/sop-parameters/** BFF endpoints
	await page.route('**/api/back-office/sop-parameters/**', async (route: Route) => {
		const req = route.request();
		const url = new URL(req.url());
		const method = req.method();
		const seg = url.pathname
			.replace(/^.*\/sop-parameters\/?/, '')
			.split('/')
			.filter(Boolean);

		if (seg[0] === 'sphere-standards' && method === 'GET') {
			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(spheres)
			});
		}
		if (seg[0] === 'sphere-standards' && method === 'POST') {
			const body = req.postDataJSON() as SphereDoc;
			spheres.push({
				...body,
				_id: body._id ?? `food_sphere_standard:${body.target_segment}:${body.req_group_id}`
			});
			return route.fulfill({
				status: 201,
				contentType: 'application/json',
				body: JSON.stringify({ ok: true })
			});
		}
		if (seg[0] === 'sphere-standards' && seg[1] && method === 'PUT') {
			const idx = spheres.findIndex((s) => s._id === decodeURIComponent(seg[1]));
			if (idx !== -1)
				spheres[idx] = { ...spheres[idx], ...(req.postDataJSON() as Partial<SphereDoc>) };
			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ ok: true, rev: '1-mock' })
			});
		}
		if (seg[0] === 'sphere-standards' && seg[1] && method === 'DELETE') {
			const id = decodeURIComponent(seg[1]);
			const before = spheres.length;
			spheres.splice(0, spheres.length, ...spheres.filter((s) => s._id !== id));
			const status = spheres.length < before ? 200 : 404;
			return route.fulfill({
				status,
				contentType: 'application/json',
				body: JSON.stringify({ ok: status === 200 })
			});
		}

		if (seg[0] === 'requirement-groups' && method === 'GET') {
			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(reqGroups)
			});
		}

		if (seg[0] === 'replenishment-policies' && method === 'GET') {
			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(policies)
			});
		}
		if (seg[0] === 'replenishment-policies' && method === 'POST') {
			const body = req.postDataJSON() as PolicyDoc;
			policies.push({
				...body,
				_id: body._id ?? `replenishment_policy:${body.scope_type}:${body.target_id}`
			});
			return route.fulfill({
				status: 201,
				contentType: 'application/json',
				body: JSON.stringify({ ok: true })
			});
		}
		if (seg[0] === 'replenishment-policies' && seg[1] && method === 'PUT') {
			const idx = policies.findIndex((p) => p._id === decodeURIComponent(seg[1]));
			if (idx !== -1)
				policies[idx] = { ...policies[idx], ...(req.postDataJSON() as Partial<PolicyDoc>) };
			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ ok: true, rev: '1-mock' })
			});
		}

		await route.continue();
	});

	return { spheres, reqGroups, policies };
}

// ─── Test Cases ───────────────────────────────────────────────────────────────

test('TC-E2E-01: shelter_manager is redirected away from system management sop-parameters', async ({
	page
}) => {
	await injectSession(page, MANAGER, sessions[MANAGER.name]);
	await mockSopApi(page, {});
	await page.goto(`${BASE}${SOP_PATH}`);
	await expect(page).toHaveURL(`${BASE}/portal`, { timeout: 8000 });
});

test('TC-E2E-01b: shelter_manager can access back-office sop-parameters', async ({ page }) => {
	await injectSession(page, MANAGER, sessions[MANAGER.name]);
	await mockSopApi(page, {});
	await page.goto(`${BASE}${BACK_OFFICE_SOP_PATH}`);
	await expect(page).toHaveURL(`${BASE}${BACK_OFFICE_SOP_PATH}`, { timeout: 8000 });
});

test('TC-E2E-02: renders Food Sphere and Replenishment Policy tabs for system_admin', async ({
	page
}) => {
	await injectSession(page, SA, sessions[SA.name]);
	await mockSopApi(page, {});
	await page.goto(`${BASE}${SOP_PATH}`);

	await expect(page.getByRole('button', { name: /พารามิเตอร์อ้างอิงอาหาร/i })).toBeVisible();
	await expect(page.getByRole('button', { name: /นโยบายการเติมสต็อก/i })).toBeVisible();
});

test('TC-E2E-03: creates a Food Sphere Standard and auto-fills UOM from requirement group', async ({
	page
}) => {
	await injectSession(page, SA, sessions[SA.name]);
	const { spheres } = await mockSopApi(page, {
		reqGroups: [
			{
				_id: 'requirement_group:FOOD_ENERGY',
				type: 'requirement_group',
				name: 'พลังงานอาหาร',
				standard_uom: 'kcal',
				source: 'SPHERE_BASELINE'
			}
		]
	});
	await page.goto(`${BASE}${SOP_PATH}`);

	await page.getByRole('button', { name: /พารามิเตอร์อ้างอิงอาหาร/i }).click();
	await page.getByRole('button', { name: /เพิ่มเกณฑ์โภชนาการ|เพิ่ม|Add/i }).click();
	await expect(
		page.getByRole('heading', { name: 'บันทึกพารามิเตอร์อ้างอิงสำหรับอาหารใหม่' })
	).toBeVisible();

	await selectOption(page, /หมวดความต้องการ/, /พลังงานอาหาร \(FOOD_ENERGY\)/);
	await expect(page.getByTestId('uom-display')).toHaveText('kcal');

	await selectOption(page, /กลุ่มเป้าหมาย/, /ทุกคน/);
	await page.getByLabel(/ปริมาณต่อวัน|Daily Demand/i).fill('2100');
	await page.getByLabel('วันบังคับใช้').fill('16/07/2026');
	await page.getByRole('button', { name: /บันทึก|Save/i }).click();

	await expect(page.getByRole('heading', { name: 'เกณฑ์มาตรฐานโภชนาการ' })).toBeVisible();
	await expect(page.getByText('2,100')).toBeVisible();

	expect(spheres.some((s) => s.target_segment === 'ALL' && s.req_group_id === 'FOOD_ENERGY')).toBe(
		true
	);
});

test('TC-E2E-04: edits an existing Food Sphere Standard', async ({ page }) => {
	await injectSession(page, SA, sessions[SA.name]);
	await mockSopApi(page, {
		spheres: [
			{
				_id: 'food_sphere_standard:ALL:FOOD_ENERGY',
				type: 'food_sphere_standard',
				target_segment: 'ALL',
				req_group_id: 'FOOD_ENERGY',
				daily_demand: 2100,
				standard_uom: 'kcal',
				effective_date: '2026-07-16',
				source: 'SPHERE_BASELINE'
			}
		],
		reqGroups: [
			{
				_id: 'requirement_group:FOOD_ENERGY',
				type: 'requirement_group',
				name: 'พลังงานอาหาร',
				standard_uom: 'kcal',
				source: 'SPHERE_BASELINE'
			}
		]
	});
	await page.goto(`${BASE}${SOP_PATH}`);
	await page.getByRole('button', { name: /พารามิเตอร์อ้างอิงอาหาร/i }).click();

	await page.getByRole('button', { name: 'แก้ไข FOOD_ENERGY' }).click();
	await expect(
		page.getByRole('heading', { name: 'แก้ไขพารามิเตอร์อ้างอิงสำหรับอาหาร' })
	).toBeVisible();

	await page.getByLabel(/ปริมาณต่อวัน|Daily Demand/i).fill('2200');
	await page.getByRole('button', { name: /บันทึก|Save/i }).click();

	await expect(page.getByRole('heading', { name: 'เกณฑ์มาตรฐานโภชนาการ' })).toBeVisible();
	await expect(page.getByText('2,200')).toBeVisible();
	await expect(page.getByText('2,100')).not.toBeVisible();
});

test('TC-E2E-05: deactivates a Food Sphere Standard', async ({ page }) => {
	await injectSession(page, SA, sessions[SA.name]);
	await mockSopApi(page, {
		spheres: [
			{
				_id: 'food_sphere_standard:ALL:FOOD_ENERGY',
				type: 'food_sphere_standard',
				target_segment: 'ALL',
				req_group_id: 'FOOD_ENERGY',
				daily_demand: 2100,
				standard_uom: 'kcal',
				effective_date: '2026-07-16',
				source: 'SPHERE_BASELINE'
			}
		]
	});
	await page.goto(`${BASE}${SOP_PATH}`);
	await page.getByRole('button', { name: /พารามิเตอร์อ้างอิงอาหาร/i }).click();

	await page.getByRole('button', { name: 'ปิดใช้งาน FOOD_ENERGY' }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'ยืนยันปิดใช้งาน' }).click();

	await expect(page.getByRole('row').filter({ hasText: 'FOOD_ENERGY' })).toContainText('ปิดใช้งาน');
	await expect(page.getByRole('button', { name: 'เปิดใช้งาน FOOD_ENERGY' })).toBeVisible();
});

test('TC-E2E-06: creates Replenishment Policy and shows reactive Standard Reorder Days', async ({
	page
}) => {
	await injectSession(page, SA, sessions[SA.name]);
	await mockSopApi(page, {
		reqGroups: [
			{
				_id: 'requirement_group:FOOD_ENERGY',
				type: 'requirement_group',
				name: 'พลังงานอาหาร',
				standard_uom: 'kcal',
				source: 'SPHERE_BASELINE'
			}
		]
	});
	await page.goto(`${BASE}${SOP_PATH}`);

	await page.getByRole('button', { name: /นโยบายการเติมสต็อก/i }).click();
	await page.getByRole('button', { name: /เพิ่มนโยบาย|เพิ่ม|Add/i }).click();
	await expect(page.getByRole('heading', { name: 'บันทึกนโยบายการเติมสต็อกใหม่' })).toBeVisible();

	await selectOption(page, /กลุ่มสำหรับการคำนวณ/, /พลังงานอาหาร \(FOOD_ENERGY\)/);
	await page.getByLabel(/ระยะเวลารอคอย|Lead Time/i).fill('2');
	await page.getByLabel(/รอบการสั่งซื้อ|Review Period/i).fill('3');
	await page.getByLabel(/วันสำรอง|Safety Days/i).fill('2');

	// Reactive Reorder Days: 2+3+2 = 7 — must show automatically
	await expect(page.getByTestId('standard-reorder-days')).toHaveText('7');

	await page.getByLabel(/วันคงคลังขั้นต่ำ|Min DoC/i).fill('2');
	await page.getByLabel(/วันคงคลังสูงสุด|Max DoC/i).fill('30');
	await page.getByRole('button', { name: /บันทึก|Save/i }).click();

	await expect(page.getByRole('heading', { name: 'นโยบายการเติมสต็อก' })).toBeVisible();
	await expect(page.getByRole('row').filter({ hasText: 'FOOD_ENERGY' })).toBeVisible();
});

test('TC-E2E-07: blocks submit when min_doc_days >= Standard Reorder Days', async ({ page }) => {
	await injectSession(page, SA, sessions[SA.name]);
	const { policies } = await mockSopApi(page, {
		reqGroups: [
			{
				_id: 'requirement_group:FOOD_ENERGY',
				type: 'requirement_group',
				name: 'พลังงานอาหาร',
				standard_uom: 'kcal',
				source: 'SPHERE_BASELINE'
			}
		]
	});
	await page.goto(`${BASE}${SOP_PATH}`);

	await page.getByRole('button', { name: /นโยบายการเติมสต็อก/i }).click();
	await page.getByRole('button', { name: /เพิ่มนโยบาย|เพิ่ม|Add/i }).click();
	await expect(page.getByRole('heading', { name: 'บันทึกนโยบายการเติมสต็อกใหม่' })).toBeVisible();

	await selectOption(page, /กลุ่มสำหรับการคำนวณ/, /พลังงานอาหาร \(FOOD_ENERGY\)/);
	await page.getByLabel(/ระยะเวลารอคอย|Lead Time/i).fill('2');
	await page.getByLabel(/รอบการสั่งซื้อ|Review Period/i).fill('3');
	await page.getByLabel(/วันสำรอง|Safety Days/i).fill('2'); // Reorder Days = 7
	await page.getByLabel(/วันคงคลังขั้นต่ำ|Min DoC/i).fill('7'); // 7 >= 7 -> Invariant 9 violation
	await page.getByLabel(/วันคงคลังสูงสุด|Max DoC/i).fill('30');
	await page.getByRole('button', { name: /บันทึก|Save/i }).click();

	// Inline form remains visible (not submitted) and the validation error is displayed.
	await expect(page.getByRole('heading', { name: 'บันทึกนโยบายการเติมสต็อกใหม่' })).toBeVisible();
	await expect(
		page.getByText(/Min DoC \(7\) ต้องน้อยกว่า Standard Reorder Days \(7\)/)
	).toBeVisible();
	expect(policies).toHaveLength(0);
});

for (const status of FOOD_SPHERE_STATUSES) {
	test(`TC-E2E-08: shows the "${status}" badge on matching supply rows`, async ({ page }) => {
		await openFoodSphereAnalysis(page);

		const card = page
			.getByRole('region', { name: 'สรุปสถานะเสบียง' })
			.getByRole('button', { name: new RegExp(`^${status}`) });
		await expect(card).toContainText(status);
		const cardText = (await card.innerText()).replace(/\s+/g, ' ');
		const cardCountMatch = cardText.match(new RegExp(`${status} (\\d+)`));
		expect(cardCountMatch, `read count from "${status}" status card`).not.toBeNull();
		const count = Number(cardCountMatch![1]);

		await card.click();
		await expect(card).toHaveAttribute('aria-pressed', 'true');
		await expect
			.poll(async () => {
				const text = await page
					.locator('p', { hasText: /กำลังแสดง/ })
					.first()
					.innerText();
				return Number(text.replace(/\s+/g, ' ').match(/กำลังแสดง (\d+) รายการ/)?.[1]);
			})
			.toBe(count);
		expect(count).toBe(1);

		await page.getByRole('button', { name: 'ขยายทั้งหมด' }).click();
		const badges = page.locator('[data-testid^="doc-badge-"]:visible');
		await expect(badges).toHaveCount(count);
		for (const badgeText of await badges.allInnerTexts()) {
			expect(badgeText, `visible badge in "${status}" filter`).toContain(status);
		}
	});
}
