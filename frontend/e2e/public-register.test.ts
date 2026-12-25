import { test, expect, type Page } from '@playwright/test';
import { acceptFullConsent } from './helpers/consent';
import { leaveWizardSubpage } from './helpers/pre-register';

const SHELTERS = {
	shelters: [
		{
			code: 'SH001',
			name: 'ศูนย์พักพิง เทศบาลนครหาดใหญ่',
			status: 'open',
			capacity: 200,
			accepts_pre_registration: true,
			province: 'สงขลา',
			district: 'หาดใหญ่',
			subdistrict: 'หาดใหญ่',
			vulnerable_groups: ['vg_elderly', 'vg_bedridden'],
			pet_policy: 'conditional'
		},
		{
			code: 'SH002',
			name: 'ศูนย์พักพิง โรงเรียนวัดโคกสมานคุณ',
			status: 'closed',
			capacity: 100,
			accepts_pre_registration: false,
			province: 'สงขลา',
			vulnerable_groups: [],
			pet_policy: 'no_pets'
		}
	],
	count: 2,
	as_of: '2026-08-21T03:00:00.000Z'
};

const GROUPS = {
	groups: [
		{ code: 'vg_elderly', label_th: 'ผู้สูงอายุ', label_en: 'Elderly' },
		{ code: 'vg_bedridden', label_th: 'ผู้ป่วยติดเตียง', label_en: 'Bedridden' }
	]
};

const BOOKING_CODE = '01JABCDEFGHJKMNPQRSTVWXYZ0';

const TICKET = {
	success: true,
	code: BOOKING_CODE,
	shelter_code: 'SH001',
	shelter_name: 'ศูนย์พักพิง เทศบาลนครหาดใหญ่',
	first_name: 'สมชาย',
	member_count: 1,
	pet_count: 0,
	status: 'pre_registered',
	// Recent, so the 30-day on-device expiry (#1516) does not drop it.
	booked_at: new Date().toISOString()
};

const LOCATIONS = {
	provinces: { provinces: ['สงขลา', 'ปัตตานี'] },
	districts: { districts: ['หาดใหญ่', 'เมืองสงขลา'] },
	subdistricts: { subdistricts: [{ subdistrict: 'คอหงส์', zipcode: 90110 }] }
};

async function mockReferenceData(page: Page) {
	await page.route('**/api/public/v1/registrations/check-duplicate', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({ success: true, duplicate: false, field: null })
		})
	);
	await page.route('**/api/public/v1/shelters**', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(SHELTERS)
		})
	);
	await page.route('**/api/public/v1/config/vulnerable-groups', (route) =>
		route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(GROUPS) })
	);
	await page.route('**/api/public/v1/config/shelter-policy**', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({
				code: 'SH001',
				feature_flags: { allow_pets: true, allow_assets: true, allow_vehicles: true },
				admission_policy: { pet_policy: { policy: 'conditional' } },
				luggage_policy: { limitation: 'limited' },
				parking_policy: { availability: 'available' }
			})
		})
	);
	await page.route('**/api/public/v1/config/locations**', (route) => {
		const params = new URL(route.request().url()).searchParams;
		const body = params.get('district')
			? LOCATIONS.subdistricts
			: params.get('province')
				? LOCATIONS.districts
				: LOCATIONS.provinces;
		return route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(body)
		});
	});
	// Unified form address cascade uses staff thailand-location BFF (not public config/locations).
	await page.route('**/api/v1/thailand-location/provinces**', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(['สงขลา', 'ปัตตานี'])
		})
	);
	await page.route('**/api/v1/thailand-location/districts**', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(['หาดใหญ่', 'เมืองสงขลา'])
		})
	);
	await page.route('**/api/v1/thailand-location/subdistricts**', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify([{ subdistrict: 'คอหงส์', zipcode: 90110 }])
		})
	);
}

const next = async (page: Page) => {
	await leaveWizardSubpage(page);
	await page.getByRole('button', { name: 'ถัดไป', exact: true }).click();
};

