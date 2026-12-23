/**
 * E2E: Phase 2 intake pipeline (#252) — mocked Couch (`mock-couch`); `@regression`.
 * Live Station 1→2→3 + scan on an own `E2E` shelter is `onsite-stations-flow.test.ts`.
 * Do not expand SH001 live coverage here.
 *
 * Confirmed Playwright seams (Playwright-only — no new Vitest):
 * 1. Staff Station 1 → Unified Registration → batch QR → Medical Screening → Zoning
 * 2. Public Unassigned Registration → staff Claim → Report-in
 * 3. enable_medical_screening OFF → Station 1 skips Station 2
 * 4. Anti-duplicate — existing Evacuee blocks new create
 *
 * Run (rebuild first — matches package.json test:e2e):
 *   pnpm exec vite build --mode test && pnpm playwright test e2e/intake-pipeline.test.ts --grep @regression
 */

import { test, expect, type Page } from '@playwright/test';
import {
	createCouchUser,
	seedSecurityQuestion,
	deleteCouchUser,
	couchLogin,
	STAFF_SH001_ROLES,
	SM_SH001_ROLES
} from './helpers/couch';
import { acceptFullConsent } from './helpers/consent';
import { CONSENT_COPY } from '../src/lib/features/consent/domain/consent-notice.i18n';
import { injectSession, clearSession } from './helpers/login';
import { mockCouchRoutes, SHELTER_DB } from './helpers/mock-couch';
import { expectFitsViewport } from './helpers/mobile';
import { leaveWizardSubpage } from './helpers/pre-register';

const RUN_ID = Date.now().toString(36);

const STAFF = {
	name: `intake_staff_${RUN_ID}`,
	password: 'Password1!',
	roles: STAFF_SH001_ROLES,
	display_name: 'Intake Staff E2E'
};

const MANAGER = {
	name: `intake_sm_${RUN_ID}`,
	password: 'Password1!',
	roles: SM_SH001_ROLES,
	display_name: 'Intake Manager E2E'
};

const INTAKE_SEARCH_PLACEHOLDER = 'เลขบัตรประชาชน / หนังสือเดินทาง / ชื่อ-นามสกุล / เบอร์โทร';

const EXISTING_EVACUEE = {
	_id: 'evacuee:01INTAKEANTI000000000001',
	_rev: '1-mock',
	type: 'evacuee',
	schema_v: 10,
	first_name: 'สมศักดิ์',
	last_name: 'มีอยู่แล้ว',
	gender: 'male',
	phone: '0811111111',
	person_id: { cardType: 'national_id', number: '1234567890123' },
	current_stay: { status: 'arriving', zone: null, since: '2026-09-09T00:00:00.000Z' },
	privacy: { search_excluded: false },
	shelter_code: 'SH001'
};

const UNASSIGNED_HIT = {
	id: '01JUNASSIGNEDCLAIM00000001',
	reserved_household_id: 'household:01JUNASSIGNEDHH0000001',
	registered_via: 'web' as const,
	status: 'open',
	created_at: '2026-09-09T03:00:00.000Z',
	open_members: [
		{
			reserved_evacuee_id: 'evacuee:01JUNASSIGNEDM1',
			status: 'open' as const,
			first_name: 'คิวกลาง',
			last_name: 'หนึ่ง',
			gender: 'female',
			phone: '0822222222',
			person_id: { cardType: 'national_id' as const, number: '9876543210987' },
			country: 'THAILAND',
			vulnerable_groups: [] as string[],
			special_needs: [] as string[]
		},
		{
			reserved_evacuee_id: 'evacuee:01JUNASSIGNEDM2',
			status: 'open' as const,
			first_name: 'คิวกลาง',
			last_name: 'สอง',
			gender: 'male',
			phone: null,
			person_id: { cardType: 'anonymous' as const, number: 'ANON-E2E-2' },
			country: 'THAILAND',
			vulnerable_groups: [] as string[],
			special_needs: [] as string[]
		}
	]
};

