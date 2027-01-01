import { test, expect, type Page } from '@playwright/test';
import { createCouchUser, deleteCouchUser, seedSecurityQuestion, SA_ROLES } from './helpers/couch';

const RUN_ID = Date.now().toString(36);
const VALID = {
	username: `login_test_${RUN_ID}`,
	password: 'Password1!',
	roles: SA_ROLES,
	display_name: 'Login Test User'
};
const INVALID = { username: 'wrong', password: 'wrongpass' };

test.describe('Login', () => {
	test.beforeAll(async () => {
		await createCouchUser({
			name: VALID.username,
			password: VALID.password,
			roles: VALID.roles,
			display_name: VALID.display_name
		});
		// Without this the fresh user hits the first-login gate (/force-setup) instead of /portal.
		await seedSecurityQuestion(VALID.username);
	});

	test.afterAll(async () => {
		await deleteCouchUser(VALID.username);
	});

	test('shows login form', async ({ page }) => {
		await page.goto('/login');
		await expect(page.getByLabel('Username')).toBeVisible();
		await expect(page.getByLabel('Password')).toBeVisible();
		await expect(page.getByRole('button', { name: 'Login' })).toBeVisible();
	});

	/** Bypass reCAPTCHA Enterprise when PUBLIC_RECAPTCHA_SITE_KEY is set. */
	async function mockLoginCaptcha(page: Page) {
		await page.addInitScript(() => {
			(window as Window & { __captchaToken?: string }).__captchaToken = 'e2e-captcha-token';
		});
		await page.route('**/api/v1/auth/captcha/verify', async (route) => {
			if (route.request().method() === 'POST') {
				await route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify({ ok: true })
				});
				return;
			}
			await route.continue();
		});
	}

	test('redirects to /portal on valid credentials', async ({ page }) => {
		await mockLoginCaptcha(page);
		await page.goto('/login');
		await page.getByLabel('Username').fill(VALID.username);
		await page.getByLabel('Password').fill(VALID.password);
		await page.getByRole('button', { name: 'Login' }).click();

		await page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 8000 });
		await expect(page).toHaveURL('/portal');
	});

	test('shows an inline Thai alert on invalid credentials', async ({ page }) => {
		await mockLoginCaptcha(page);
		await page.goto('/login');
		await page.getByLabel('Username').fill(INVALID.username);
		await page.getByLabel('Password').fill(INVALID.password);
		await page.getByRole('button', { name: 'Login' }).click();

		// CouchDB's English "Name or password is incorrect." is mapped to Thai, shown under the form.
		const alert = page.getByRole('alert').filter({ hasText: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' });
		await expect(alert).toBeVisible({ timeout: 5000 });
	});
});