async function expectStep(page: Page, title: string) {
	await expect(
		page.getByTestId('registration-wizard').getByRole('heading', { name: title, level: 2 })
	).toBeVisible({ timeout: 15_000 });
}

async function selectShelter(page: Page, optionLabel: string | RegExp) {
	if (optionLabel instanceof RegExp && optionLabel.test('ไม่ระบุศูนย์')) {
		await page.getByRole('radio', { name: /^ไม่ระบุศูนย์/ }).click();
		return;
	}
	await page.getByRole('radio', { name: /^ระบุศูนย์ที่ต้องการ/ }).click();
	await page.getByRole('combobox', { name: 'ค้นหาศูนย์พักพิง' }).fill('เทศบาล');
	await page.getByRole('option', { name: optionLabel }).click();
	await expect(page.getByTestId('shelter-picked')).toBeVisible();
}

/** Fill domicile via HouseholdAddressFields (SearchSelect triggers use id, not name). */
async function fillAddress(page: Page) {
	await page.locator('#address-no').fill('123/45');
	for (const [id, option] of [
		['province', 'สงขลา'],
		['district', 'หาดใหญ่'],
		['subdistrict', 'คอหงส์']
	] as const) {
		await page.locator(`#${id}`).click();
		await page.getByRole('button', { name: option, exact: true }).click();
	}
}

async function fillPrimaryMember(
	page: Page,
	opts: { firstName: string; lastName: string; phone: string; gender?: 'male' | 'female' }
) {
	const gender = opts.gender ?? 'male';
	await page.locator('#member-0-first-name').fill(opts.firstName);
	await page.locator('#member-0-last-name').fill(opts.lastName);
	await page.locator(`label[for="member-0-gender-${gender}"]`).click();
	await expect(page.locator(`#member-0-gender-${gender}`)).toBeChecked();
	await page.locator('#member-0-phone').fill(opts.phone);
}

const SOMCHAI = { firstName: 'สมชาย', lastName: 'ใจดี', phone: '0812345678' };

async function walkToReview(
	page: Page,
	hooks: { members?: () => Promise<void>; pets?: () => Promise<void> } = {}
) {
	await next(page);
	await expectStep(page, 'ผู้ติดต่อหลัก');
	await fillPrimaryMember(page, SOMCHAI);
	await next(page);
	await expectStep(page, 'ที่อยู่เดิม');
	await fillAddress(page);
	await next(page);
	await expectStep(page, 'สมาชิก');
	await hooks.members?.();
	await next(page);
	await expectStep(page, 'สัตว์เลี้ยง');
	await hooks.pets?.();
	await next(page);
	await expectStep(page, 'ตรวจสอบและยืนยัน');
}

const submit = (page: Page) =>
	page.getByTestId('wizard-footer').getByRole('button', { name: 'ยืนยันการลงทะเบียน' }).click();

/** Open the booking page and wait for the shelter step. */
async function openBooking(page: Page) {
	const pageErrors: string[] = [];
	page.on('pageerror', (err) => {
		pageErrors.push(err.message);
	});

	await page.goto('/');
	await page.evaluate(() => {
		(window as Window & { __captchaToken?: string }).__captchaToken = 'e2e-captcha-token';
	});
	await page
		.getByRole('link', { name: /ลงทะเบียน/ })
		.first()
		.click();
	await page.waitForURL('**/pre-register');
	await expectStep(page, 'ศูนย์พักพิง');
	expect(pageErrors, `uncaught page errors:\n${pageErrors.join('\n')}`).toEqual([]);
	return page;
}