async function mockUnassignedSearch(page: Page, results: unknown[] = []) {
	await page.route('**/api/staff/v1/unassigned-registrations/search**', async (route) => {
		await route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({ results })
		});
	});
}

async function mockUnassignedClaim(page: Page) {
	await page.route('**/api/staff/v1/unassigned-registrations/*/claim', async (route) => {
		if (route.request().method() !== 'POST') return route.continue();
		const body = route.request().postDataJSON() as { member_ids?: string[] };
		const claimedIds = body.member_ids ?? [];
		const claimed = UNASSIGNED_HIT.open_members
			.filter((m) => claimedIds.includes(m.reserved_evacuee_id))
			.map((m) => ({
				reserved_evacuee_id: m.reserved_evacuee_id,
				status: 'claimed' as const,
				first_name: m.first_name,
				last_name: m.last_name
			}));
		const remaining = UNASSIGNED_HIT.open_members.filter(
			(m) => !claimedIds.includes(m.reserved_evacuee_id)
		);
		await route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({
				success: true,
				id: remaining.length ? UNASSIGNED_HIT.id : null,
				deleted: remaining.length === 0,
				shelter_code: 'SH001',
				household_id: UNASSIGNED_HIT.reserved_household_id,
				evacuee_ids: claimedIds,
				claimed,
				remaining_open: remaining
			})
		});
	});
}

async function setupPage(
	page: Page,
	user: typeof STAFF,
	authSession: string,
	opts: {
		enableMedicalScreening?: boolean;
		seedDocs?: Record<string, unknown>[];
		unassignedResults?: unknown[];
	} = {}
) {
	await mockCouchRoutes(page, {
		withRegistryShelter: true,
		enableMedicalScreening: opts.enableMedicalScreening ?? false,
		seedDocs: opts.seedDocs ?? []
	});
	await mockUnassignedSearch(page, opts.unassignedResults ?? []);
	await injectSession(page, user, authSession);
}

async function fillMinimalUnifiedRegistration(
	page: Page,
	opts: { firstName: string; lastName: string; addSecondMember?: boolean; customPet?: boolean }
) {
	const next = async () => {
		await leaveWizardSubpage(page);
		await page.getByRole('button', { name: 'ถัดไป', exact: true }).click();
	};

	const primary = page.locator('#unified-member-0');
	await primary.getByRole('button', { name: 'ไม่มีบัตร', exact: true }).click();
	await primary.locator('#member-0-first-name').fill(opts.firstName);
	await primary.locator('#member-0-last-name').fill(opts.lastName);
	await primary.locator('#member-0-gender-male').click({ force: true });
	await primary.locator('#member-0-no-phone').click();
	await next();

	await page.locator('#housing-type').click();
	await page.getByRole('option', { name: /ไร้ที่อยู่อาศัย/ }).click();
	await page.locator('#residence-landmark').fill('ริมคลอง E2E');
	await next();

	if (opts.addSecondMember) {
		await page.getByRole('button', { name: 'เพิ่มสมาชิก', exact: true }).click();
		const member2 = page.locator('#unified-member-1');
		await expect(member2).toBeVisible();
		await member2.getByRole('button', { name: 'ไม่มีบัตร', exact: true }).click();
		await member2.locator('#member-1-first-name').fill('สมาชิก');
		await member2.locator('#member-1-last-name').fill('คนที่สอง');
		await member2.locator('#member-1-gender-female').click({ force: true });
		await member2.locator('#member-1-no-phone').click();
		await expect(member2.locator('#member-1-no-phone')).toHaveAttribute('aria-checked', 'true');
	}
	await next();

	if (opts.customPet) {
		await page.getByRole('radio', { name: 'มี', exact: true }).click();
		await page.getByRole('button', { name: 'สัตว์อื่นๆ', exact: true }).click();
		await page.getByPlaceholder('เช่น นกแก้ว กระต่าย ชูก้าไรเดอร์').fill('นกเขา');
	}
	await next();
	await next();
}

