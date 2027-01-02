import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import {
	couchLogin,
	createCouchUser,
	deleteCouchUser,
	seedSecurityQuestion,
	type TestUser
} from './helpers/couch';
import { CAN_WRITE, READ_ONLY_REASON } from './helpers/e2e-env';
import { injectSession, routeBrowserCouchThroughApp } from './helpers/login';

/**
 * What the staff app shows at a shelter's own server (edge), where the work of central is not
 * offered (FR-29). The server under test is a central one: only its answer to `GET /api/v1/modules`
 * is replaced. That an edge also refuses the requests is in `central-only.test.ts`.
 */

const TAGS = { tag: ['@critical'] };
const STATUS = JSON.parse(
	readFileSync(new URL('../../backend/tests/fixtures/module_status.json', import.meta.url), 'utf8')
) as Record<'central' | 'edge', unknown>;

const USER: TestUser = {
	name: `edge_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 6)}`,
	password: 'Password1!',
	roles: ['shelter:SH001', 'SH001:shelter_manager'],
	display_name: 'Edge deployment E2E'
};

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const transferTab = (page: Page) => page.getByRole('button', { name: /^โอนย้าย/ });

test.describe('Staff app by deployment', TAGS, () => {
	let session = '';

	test.beforeAll(async () => {
		test.skip(!CAN_WRITE, READ_ONLY_REASON);
		await createCouchUser(USER);
		await seedSecurityQuestion(USER.name);
		session = await couchLogin(USER.name, USER.password);
	});

	test.afterAll(async () => {
		if (CAN_WRITE) await deleteCouchUser(USER.name);
	});

	async function open(page: Page, profile: 'central' | 'edge') {
		await routeBrowserCouchThroughApp(page);
		await page.route('**/api/v1/modules', (route) => route.fulfill({ json: STATUS[profile] }));
		await injectSession(page, USER, session);
	}

	test('central: transfers and referrals are there', async ({ page }) => {
		await open(page, 'central');
		await page.goto('/back-office/supply?tab=transfer');
		await expect(transferTab(page)).toHaveAttribute('aria-current', 'page', { timeout: 15_000 });
		await page.goto('/back-office/referrals');
		await expect(heading(page, 'ระบบส่งต่อผู้เข้าพัก')).toBeVisible({ timeout: 15_000 });
		await expect(heading(page, 'ไม่เปิดใช้ที่เครื่องนี้')).toHaveCount(0);
	});

	test('edge: the stock page works without transfers', async ({ page }) => {
		const transferRequests: string[] = [];
		page.on('request', (request) => {
			if (request.url().includes('/api/back-office/transfer')) transferRequests.push(request.url());
		});
		await open(page, 'edge');
		await page.goto('/back-office/supply?tab=transfer');

		await expect(heading(page, 'คลังของศูนย์')).toBeVisible({ timeout: 15_000 });
		await expect(page.getByRole('button', { name: 'สต็อก', exact: true })).toHaveAttribute(
			'aria-current',
			'page'
		);
		await expect(transferTab(page)).toHaveCount(0);
		expect(transferRequests).toEqual([]);
	});

	test('edge: a page of central says it is not offered here', async ({ page }) => {
		await open(page, 'edge');
		await page.goto('/back-office/referrals');
		await expect(heading(page, 'ไม่เปิดใช้ที่เครื่องนี้')).toBeVisible({ timeout: 15_000 });
	});
});
