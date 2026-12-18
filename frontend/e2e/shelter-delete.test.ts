/**
 * CR-277 — system admin deletes a shelter: soft delete → deleted page → restore, then hard delete
 * (the button stays disabled until the shelter code is typed) leaves only a registry tombstone.
 *
 * Live, writes: runs locally or on staging with `ALLOW_REMOTE_WRITES=true`. Teardown removes the
 * tombstone / shelter with `teardownShelter` (zero-leak).
 */
import { test, expect, type Page } from '@playwright/test';
import { bootstrapAdminSession, couchReq } from './helpers/couch';
import { CAN_WRITE, LOCAL_RUN_ID as RUN_ID, READ_ONLY_REASON } from './helpers/e2e-env';
import { injectSession, routeBrowserCouchThroughApp } from './helpers/login';
import { recordCreatedShelter, teardownShelter } from './helpers/public-cleanup';

const LEDGER_SUITE = 'shelter-delete';
const SHELTER_NAME = `E2E ศูนย์ทดสอบลบ ${RUN_ID}`;

test.describe.configure({ mode: 'serial' });

let shelterCode: string | undefined;

test.afterAll(async () => {
	test.setTimeout(120_000);
	if (shelterCode) {
		await teardownShelter(shelterCode);
		shelterCode = undefined;
	}
});

async function signInAsAdmin(page: Page): Promise<string> {
	const admin = await bootstrapAdminSession();
	await routeBrowserCouchThroughApp(page);
	await injectSession(page, admin.user, admin.cookie);
	return admin.cookie;
}

/** An empty shelter, made through the BFF: this suite is about deleting, not the create form. */
async function createEmptyShelter(page: Page, cookie: string): Promise<string> {
	const res = await page.request.post('/api/back-office/shelter', {
		headers: { cookie: `AuthSession=${cookie}` },
		data: {
			name: SHELTER_NAME,
			site_kind: 'evacuation_center',
			operation_status: 'active',
			capacity: 20,
			facilities: {},
			common_areas: {},
			utilities: {},
			risk: {},
			zones: [{ code: 'Z1', name: 'โซนปกติ', capacity: 20, is_default: true }]
		}
	});
	expect(res.status(), await res.text()).toBe(200);
	return ((await res.json()) as { code: string }).code;
}

async function registryDoc(code: string): Promise<Record<string, unknown> | undefined> {
	const res = await couchReq(
		'GET',
		`/registry/_design/app/_view/by_code?key=${encodeURIComponent(JSON.stringify(code))}&include_docs=true`
	);
	return (res.data as { rows?: { doc?: Record<string, unknown> }[] })?.rows?.[0]?.doc;
}

async function softDelete(page: Page, code: string) {
	await page.goto(`/system-management/shelters/edit/${code}`);
	await page.getByTestId('soft-delete-shelter').click();
	await page.getByTestId('confirm-soft-delete').click();
	await expect(page).toHaveURL(/\/system-management\/shelters$/, { timeout: 30_000 });
}

test.describe(
	'CR-277 shelter soft delete, restore and hard delete',
	{ tag: ['@system-admin'] },
	() => {
		test.beforeEach(() => {
			test.skip(!CAN_WRITE, READ_ONLY_REASON);
		});

		test('SA soft deletes an empty shelter, finds it on the deleted page and restores it', async ({
			page
		}) => {
			test.setTimeout(180_000);
			const cookie = await signInAsAdmin(page);
			shelterCode = await createEmptyShelter(page, cookie);
			recordCreatedShelter(shelterCode, LEDGER_SUITE);
			const code = shelterCode;

			await softDelete(page, code);
			await page.getByPlaceholder('ค้นหาชื่อ, รหัส, ชุมชน, จังหวัด, อำเภอ...').fill(code);
			await expect(page.getByText(SHELTER_NAME)).toHaveCount(0);

			await page.goto('/system-management/shelters/deleted');
			await expect(page.getByText(SHELTER_NAME)).toBeVisible({ timeout: 30_000 });
			await page
				.getByRole('row', { name: new RegExp(code) })
				.getByRole('button', { name: 'กู้คืน' })
				.click();
			await page.getByTestId('confirm-restore').click();
			await expect(page.getByText(`กู้คืนศูนย์ ${SHELTER_NAME} แล้ว`)).toBeVisible({
				timeout: 30_000
			});
			await expect(page.getByText(SHELTER_NAME)).toHaveCount(0);

			await page.goto('/system-management/shelters');
			await page.getByPlaceholder('ค้นหาชื่อ, รหัส, ชุมชน, จังหวัด, อำเภอ...').fill(code);
			await expect(page.getByText(SHELTER_NAME).first()).toBeVisible({ timeout: 30_000 });
		});

		test('hard delete needs the typed code and leaves only a tombstone', async ({ page }) => {
			test.setTimeout(180_000);
			expect(shelterCode).toBeTruthy();
			const code = shelterCode!;
			await signInAsAdmin(page);
			await softDelete(page, code);

			await page.goto('/system-management/shelters/deleted');
			await page.getByTestId(`hard-delete-${code}`).click();
			const confirm = page.getByTestId('confirm-hard-delete');
			await expect(page.getByText('กู้คืนไม่ได้')).toBeVisible();
			await expect(confirm).toBeDisabled();
			await page.getByTestId('hard-delete-confirm-input').fill(code.slice(0, -1));
			await expect(confirm).toBeDisabled();
			await page.getByTestId('hard-delete-confirm-input').fill(code.toLowerCase());
			await expect(confirm).toBeEnabled();
			await confirm.click();

			await expect(page.getByText(`ลบศูนย์ ${SHELTER_NAME} ถาวรแล้ว`)).toBeVisible({
				timeout: 60_000
			});
			await expect(page.getByText(SHELTER_NAME)).toHaveCount(0);

			expect((await couchReq('GET', `/shelter_${code.toLowerCase()}`)).status).toBe(404);
			const tombstone = await registryDoc(code);
			expect(tombstone).toMatchObject({ code, name: SHELTER_NAME });
			expect(tombstone?.hard_deleted_at).toBeTruthy();
			expect(tombstone).not.toHaveProperty('zones');
			expect(tombstone).not.toHaveProperty('operation_status');
		});
	}
);