const OPEN_PET_DOG = {
	pet_id: 'pet:01JUNASSIGNEDPET1',
	status: 'open' as const,
	species: 'dog' as const,
	count: 1,
	notes: 'ชื่อ หมาดำ',
	has_cage: false
};

const OPEN_PET_CAT = {
	pet_id: 'pet:01JUNASSIGNEDPET2',
	status: 'open' as const,
	species: 'cat' as const,
	count: 2,
	notes: 'ชื่อ ส้มโอ',
	has_cage: true
};

const REPORT_IN_EVACUEE = {
	_id: 'evacuee:01JUNASSIGNEDM1',
	_rev: '1-mock',
	type: 'evacuee',
	schema_v: 10,
	first_name: 'คิวกลาง',
	last_name: 'หนึ่ง',
	gender: 'female',
	phone: '0822222222',
	person_id: { cardType: 'national_id', number: '9876543210987' },
	current_stay: { status: 'pre_registered', zone: null, since: '2026-09-09T04:00:00.000Z' },
	privacy: { search_excluded: false },
	shelter_code: 'SH001',
	household_id: UNASSIGNED_HIT.reserved_household_id
};

const UNASSIGNED_REVIEW = {
	id: UNASSIGNED_HIT.id,
	reserved_household_id: UNASSIGNED_HIT.reserved_household_id,
	registered_via: 'web' as const,
	status: 'open',
	created_at: UNASSIGNED_HIT.created_at,
	housing_type: 'owned_house',
	residence_landmark: null,
	address_no: '99/1',
	village_no: '3',
	subdistrict: 'บ้านพรุ',
	district: 'หาดใหญ่',
	province: 'สงขลา',
	postal_code: '90250',
	label: null,
	open_members: [UNASSIGNED_HIT.open_members[0]],
	open_pets: [OPEN_PET_DOG, OPEN_PET_CAT]
};

function reportInUrl(petIds: string[]) {
	const params = new URLSearchParams({
		memberIds: UNASSIGNED_HIT.open_members[0].reserved_evacuee_id,
		petIds: petIds.join(','),
		shelterCode: 'SH001'
	});
	return `/onsite/unassigned/${UNASSIGNED_HIT.id}/report-in?${params.toString()}`;
}

function petsClaimWrites(petIds: readonly string[]) {
	return [OPEN_PET_DOG, OPEN_PET_CAT]
		.filter((pet) => petIds.includes(pet.pet_id))
		.map((pet) => ({
			species: pet.species,
			count: pet.count,
			notes: pet.notes,
			...(pet.has_cage ? { has_cage: true } : {})
		}));
}

function reservedHousehold(pets: unknown[]) {
	return {
		_id: UNASSIGNED_HIT.reserved_household_id,
		_rev: '1-mock',
		type: 'household',
		schema_v: 6,
		label: 'ครอบครัวคิวกลาง หนึ่ง',
		head_evacuee_id: UNASSIGNED_HIT.open_members[0].reserved_evacuee_id,
		status: 'pre_registered',
		checkout_destination: null,
		municipality_zone: null,
		community: null,
		pets,
		assets: null,
		vehicles: [],
		housing_type: 'owned_house',
		residence_landmark: null,
		address_no: '99/1',
		village_no: '3',
		subdistrict: 'บ้านพรุ',
		district: 'หาดใหญ่',
		province: 'สงขลา',
		postal_code: '90250',
		shelter_code: 'SH001',
		created_by: 'e2e',
		created_at: '2026-09-09T03:00:00.000Z',
		updated_at: '2026-09-09T03:00:00.000Z'
	};
}