test.describe(
	'Public shelter booking (T-71 / CR-070)',
	{ tag: ['@pre-register', '@regression'] },
	() => {
		test('Next on the primary contact step jumps straight to the missing phone', async ({
			page
		}) => {
			await mockReferenceData(page);
			let posted = false;
			await page.route('**/api/public/v1/registrations', (route) => {
				posted = true;
				return route.abort();
			});

			await openBooking(page);
			await selectShelter(page, /ไม่ระบุศูนย์/);
			await next(page);
			await page.locator('#member-0-first-name').fill('สมชาย');
			await page.locator('#member-0-last-name').fill('ใจดี');
			await page.locator('#member-0-gender-male').click({ force: true });
			await next(page);

			await expect(page.locator('#member-0-phone')).toBeFocused();
			await expect(page.locator('#member-0-phone')).toBeInViewport();
			await expect(page.getByTestId('wizard-step-alert')).toBeVisible();
			expect(posted).toBe(false);
		});

		test('books a solo stay from the landing page and shows the QR ticket', async ({ page }) => {
			await mockReferenceData(page);

			let submitted: Record<string, unknown> | null = null;
			await page.route('**/api/public/v1/registrations', async (route) => {
				submitted = route.request().postDataJSON();
				await route.fulfill({
					status: 201,
					contentType: 'application/json',
					body: JSON.stringify(TICKET)
				});
			});

			await openBooking(page);

			await page.getByRole('radio', { name: /^ระบุศูนย์ที่ต้องการ/ }).click();
			await page.getByRole('combobox', { name: 'ค้นหาศูนย์พักพิง' }).fill('ศูนย์พักพิง');
			await expect(page.getByRole('option')).toHaveCount(1);
			await page.getByRole('option', { name: /เทศบาลนครหาดใหญ่/ }).click();

			await next(page);
			await fillPrimaryMember(page, SOMCHAI);
			// Public head must enter phone — no「ไม่มีเบอร์」checkbox.
			await expect(page.locator('#member-0-no-phone')).toHaveCount(0);
			await next(page);
			await fillAddress(page);
			await next(page);
			await next(page);
			await next(page);
			await expectStep(page, 'ตรวจสอบและยืนยัน');

			await acceptFullConsent(page);
			await submit(page);

			await expect(page.getByAltText('QR สำหรับยืนยันตัวตนที่ประตูศูนย์')).toBeVisible();
			await expect(page.getByText('สมชาย ใจดี', { exact: true })).toBeVisible();

			// Printing the page puts the slip, with its lines under the QR, on one sheet.
			await page.emulateMedia({ media: 'print' });
			const sheets = (await page.pdf({ format: 'A4' }))
				.toString('latin1')
				.match(/\/Type \/Page\b/g);
			expect(sheets).toHaveLength(1);
			await page.emulateMedia({ media: 'screen' });

			// The slip on screen has the name; the copy kept on the device does not (#1516 C-FR-1).
			const stored = await page.evaluate(() =>
				localStorage.getItem('smartshelter_public_booking_tickets')
			);
			expect(stored).toContain(BOOKING_CODE);
			expect(stored).not.toContain('สมชาย');

			expect(submitted).toMatchObject({
				shelter_code: 'SH001',
				members: [{ first_name: 'สมชาย', last_name: 'ใจดี', gender: 'male', phone: '0812345678' }],
				household: {
					address_no: '123/45',
					province: 'สงขลา',
					district: 'หาดใหญ่',
					subdistrict: 'คอหงส์',
					postal_code: '90110'
				}
			});
		});

		test('restores draft and step after reload and clears draft on submit (#358)', async ({
			page
		}) => {
			await mockReferenceData(page);

			await page.route('**/api/public/v1/registrations', async (route) => {
				await route.fulfill({
					status: 201,
					contentType: 'application/json',
					body: JSON.stringify(TICKET)
				});
			});

			await openBooking(page);
			await selectShelter(page, /เทศบาลนครหาดใหญ่/);
			await next(page);
			await fillPrimaryMember(page, SOMCHAI);
			await next(page);
			await expectStep(page, 'ที่อยู่เดิม');
			await fillAddress(page);

			const readDraft = () =>
				page.evaluate(() => sessionStorage.getItem('tent.registrationDraft:public-pre-register'));
			await expect.poll(readDraft, { timeout: 5000 }).toContain('"step":"address"');
			const draft = await readDraft();
			await page.addInitScript((saved) => {
				if (saved && !sessionStorage.getItem('e2e-draft-restored')) {
					sessionStorage.setItem('tent.registrationDraft:public-pre-register', saved);
					sessionStorage.setItem('e2e-draft-restored', '1');
				}
			}, draft);

			await page.reload();
			await page.evaluate(() => {
				(window as Window & { __captchaToken?: string }).__captchaToken = 'e2e-captcha-token';
			});

			await expect(page.getByText(/กู้ข้อมูลที่กรอกไว้ให้แล้ว/)).toBeVisible();
			await expectStep(page, 'ที่อยู่เดิม');
			await expect(page.locator('#address-no')).toHaveValue('123/45');
			await page.getByRole('button', { name: 'ย้อนกลับ', exact: true }).click();
			await expectStep(page, 'ผู้ติดต่อหลัก');
			await expect(page.locator('#member-0-first-name')).toHaveValue('สมชาย');
			await expect(page.locator('#member-0-last-name')).toHaveValue('ใจดี');
			await expect(page.locator('#member-0-phone')).toHaveValue('0812345678');

			await next(page);
			await next(page);
			await next(page);
			await next(page);
			await expectStep(page, 'ตรวจสอบและยืนยัน');
			await acceptFullConsent(page);
			await submit(page);

			await expect(page.getByAltText('QR สำหรับยืนยันตัวตนที่ประตูศูนย์')).toBeVisible();
			const draftAfter = await page.evaluate(() =>
				sessionStorage.getItem('tent.registrationDraft:public-pre-register')
			);
			expect(draftAfter).toBeNull();
		});

		test('adds family members and tags CR-112 vulnerable groups', async ({ page }) => {
			await mockReferenceData(page);

			let submitted: Record<string, unknown> | null = null;
			await page.route('**/api/public/v1/registrations', async (route) => {
				submitted = route.request().postDataJSON();
				await route.fulfill({
					status: 201,
					contentType: 'application/json',
					body: JSON.stringify({ ...TICKET, member_count: 2 })
				});
			});

			await openBooking(page);
			await selectShelter(page, /เทศบาลนครหาดใหญ่/);
			await walkToReview(page, {
				members: async () => {
					await page.getByTestId('wizard-member-row').first().click();
					const head = page.locator('#unified-member-0');
					await expect(head.getByText('ผู้ป่วยติดเตียง')).toBeVisible();
					await expect(head.getByText('ผู้สูงอายุช่วยเหลือตัวเองไม่ได้')).toBeVisible();
					await leaveWizardSubpage(page);

					await page.getByRole('button', { name: 'เพิ่มสมาชิก', exact: true }).click();
					const member2 = page.locator('#unified-member-1');
					await expect(member2).toBeVisible();
					await member2.locator('#member-1-first-name').fill('สมหญิง');
					await member2.locator('#member-1-last-name').fill('ใจดี');
					await page.locator('label[for="member-1-gender-female"]').click();
					await member2.locator('#member-1-no-phone').click();
					await member2.locator('#vg-1-elderly_dependent').click();
					await leaveWizardSubpage(page);
					await expect(page.getByTestId('wizard-member-row')).toHaveCount(2);
				}
			});

			await acceptFullConsent(page);
			await submit(page);
			await expect(page.getByAltText('QR สำหรับยืนยันตัวตนที่ประตูศูนย์')).toBeVisible();

			expect(submitted).toMatchObject({
				members: [
					{ first_name: 'สมชาย', last_name: 'ใจดี', gender: 'male' },
					{
						first_name: 'สมหญิง',
						last_name: 'ใจดี',
						gender: 'female',
						vulnerable_groups: ['elderly_dependent']
					}
				]
			});
		});

		test('hides public head no-phone and offers religion without อื่นๆ', async ({ page }) => {
			await mockReferenceData(page);
			await openBooking(page);
			await selectShelter(page, /เทศบาลนครหาดใหญ่/);
			await next(page);

			await expect(page.locator('#member-0-no-phone')).toHaveCount(0);
			await expect(page.locator('#member-0-gender-male')).toBeVisible();
			await expect(page.locator('#member-0-gender-female')).toBeVisible();

			await page
				.locator('#unified-member-0')
				.getByRole('button', { name: 'ศาสนา', exact: true })
				.click();
			await expect(page.getByRole('option', { name: 'พุทธ' })).toBeVisible();
			await expect(page.getByRole('option', { name: 'อิสลาม' })).toBeVisible();
			await expect(page.getByRole('option', { name: 'คริสต์' })).toBeVisible();
			await expect(page.getByRole('option', { name: 'ไม่ระบุ' })).toBeVisible();
			await expect(page.getByRole('option', { name: /^อื่นๆ$/ })).toHaveCount(0);
			await page.keyboard.press('Escape');
		});

		test('records pets when the shelter allows them', async ({ page }) => {
			await mockReferenceData(page);

			let submitted: Record<string, unknown> | null = null;
			await page.route('**/api/public/v1/registrations', async (route) => {
				submitted = route.request().postDataJSON();
				await route.fulfill({
					status: 201,
					contentType: 'application/json',
					body: JSON.stringify({ ...TICKET, pet_count: 1 })
				});
			});

			await openBooking(page);
			await selectShelter(page, /เทศบาลนครหาดใหญ่/);
			await walkToReview(page, {
				pets: async () => {
					await page.getByRole('radio', { name: 'มี', exact: true }).click();
					await page
						.locator('#unified-pets')
						.getByRole('button', { name: 'สุนัข', exact: true })
						.click();
					await page.getByPlaceholder('เช่น ถุงเงิน เจ้าส้ม บ๊อบบี้').fill('โกโก้');
					await page.getByPlaceholder(/มีโรคประจำตัว|สายพันธุ์/).fill('ชิวาว่า');
					await page.getByText('มีกรง สายจูง ตะกร้า').click();
				}
			});

			await page.getByLabel(/รับทราบและจะปฏิบัติตามกฎความปลอดภัยของศูนย์/).check();
			await acceptFullConsent(page);
			await submit(page);
			await expect(page.getByAltText('QR สำหรับยืนยันตัวตนที่ประตูศูนย์')).toBeVisible();

			const household = (submitted as Record<string, unknown> | null)?.household as {
				pets?: Array<Record<string, unknown>>;
			};
			expect(household?.pets?.[0]).toMatchObject({
				species: 'dog',
				has_cage: true
			});
			expect(String(household?.pets?.[0]?.notes ?? '')).toContain('โกโก้');
			expect(String(household?.pets?.[0]?.notes ?? '')).toContain('ชิวาว่า');
		});

		test('surfaces the server message when the shelter closed mid-flow', async ({ page }) => {
			await mockReferenceData(page);
			await page.route('**/api/public/v1/registrations', (route) =>
				route.fulfill({
					status: 409,
					contentType: 'application/json',
					body: JSON.stringify({ success: false, error: 'SHELTER_CLOSED' })
				})
			);

			await openBooking(page);
			await selectShelter(page, /เทศบาลนครหาดใหญ่/);
			await walkToReview(page);
			await acceptFullConsent(page);
			await submit(page);

			await expect(
				page.getByText(/ปิดรับผู้เข้าพัก|ศูนย์.*ปิด|ไม่สามารถ|ไม่สำเร็จ/i).first()
			).toBeVisible({
				timeout: 10_000
			});
		});

		test('the shelter detail CTA opens the form with that shelter preselected', async ({
			page
		}) => {
			await mockReferenceData(page);
			await page.route('**/api/public/v1/shelters/SH001', (route) =>
				route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify({ shelter: { ...SHELTERS.shelters[0], id: 'SH001' } })
				})
			);

			await page.goto('/shelters/SH001');
			await page.getByRole('link', { name: 'ลงทะเบียนล่วงหน้าที่ศูนย์นี้' }).first().click();
			await page.waitForURL('**/pre-register?shelter=SH001');

			const picked = page.getByTestId('shelter-picked');
			await expect(picked).toContainText('เทศบาลนครหาดใหญ่');
			await expect(picked.getByRole('button', { name: 'เปลี่ยนศูนย์พักพิง' })).toBeEnabled();
		});

		test('the hero search opens the family-search dialog when the query is empty', async ({
			page
		}) => {
			await mockReferenceData(page);
			await page.route('**/api/public/v1/occupants**', (route) =>
				route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify({ results: [] })
				})
			);

			await page.goto('/');
			await page.getByRole('button', { name: 'ค้นหา', exact: true }).click();

			const dialog = page.getByRole('dialog', { name: 'ค้นหาผู้พักพิง' });
			await expect(dialog).toBeVisible();
			await expect(dialog.getByRole('textbox', { name: 'คำค้นหา' })).toBeVisible();
		});
	}
);

