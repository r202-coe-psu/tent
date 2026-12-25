/**
 * One-time item tab — supply `?tab=one-time` ("วิเคราะห์สิ่งของ"), CR-281 part B (#1550).
 *
 * Read-only against the real stack: it opens SH001's tab and never saves anything. It checks what
 * the browser asks CouchDB for, so it needs view manifest v15 or later on SH001.
 *
 * Covers:
 *   - "อยู่ที่จุดแจก" comes from one `/queries` request and "รับแล้ว" from item × person keys
 *   - no response carries a full `distribution_log` or `evacuee` document
 *   - a missing view shows the error and a toast, never 0 people or an empty table
 *
 * Data safety: the suite writes one throwaway `_users` account and deletes it.
 */
import { test, expect, type Page } from '@playwright/test';
import {
	couchLogin,
	createCouchUser,
	deleteCouchUser,
	seedSecurityQuestion,
	type TestUser
} from './helpers/couch';
import { CAN_WRITE, LOCAL_RUN_ID as RUN_ID, READ_ONLY_REASON } from './helpers/e2e-env';
import { clearSession, injectSession, routeBrowserCouchThroughApp } from './helpers/login';
import { expectHealthy, watchPage } from './helpers/pre-register';
import { pinActiveShelter } from './helpers/staff-ui';

const SHELTER = 'SH001';
const PAGE_PATH = '/back-office/supply?tab=one-time';
const RECIPIENT_VIEW = '/_design/app/_view/distribution_log_by_item_recipient';
const LOAD_ERROR = 'โหลดข้อมูลของแจกครั้งเดียวไม่สำเร็จ';
const MAX_PAIRS = 1000;

const WAREHOUSE: TestUser = {
	name: `otd_wh_${RUN_ID}`,
	password: 'Password1!',
	roles: [`shelter:${SHELTER}`, 'warehouse_staff'],
	display_name: 'E2E OneTime Warehouse'
};
let session = '';

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
	if (!CAN_WRITE) return;
	await createCouchUser(WAREHOUSE);
	await seedSecurityQuestion(WAREHOUSE.name);
	session = await couchLogin(WAREHOUSE.name, WAREHOUSE.password);
});
test.afterAll(async () => {
	if (CAN_WRITE) await deleteCouchUser(WAREHOUSE.name);
});
test.beforeEach(() => {
	test.skip(!CAN_WRITE, READ_ONLY_REASON);
});
test.afterEach(async ({ page }) => {
	await clearSession(page);
});

async function signIn(page: Page): Promise<void> {
	await routeBrowserCouchThroughApp(page);
	await injectSession(page, WAREHOUSE, session);
	await pinActiveShelter(page, SHELTER);
}

const summary = (page: Page) => page.getByRole('region', { name: 'สรุปความพร้อมแจกจ่าย' });

test.describe('One-time item tab (#1550)', { tag: ['@back-office', '@supply'] }, () => {
	test('reads totals and recipients from views, never whole documents', async ({ page }) => {
		const health = watchPage(page);
		await signIn(page);

		const reads: { path: string; body: string | null; answer: Promise<string> }[] = [];
		page.on('response', (res) => {
			const url = new URL(res.url());
			if (!url.pathname.includes(`/shelter_${SHELTER.toLowerCase()}/`)) return;
			// The live feed stays open and is not a read of this tab.
			if (url.pathname.endsWith('/_changes')) return;
			reads.push({
				path: url.pathname,
				body: res.request().postData(),
				answer: res.text().catch(() => '')
			});
		});

		await page.goto(PAGE_PATH);
		await expect(page.locator('tbody tr').first()).toBeVisible({ timeout: 30_000 });
		await expect(summary(page)).toContainText('คนทั้งหมด');

		const totals = reads.filter((read) => read.path.endsWith(`${RECIPIENT_VIEW}/queries`));
		expect(totals).toHaveLength(1);
		for (const query of JSON.parse(totals[0].body!).queries) expect(query.group_level).toBe(1);

		for (const read of reads.filter(({ path }) => path.endsWith(RECIPIENT_VIEW))) {
			const { keys, group } = JSON.parse(read.body!);
			expect(group).toBe(true);
			expect(keys.length).toBeLessThanOrEqual(MAX_PAIRS);
			const asked = new Set(keys.map((key: unknown) => JSON.stringify(key)));
			for (const row of JSON.parse(await read.answer).rows) {
				expect(asked.has(JSON.stringify(row.key))).toBe(true);
			}
		}

		for (const read of reads) {
			expect(await read.answer, read.path).not.toMatch(
				/"type":\s*"(distribution_log|evacuee)"|"override_reason"|"allergen_conflicts"/
			);
		}
		expectHealthy(health);
	});

	for (const [name, view] of [
		['the hand-out view', /_view\/distribution_log_by_item_recipient(\/queries)?$/],
		['the occupancy view', /_view\/occupancy$/]
	] as const) {
		test(`shows an error, not 0, when ${name} is missing`, async ({ page }) => {
			await signIn(page);
			await page.route(
				(url) => view.test(url.pathname),
				(route) =>
					route.fulfill({
						status: 404,
						contentType: 'application/json',
						headers: {
							'access-control-allow-origin': new URL(page.url()).origin,
							'access-control-allow-credentials': 'true'
						},
						body: JSON.stringify({ error: 'not_found', reason: 'missing_named_view' })
					})
			);
			await page.goto(PAGE_PATH);
			await expect(page.getByRole('alert').filter({ hasText: LOAD_ERROR })).toBeVisible({
				timeout: 30_000
			});
			await expect(page.locator('[data-sonner-toast]').filter({ hasText: LOAD_ERROR })).toHaveCount(
				1
			);
			await expect(page.locator('tbody tr')).toHaveCount(0);
			await expect(summary(page)).not.toContainText(/(^|\s)0\s*คนทั้งหมด/);
		});
	}
});