async function setupReportInPage(
	page: Page,
	authSession: string,
	opts: { petsAlreadyOnHousehold?: unknown[] } = {}
) {
	await setupPage(page, STAFF, authSession, {
		seedDocs: [REPORT_IN_EVACUEE],
		unassignedResults: [UNASSIGNED_HIT]
	});

	let household: Record<string, unknown> = reservedHousehold(opts.petsAlreadyOnHousehold ?? []);
	let revCounter = 1;
	const writes: Record<string, unknown>[] = [];

	await page.route('**/api/staff/v1/unassigned-registrations/*/review**', async (route) => {
		await route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(UNASSIGNED_REVIEW)
		});
	});

	await page.route('**/api/staff/v1/unassigned-registrations/*/claim', async (route) => {
		if (route.request().method() !== 'POST') return route.continue();
		const body = route.request().postDataJSON() as { member_ids?: string[]; pet_ids?: string[] };
		const claimedPetIds = body.pet_ids ?? [];
		const memberIds = body.member_ids ?? [];
		household = reservedHousehold([
			...(opts.petsAlreadyOnHousehold ?? []),
			...petsClaimWrites(claimedPetIds)
		]);
		await route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({
				success: true,
				id: UNASSIGNED_HIT.id,
				deleted: false,
				shelter_code: 'SH001',
				household_id: UNASSIGNED_HIT.reserved_household_id,
				evacuee_ids: memberIds,
				claimed: UNASSIGNED_REVIEW.open_members
					.filter((m) => memberIds.includes(m.reserved_evacuee_id))
					.map((m) => ({
						reserved_evacuee_id: m.reserved_evacuee_id,
						status: 'claimed' as const,
						first_name: m.first_name,
						last_name: m.last_name
					})),
				claimed_pets: [OPEN_PET_DOG, OPEN_PET_CAT]
					.filter((pet) => claimedPetIds.includes(pet.pet_id))
					.map((pet) => ({
						pet_id: pet.pet_id,
						status: 'claimed' as const,
						species: pet.species,
						count: pet.count
					})),
				remaining_open: [],
				remaining_open_pets: [OPEN_PET_DOG, OPEN_PET_CAT].filter(
					(pet) => !claimedPetIds.includes(pet.pet_id)
				)
			})
		});
	});

	await page.route(
		(url) => decodeURIComponent(url.pathname).endsWith(`/${UNASSIGNED_HIT.reserved_household_id}`),
		async (route) => {
			if (route.request().method() !== 'GET') {
				await route.fallback();
				return;
			}
			await route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(household)
			});
		}
	);

	await page.route(`**/${SHELTER_DB}/**`, async (route) => {
		const req = route.request();
		if (req.method() === 'POST' || req.method() === 'PUT') {
			const body = (req.postDataJSON() ?? {}) as Record<string, unknown> & {
				docs?: Record<string, unknown>[];
			};
			const written = Array.isArray(body.docs) ? body.docs : body._id ? [body] : [];
			for (const doc of written) {
				writes.push(doc);
				if (doc._id === UNASSIGNED_HIT.reserved_household_id) {
					revCounter += 1;
					household = { ...doc, _rev: `${revCounter}-mock` };
				}
			}
		}
		await route.fallback();
	});

	return { writes };
}