test.describe(
	'Public unassigned registration (#255 / CR-113)',
	{ tag: ['@pre-register', '@regression'] },
	() => {
		test('submits no-shelter unified input to Mongo BFF and shows queue QR', async ({ page }) => {
			await mockReferenceData(page);

			let submitted: Record<string, unknown> | null = null;
			await page.route('**/api/public/v1/unassigned-registrations', async (route) => {
				if (route.request().method() !== 'POST') return route.continue();
				submitted = route.request().postDataJSON();
				await route.fulfill({
					status: 201,
					contentType: 'application/json',
					body: JSON.stringify({
						success: true,
						id: '01JUNASSIGNEDREG0000000001',
						schema_v: 2,
						reserved_household_id: 'household:01H',
						members: [
							{
								reserved_evacuee_id: 'evacuee:01H',
								status: 'open',
								first_name: 'สมชาย',
								last_name: 'ใจดี'
							}
						],
						registered_via: 'web',
						status: 'open',
						created_at: new Date().toISOString() // fresh: tickets older than 30 days are dropped from the device (#1516)
					})
				});
			});

			await page.goto('/');
			await page.evaluate(() => {
				(window as Window & { __captchaToken?: string }).__captchaToken = 'e2e-captcha-token';
			});
			await page
				.getByRole('link', { name: /ลงทะเบียน/ })
				.first()
				.click();
			await page.waitForURL('**/pre-register');
			await expectStep(page, 'ศูนย์พักพิง');
			await expect(page.getByRole('radio', { name: /^ไม่ระบุศูนย์/ })).toHaveAttribute(
				'aria-checked',
				'true'
			);

			await walkToReview(page);
			await acceptFullConsent(page);
			await submit(page);

			await expect(page.getByText('ลงทะเบียนล่วงหน้าสำเร็จ')).toBeVisible();
			await expect(
				page.getByAltText('QR สำหรับแสดงต่อเจ้าหน้าที่ลงทะเบียนประจำศูนย์')
			).toBeVisible();
			await expect(
				page.getByText('แสดง QR Code นี้ต่อเจ้าหน้าที่ เพื่อรับเข้าศูนย์')
			).toBeVisible();
			// CR-150: an unassigned ticket prints its queue code under the name (`รหัส: {code}`)
			await expect(
				page.getByText('รหัส: 01JUNASSIGNEDREG0000000001', { exact: true })
			).toBeVisible();

			expect(submitted).toMatchObject({
				members: [{ first_name: 'สมชาย', last_name: 'ใจดี', gender: 'male', phone: '0812345678' }],
				household: { province: 'สงขลา', district: 'หาดใหญ่', subdistrict: 'คอหงส์' }
			});
			expect(submitted).not.toHaveProperty('disclaimerAcknowledged');
			expect(String((submitted as { shelter_code?: string } | null)?.shelter_code ?? '')).not.toBe(
				'SH001'
			);
		});
		test.describe('background ticket status sync keeps the queue QR', () => {
			const REG_ID = '01JUNASSIGNEDREG0000000001';
			const TICKET_STORAGE_KEY = 'smartshelter_public_booking_tickets';
			const CLAIMED_TOAST = 'ใบลงทะเบียนได้รับการยืนยันเข้าศูนย์พักพิงแล้ว';

			/** Submit a no-shelter registration (mocked BFF) so a queue ticket lands in localStorage. */
			async function submitUnassigned(page: Page) {
				await mockReferenceData(page);
				await page.route('**/api/public/v1/unassigned-registrations', async (route) => {
					if (route.request().method() !== 'POST') return route.continue();
					await route.fulfill({
						status: 201,
						contentType: 'application/json',
						body: JSON.stringify({
							success: true,
							id: REG_ID,
							schema_v: 3,
							reserved_household_id: 'household:01H',
							members: [
								{
									reserved_evacuee_id: 'evacuee:01H',
									status: 'open',
									first_name: 'สมชาย',
									last_name: 'ใจดี'
								}
							],
							registered_via: 'web',
							status: 'open',
							created_at: new Date().toISOString() // fresh: tickets older than 30 days are dropped from the device (#1516)
						})
					});
				});
				await openBooking(page);
				await selectShelter(page, /ไม่ระบุศูนย์/);
				await walkToReview(page);
				await acceptFullConsent(page);
				await submit(page);
				await expect(page.getByText('ลงทะเบียนล่วงหน้าสำเร็จ')).toBeVisible();
				await expect.poll(() => storedCodes(page)).toContain(REG_ID);
			}

			function storedCodes(page: Page) {
				return page.evaluate((key) => {
					try {
						const raw = JSON.parse(localStorage.getItem(key) ?? '[]') as { code: string }[];
						return raw.map((t) => t.code);
					} catch {
						return [];
					}
				}, TICKET_STORAGE_KEY);
			}

			async function openHistoryThenReload(page: Page) {
				await page.getByRole('button', { name: /ใบลงทะเบียนของฉัน/ }).click();
				await page.waitForTimeout(500);
				await page.reload();
				await page.getByRole('button', { name: /ใบลงทะเบียนของฉัน/ }).click();
				await page.waitForTimeout(500);
			}

			const keepsTicket: [string, number, Record<string, unknown>][] = [
				[
					'upstream error (502 STATUS_UNAVAILABLE)',
					502,
					{ success: false, verified: false, error: 'STATUS_UNAVAILABLE' }
				],
				[
					'pending (verified:false, status open)',
					200,
					{ success: true, verified: false, status: 'open' }
				],
				[
					'not found (notFound:true)',
					200,
					{ success: true, verified: false, notFound: true, error: 'BOOKING_NOT_FOUND' }
				]
			];

			for (const [label, status, body] of keepsTicket) {
				test(`ticket survives history tab + reload when status is ${label}`, async ({ page }) => {
					await page.route('**/api/public/v1/registrations/status', (route) =>
						route.fulfill({
							status,
							contentType: 'application/json',
							body: JSON.stringify(body)
						})
					);
					await submitUnassigned(page);

					await openHistoryThenReload(page);

					expect(await storedCodes(page)).toContain(REG_ID);
					await expect(page.getByText(CLAIMED_TOAST)).toHaveCount(0);
				});
			}

			test('ticket is removed and toast shown only when status is verified', async ({ page }) => {
				let verified = false;
				await page.route('**/api/public/v1/registrations/status', (route) =>
					route.fulfill({
						status: 200,
						contentType: 'application/json',
						body: JSON.stringify({
							success: true,
							verified,
							status: verified ? 'closed' : 'open'
						})
					})
				);
				await submitUnassigned(page);

				verified = true;
				await page.reload();
				await page.getByRole('button', { name: /ใบลงทะเบียนของฉัน/ }).click();

				await expect(page.getByText(CLAIMED_TOAST).first()).toBeVisible();
				await expect.poll(() => storedCodes(page)).not.toContain(REG_ID);
			});
		});
	}
);