test.describe('Phase 2 intake pipeline (#252)', { tag: ['@onsite', '@regression'] }, () => {
	let staffSession: string;
	let managerSession: string;

	test.beforeAll(async () => {
		await createCouchUser(STAFF);
		await createCouchUser(MANAGER);
		// Skip the first-login security-question gate, like the other suites.
		await seedSecurityQuestion(STAFF.name);
		await seedSecurityQuestion(MANAGER.name);
		staffSession = await couchLogin(STAFF.name, STAFF.password);
		managerSession = await couchLogin(MANAGER.name, MANAGER.password);
	});

	test.afterAll(async () => {
		await deleteCouchUser(STAFF.name);
		await deleteCouchUser(MANAGER.name);
	});

	test.afterEach(async ({ page }) => {
		await clearSession(page);
	});

	// ── Seam 1 first slice: search not-found → Unified Registration ───────────

	test('Station 1 search not-found shows new-registration CTA and opens Unified Registration Form', async ({
		page
	}) => {
		await setupPage(page, STAFF, staffSession);
		await page.goto('/onsite/people');
		await expect(page.getByRole('heading', { name: 'ทะเบียนผู้พักพิง' })).toBeVisible({
			timeout: 15_000
		});
		await expect(page.getByText('จุดลงทะเบียน', { exact: true }).first()).toBeVisible();

		const search = page.getByLabel(INTAKE_SEARCH_PLACEHOLDER);
		await search.fill('สมชายไม่มีในระบบ');
		await expect(page.getByText('ไม่พบรายการ')).toBeVisible({ timeout: 10_000 });

		await page.getByRole('link', { name: '+ ลงทะเบียนใหม่' }).click();

		await expect(page).toHaveURL(/\/onsite\/people\/new/);
		await expect(page.getByRole('heading', { name: 'ลงทะเบียนครอบครัว' })).toBeVisible({
			timeout: 10_000
		});
		await expect(page.getByRole('heading', { name: 'ผู้ติดต่อหลัก', exact: true })).toBeVisible();
		await expect(page.getByRole('textbox', { name: /ชื่อ/ }).first()).toBeVisible();
	});

	// ── Seam 4: anti-duplicate ────────────────────────────────────────────────

	test('Station 1 search of existing Evacuee shows status and locks prominent new-registration CTA', async ({
		page
	}) => {
		await setupPage(page, STAFF, staffSession, { seedDocs: [EXISTING_EVACUEE] });
		await page.goto('/onsite/people');
		await expect(page.getByRole('heading', { name: 'ทะเบียนผู้พักพิง' })).toBeVisible({
			timeout: 15_000
		});

		await page.getByLabel(INTAKE_SEARCH_PLACEHOLDER).fill('สมศักดิ์');
		await expect(page.getByRole('heading', { name: 'ในศูนย์นี้' })).toBeVisible({
			timeout: 10_000
		});
		await expect(page.getByText('สมศักดิ์ มีอยู่แล้ว')).toBeVisible();
		await expect(page.getByText(/อยู่ระหว่างรอเข้าพัก|สถานะ:/)).toBeVisible();
		await expect(page.getByRole('button', { name: 'ดูสถานะ' })).toBeVisible();

		// Prominent not-found CTA must not appear while federated hits lock new-reg
		await expect(page.getByRole('heading', { name: 'ไม่พบรายการ' })).toHaveCount(0);
		await expect(page.getByRole('link', { name: '+ ลงทะเบียนใหม่' })).toHaveCount(0);
		await expect(page.getByText(/พบรายการที่ตรงกัน/)).toBeVisible();
	});

	// ── Seam 3: medical screening OFF skips Station 2 queue chip ──────────────

	test('when enable_medical_screening is OFF Station 1 counts only zoning waits', async ({
		page
	}) => {
		await setupPage(page, MANAGER, managerSession, {
			enableMedicalScreening: false,
			seedDocs: [EXISTING_EVACUEE]
		});
		await page.goto('/onsite/people');
		await expect(page.getByRole('heading', { name: 'ทะเบียนผู้พักพิง' })).toBeVisible({
			timeout: 15_000
		});

		// The arriving card's breakdown: no medical wait without Station 2.
		await expect(page.getByText(/รอจัดโซน 1/).first()).toBeVisible();
		await expect(page.getByText(/รอตรวจแพทย์/)).toHaveCount(0);
	});

	test('when enable_medical_screening is ON Station 1 counts medical waits', async ({ page }) => {
		await setupPage(page, MANAGER, managerSession, {
			enableMedicalScreening: true,
			seedDocs: [EXISTING_EVACUEE]
		});
		await page.goto('/onsite/people');
		await expect(page.getByRole('heading', { name: 'ทะเบียนผู้พักพิง' })).toBeVisible({
			timeout: 15_000
		});

		// Not screened yet → waits for Station 2 before zoning.
		await expect(page.getByText(/รอตรวจแพทย์ 1/).first()).toBeVisible();
		await expect(page.getByText(/รอจัดโซน 0/).first()).toBeVisible();
	});

	// ── Seam 1 continued: walk-in → batch QR ──────────────────────────────────

	test('walk-in Unified Registration with homeless address and multi-member reaches FamilyBatchPrint', async ({
		page
	}) => {
		await setupPage(page, STAFF, staffSession);
		await page.goto('/onsite/people/new');
		await expect(page.getByRole('heading', { name: 'ลงทะเบียนครอบครัว' })).toBeVisible({
			timeout: 15_000
		});

		await fillMinimalUnifiedRegistration(page, {
			firstName: 'วอล์คอิน',
			lastName: 'ครอบครัว',
			addSecondMember: true,
			customPet: true
		});

		await acceptFullConsent(page);
		await page.getByRole('button', { name: 'บันทึกลงทะเบียนทั้งครอบครัว' }).last().click();

		await expect(page.getByRole('heading', { name: 'ลงทะเบียนสำเร็จ' })).toBeVisible({
			timeout: 20_000
		});
		await expect(page.getByText('2 คน', { exact: true })).toBeVisible();
	});

	test('walk-in registration without a required consent cannot be saved', async ({ page }) => {
		await setupPage(page, STAFF, staffSession);
		await page.goto('/onsite/people/new');
		await expect(page.getByRole('heading', { name: 'ลงทะเบียนครอบครัว' })).toBeVisible({
			timeout: 15_000
		});

		await fillMinimalUnifiedRegistration(page, { firstName: 'พื้นฐาน', lastName: 'ครอบครัว' });

		const mainConsent = page.getByRole('checkbox', { name: CONSENT_COPY.main.short });
		const healthConsent = page.getByRole('checkbox', { name: CONSENT_COPY.health.short });
		const save = page.getByRole('button', { name: 'บันทึกลงทะเบียนทั้งครอบครัว' }).last();
		await expect(mainConsent).toBeChecked();
		await expect(healthConsent).toBeChecked();
		await expect(page.getByRole('checkbox', { name: CONSENT_COPY.search.short })).not.toBeChecked();
		await expect(save).toBeEnabled();

		await mainConsent.uncheck();
		await expect(page.getByText(CONSENT_COPY.needMain).first()).toBeVisible();
		await expect(save).toBeDisabled();

		await mainConsent.check();
		await healthConsent.uncheck();
		await expect(page.getByText(CONSENT_COPY.needHealth).first()).toBeVisible();
		await expect(save).toBeDisabled();

		await page.getByRole('button', { name: CONSENT_COPY.acceptAll }).click();
		await expect(mainConsent).toBeChecked();
		await expect(healthConsent).toBeChecked();
		await page.getByRole('button', { name: 'บันทึกลงทะเบียนทั้งครอบครัว' }).last().click();

		await expect(page.getByRole('heading', { name: 'ลงทะเบียนสำเร็จ' })).toBeVisible({
			timeout: 20_000
		});
		await expect(page.getByText(CONSENT_COPY.result.title)).toBeVisible();
	});

	// ── Seam 2: Unassigned Registration claim → Report-in ─────────────────────

	test('Station 1 Unassigned Registration partial claim navigates to Report-in', async ({
		page
	}) => {
		await setupPage(page, STAFF, staffSession, { unassignedResults: [UNASSIGNED_HIT] });
		await mockUnassignedClaim(page);

		// Seed Couch birth target so Report-in page can load the Evacuee
		await page.route(`**/${SHELTER_DB}/evacuee:01JUNASSIGNEDM1`, async (route) => {
			if (route.request().method() === 'GET') {
				await route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify({
						_id: 'evacuee:01JUNASSIGNEDM1',
						_rev: '1-mock',
						type: 'evacuee',
						schema_v: 10,
						first_name: 'คิวกลาง',
						last_name: 'หนึ่ง',
						gender: 'female',
						phone: '0822222222',
						person_id: { cardType: 'national_id', number: '9876543210987' },
						current_stay: {
							status: 'pre_registered',
							zone: null,
							since: '2026-09-09T04:00:00.000Z'
						},
						privacy: { search_excluded: false },
						shelter_code: 'SH001',
						household_id: UNASSIGNED_HIT.reserved_household_id
					})
				});
				return;
			}
			await route.fallback();
		});

		await page.goto('/onsite/people');
		await expect(page.getByRole('heading', { name: 'ทะเบียนผู้พักพิง' })).toBeVisible({
			timeout: 15_000
		});

		await page.getByLabel(INTAKE_SEARCH_PLACEHOLDER).fill('คิวกลาง');
		await expect(page.getByText('คิวกลาง (Central Pool)')).toBeVisible({ timeout: 10_000 });
		// The hit shows the open member, not the internal registration id.
		await expect(page.getByText(/คิวกลาง\s*หนึ่ง/).first()).toBeVisible();

		await page.getByRole('button', { name: 'รับเข้าศูนย์' }).click();
		const dialog = page.getByRole('dialog');
		await expect(dialog.getByText('เลือกรายการจากคิวกลาง')).toBeVisible();

		// Partial claim — tick only the first open member. Since CR-140 the claim itself
		// happens when Report-in is confirmed; the dialog only hands the selection over.
		await dialog.getByLabel('เลือก คิวกลาง หนึ่ง').click();
		await dialog.getByRole('button', { name: /ตรวจสอบรายละเอียด/ }).click();

		await expect(page).toHaveURL(
			new RegExp(`/onsite/unassigned/${UNASSIGNED_HIT.id}/report-in\\?.*memberIds=`),
			{ timeout: 15_000 }
		);
	});

	// ── Seam 2 continued: Report-in page pets (#798) ─────────────────────────

	test('Report-in warns about the open pets the claim leaves behind and shows the ticked one in step 3', async ({
		page
	}) => {
		await setupReportInPage(page, staffSession);
		await page.goto(reportInUrl([OPEN_PET_DOG.pet_id]));

		await expect(page.getByRole('heading', { name: 'ตรวจสอบก่อนรับเข้าศูนย์' })).toBeVisible({
			timeout: 15_000
		});

		await expect(
			page.getByRole('heading', { name: 'ยังมีสัตว์เลี้ยง 2 ตัวที่ไม่ได้เลือก' })
		).toBeVisible();
		await expect(page.getByText('แมว ×2 (ชื่อ ส้มโอ) · มีกรง')).toBeVisible();

		await page
			.getByRole('button', { name: /^สัตว์เลี้ยง/ })
			.first()
			.click();
		await expect(
			page.getByText('สัตว์เลี้ยงเดิมของครอบครัวที่ลงทะเบียนแล้ว (1 รายการ)')
		).toBeVisible();
	});

	test('Report-in confirm writes both the claimed pets and the one staff typed in step 3', async ({
		page
	}) => {
		const { writes } = await setupReportInPage(page, staffSession);
		await page.goto(reportInUrl([OPEN_PET_DOG.pet_id, OPEN_PET_CAT.pet_id]));

		await expect(page.getByRole('heading', { name: 'ตรวจสอบก่อนรับเข้าศูนย์' })).toBeVisible({
			timeout: 15_000
		});
		await expect(page.getByRole('heading', { name: /ไม่ได้เลือก/ })).toHaveCount(0);

		await page
			.getByRole('button', { name: /^สัตว์เลี้ยง/ })
			.first()
			.click();
		await page.getByRole('button', { name: 'สัตว์อื่นๆ', exact: true }).click();
		await page.getByPlaceholder('เช่น นกแก้ว กระต่าย ชูก้าไรเดอร์').fill('นกเขา');

		await acceptFullConsent(page);
		await page.getByRole('button', { name: 'ยืนยันรายงานตัวและพิมพ์บัตร' }).last().click();

		await expect(page.getByRole('heading', { name: 'ลงทะเบียนสำเร็จ' })).toBeVisible({
			timeout: 20_000
		});

		const household = writes.filter((doc) => doc.type === 'household').at(-1);
		const pets = (household?.pets ?? []) as { species: string; count: number; notes?: string }[];
		expect(pets.map((pet) => `${pet.species}:${pet.count}:${pet.notes ?? ''}`)).toEqual([
			'dog:1:ชื่อ หมาดำ',
			'cat:2:ชื่อ ส้มโอ',
			'other:1:นกเขา'
		]);
	});

	// ── Seam 1 / 3: Medical Screening simplified form reachable when flag ON ─

	test('Station 2 Medical Screening form has triage but no vitals when flag ON', async ({
		page
	}) => {
		await setupPage(page, MANAGER, managerSession, {
			enableMedicalScreening: true,
			seedDocs: [EXISTING_EVACUEE]
		});

		await page.goto(`/onsite/medical-screening/${EXISTING_EVACUEE._id}`);
		await expect(page.getByText(/คัดกรอง|Medical/i).first()).toBeVisible({ timeout: 15_000 });

		// Care track + EWAR + triage green/yellow/red (green preselected); no vitals fields
		await expect(page.getByText(/ดูแลตามปกติ|Normal|Fast track/i).first()).toBeVisible({
			timeout: 10_000
		});
		await expect(page.locator('#med-triage-green')).toHaveAttribute('data-state', 'checked');
		await expect(page.getByRole('button', { name: 'บันทึกผลคัดกรอง' })).toBeVisible();
		await expect(page.getByText(/อุณหภูมิ|blood group|ระดับไทรอาจ/i)).toHaveCount(0);
	});

	// ── Seam 1 / 3: Zoning reachable when medical flag OFF (skip Station 2) ───

	test('when medical screening is OFF Zoning page accepts arriving Evacuee without screening', async ({
		page
	}) => {
		await setupPage(page, MANAGER, managerSession, {
			enableMedicalScreening: false,
			seedDocs: [EXISTING_EVACUEE]
		});

		await page.goto('/onsite/zoning');
		await expect(page.getByText(/จัดโซน|Zoning|พร้อมจัดโซน/i).first()).toBeVisible({
			timeout: 15_000
		});
		await expect(page.getByRole('cell', { name: 'สมศักดิ์ มีอยู่แล้ว', exact: true })).toBeVisible({
			timeout: 10_000
		});
		await expect(page.getByText(/ต้องผ่านคัดกรองแพทย์ก่อน/)).toHaveCount(0);
	});

	// ── #1347: registration form + report-in fit a 390px phone ───────────────

	for (const target of [
		{ name: 'walk-in form', path: () => '/onsite/people/new', reportIn: false },
		{
			name: 'unassigned report-in',
			path: () => reportInUrl([OPEN_PET_DOG.pet_id]),
			reportIn: true
		},
		{
			name: 'pre-registered report-in',
			path: () => `/onsite/people/${REPORT_IN_EVACUEE._id}/report-in`,
			reportIn: true
		}
	]) {
		test(`${target.name} stays within a 390px viewport (#1347)`, async ({ page }) => {
			await page.setViewportSize({ width: 390, height: 844 });
			if (target.reportIn) await setupReportInPage(page, staffSession);
			else await setupPage(page, STAFF, staffSession);
			await page.goto(target.path());
			const ready = target.reportIn
				? page.getByRole('navigation', { name: 'ขั้นตอนการลงทะเบียน' })
				: page.getByRole('progressbar', { name: 'ขั้นที่ 1 จาก 6' });
			await expect(ready).toBeVisible({ timeout: 15_000 });
			await page.waitForLoadState('networkidle');

			await expectFitsViewport(page);
		});
	}
});
