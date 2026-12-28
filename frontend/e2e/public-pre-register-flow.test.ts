/**
 * Public pre-register (`/` → `/pre-register` → QR ticket) — true end-to-end, no seeding.
 *
 * The mocked suite (`public-register.test.ts`) fakes every API, so it cannot see the
 * BFF → FastAPI → Mongo/Couch seams (that is how BUG-01 — the central-queue ticket being
 * deleted from the device on the first status sync — got through). This suite drives the
 * real stack and additionally proves the page *renders and validates* everything it should:
 * every section and field is present and usable, and every validation error really appears.
 *
 * Local target: the write scenarios (W*) register through the public form, read the stored
 * data back, and afterAll removes everything they created — queue documents through the
 * system-admin API and the `E2E …` shelter of W5 through `teardownShelter` — then asserts
 * nothing carrying this run's id is left in the queue or CouchDB (zero-leak, like
 * `stock-inventory.test.ts`).
 * Remote target (`E2E_BASE_URL`, staging/production, `playwright.public.config.ts`): read-only
 * by default — the W* group is skipped; the navigation / render / validation / responsive
 * groups run (they never POST: the server-error cases mock the write endpoint). With
 * `ALLOW_REMOTE_WRITES=true` (staging only), the W* group runs the same live writes +
 * zero-leak teardown as local, against that remote target's own CouchDB.
 *
 * Local requirements: the full local stack — `docker compose up -d` (CouchDB, MongoDB, sync
 * worker, FastAPI :9000; set `E2E_FASTAPI_URL` if FastAPI is elsewhere) plus platform init
 * (`pnpm seed:master`, `pnpm db:sync`). W5 (shelter booking) also needs the app to run with
 * `COUCHDB_PUBLIC_WRITER_URL` (the limited `public_writer` CouchDB user — see `.env.example`;
 * `pnpm seed:master` provisions it) and is skipped without it. Run with
 * `pnpm test:e2e:pre-register` (builds with `--mode test`, then plays this file plus the
 * mocked `public-register.test.ts`). ARIA and screenshot baselines live next to this file in
 * `public-pre-register-flow.test.ts-snapshots/`; refresh with `--update-snapshots`.
 * The FastAPI behind the app must expose `GET /public/v1/unassigned-registrations/{id}/status`
 * (PR #391) — W2/W3 fail against an older backend, which is exactly what they guard.
 *
 * ── Tags (Playwright `{ tag }`, select with `--grep`) ─────────────────────────────────────
 *  @pre-register  feature tag — every test in this file and in `public-register.test.ts`
 *  @smoke         read-only, safe on staging / production (never writes; server-error cases
 *                 mock the write endpoint): N, R, V, E, S (except S2), U. Run on pre-push, the PR gate and
 *                 against staging (`pnpm test:e2e:pre-register:smoke`); kept when `IS_REMOTE`
 *  @critical      writes real data and asserts zero leak afterwards: W1–W6, S2 and Z. Runs
 *                 locally or on a remote target with `ALLOW_REMOTE_WRITES=true` (staging);
 *                 read-only remote otherwise; also run on the PR gate / nightly
 *  @release       release-gate journey only: navigation (N) + critical happy paths (W*) +
 *                 zero-leak (Z). Not on the error-matrix / render / server-error rows.
 *  @regression    the fully mocked suite `public-register.test.ts` (no backend needed);
 *                 run on the PR gate / nightly (`pnpm test:e2e:regression`)
 *  Each test carries exactly one of @smoke / @critical / @regression.
 *
 * ── Scenarios ────────────────────────────────────────────────────────────────────────────
 *  N1  landing page links to /pre-register (3 places), hero CTA → ?shelter=unassigned, title
 *  N2  shelter dropdown: "ไม่ระบุศูนย์พักพิง" always; closed / not-accepting shelters never
 *  R1–R6 render contract (below)   V1–V3 gate, one-pass validation, province cascade
 *  E01–E24 error matrix (below)    S1–S6 server / page-level errors   U1–U3 layout, i18n
 *  W1  unassigned + full family → real POST 201 → QR + name + "2 คน"
 *  W2  ticket survives the history tab + reload (BUG-01 regression)
 *  W3  BFF /registrations/status for W1's code → verified:false, status:'open', no notFound
 *  W4  same identity again → 409 DUPLICATE_OPEN_IDENTITY + toast, form data kept
 *  W5  shelter booking (own `E2E …` shelter) → ticket + QR, survives reload   W6 read-back
 *
 * ── Render contract (C2.1) — the step-by-step wizard (#1659) ─────────────────────────────
 *  R1 page skeleton (H1, tabs, 6-step rail, shelter step with the central queue preselected,
 *     summary aside, Next in the footer, no submit before the review step)
 *  R2 every control visible + enabled with its label bound (`getByLabel`) — primary contact
 *     (phone first) and address steps, the member editor (vulnerable chips, special needs and
 *     more-details folds), the pets step, member 2, the consent on the review step
 *  R3 dropdowns open with real options (card type, religion, nationality, housing 5, province)
 *  R4 no field flagged before Next; Next on an empty step flags it and shows the step alert
 *  R5 1440 / 390: progress (rail / progress bar) and the error state render
 *  R6 no pageerror / console error / warning / HTTP >= 400 while walking every step
 *
 * ── Error matrix (C2.2) ──────────────────────────────────────────────────────────────────
 *  Each row brings the wizard to its step, then presses that step's Next (or the editor's
 *  save) and asserts: (1) the literal message under the field, (2) aria-invalid on the field
 *  with aria-describedby pointing at that message, (3) the step alert "กรุณาแก้ไข n ช่องก่อนดำเนินการต่อ"
 *  ("…ก่อนบันทึก" in an editor) and keyboard focus moved into the field, (4) no toast and no POST.
 *
 *  id    message (literal)                                       step / trigger
 *  E01   กรุณากรอกบ้านเลขที่                                      address — no house no.
 *  E01b  กรุณาเลือกจังหวัด                                       address — no province
 *  E02   กรุณากรอกชื่อ                                            contact — first name empty
 *  E03   (no error — gender optional, ไม่ระบุ preselected)       payload gender:null
 *  E04   เลขบัตรประชาชนไม่ถูกต้อง (ตรวจสอบหลักสุดท้ายอีกครั้ง)     contact — wrong checksum
 *  E05   เลขประจำตัวประชาชนต้องมี 13 หลัก                         contact — 12 digits
 *  E06   กรุณากรอกเบอร์โทรศัพท์ 10 หลักของผู้ติดต่อหลัก            contact — head phone empty
 *  E07   เบอร์โทรต้องเป็นตัวเลข 10 หลัก ขึ้นต้นด้วย 0               contact — head phone "0812"
 *  E08–E10 emergency contact (phone / name / relation)            members — head editor, save
 *  E11–E14 birth year / ค.ศ. / age                               contact
 *  E15   กรุณาระบุศาสนา                                           contact — religion อื่นๆ, empty
 *  E16   กรุณากรอกชื่อ (member 2)                                 members — new member, save
 *  E17   (no error — gender optional on member 2)                payload gender:null
 *  E18   กรุณาระบุชนิดสัตว์เมื่อเลือกอื่นๆ                         pets — other species, save
 *  E19–E21 dorm name / dorm room / homeless landmark             address
 *  E22   ลงทะเบียนได้สูงสุด 20 คนต่อครั้ง                         members — 21 people, Next
 *  E23   ไม่พบเบอร์โทรศัพท์นี้ในระบบ ระบบจะสร้างข้อมูลครอบครัวใหม่                 contact — phone with no family
 *  E24   เบอร์โทรต้องเป็นตัวเลข 10 หลัก ขึ้นต้นด้วย 0               contact — joined family, phone "12"
 *  Gates (not field errors): consent unchecked → the review submit is disabled with its reason in
 *  the footer (V1); pets capped at 5 (S5); a linked shelter that cannot be booked (S2) /
 *  reCAPTCHA failure (S3) / shelter safety consent (S4).
 *  Fix-as-you-type: after a failed Next a field loses its error the moment its value is valid;
 *  the others stay and no field shows an error before the first Next.
 */
import {
	test as base,
	expect,
	type BrowserContext,
	type Locator,
	type Page
} from '@playwright/test';
import { CONSENT_COPY } from '../src/lib/features/consent/domain/consent-notice.i18n';
import { acceptFullConsent } from './helpers/consent';
import { bootstrapAdminSession, couchReq } from './helpers/couch';
import {
	CAN_WRITE as TARGET_CAN_WRITE,
	IS_REMOTE,
	LOCAL_RUN_ID as RUN_ID,
	READ_ONLY_REASON as TARGET_READ_ONLY_REASON
} from './helpers/e2e-env';
import { injectSession, routeBrowserCouchThroughApp } from './helpers/login';
import {
	BASE_HEAD,
	CONSENT_MAIN_LABEL,
	PRE_REGISTER_PATH,
	SUBMIT_LABEL,
	acceptDisclaimer,
	addMember,
	addPet,
	chooseShelter,
	editMember,
	expectHealthy,
	expectStep,
	fictitiousNationalId,
	fictitiousPhone,
	fillAddress,
	fillEmergencyContact,
	fillMember,
	invalidFields,
	memberCard,
	memberRows,
	mockSystemBanner,
	nextButton,
	nextStep,
	openMemberFold,
	openMoreDetails,
	openPets,
	openPreRegister,
	pickSearchSelect,
	primaryCard,
	closeMemberPage,
	closePetPage,
	shelterSearch,
	specificShelterChoice,
	stepAlert,
	submitButton,
	toContactStep,
	unassignedChoice,
	walkTo,
	watchPage,
	withBrokenChecksum,
	wizard,
	type MemberInput,
	type PageHealth
} from './helpers/pre-register';
import {
	forgetCreatedShelter,
	getUnassignedRegistration,
	listUnassignedRegistrations,
	purgeCreatedData,
	recordCreatedQueueId,
	recordCreatedShelter,
	teardownShelter,
	waitForProjection
} from './helpers/public-cleanup';
import { suspendRecaptcha } from './helpers/recaptcha-lease';
import { createShelterViaUi } from './helpers/staff-ui';

/** Id of this spec's created-data ledger (see helpers/public-cleanup.ts). */
const LEDGER_SUITE = 'public-pre-register-flow';

// ------------------------------------------------------------------ fixtures

/**
 * Every test collects `pageerror` + console error/warning and asserts the list is empty at
 * the end (covers OBS-05). Tests that provoke a failing request on purpose declare the
 * console noise that comes with it via `health.allow(...)`.
 */
const test = base.extend<{ health: PageHealth & { allow(...patterns: RegExp[]): void } }>({
	health: [
		async ({ page }, use) => {
			const base = watchPage(page);
			const allowed: RegExp[] = [];
			await use(
				Object.assign(base, {
					allow: (...patterns: RegExp[]) => void allowed.push(...patterns)
				})
			);
			const unexpected = base.problems.filter((p) => !allowed.some((re) => re.test(p)));
			expect(unexpected, `console / page errors:\n${unexpected.join('\n')}`).toEqual([]);
		},
		{ auto: true }
	]
});

const NO_BANNER = async (page: Page) => mockSystemBanner(page, false);

/**
 * ThaiD is not under test here and its flag differs per environment (staging: ON, local: OFF).
 * The render-contract snapshots (R4 / R5) mock it OFF so they never depend on that flag.
 */
const NO_THAID = async (page: Page) =>
	page.route('**/api/public/v1/thaid/status', (route) =>
		route.fulfill({ json: { enabled: false, isDev: false, mode: 'real' } })
	);

/**
 * Teardown (`purgeCreatedData`) lists and deletes central-queue documents through FastAPI's
 * staff routes, which have no browser-facing BFF. On a remote target they are reachable only
 * through `E2E_FASTAPI_URL` (staging: `https://<host>/public-api`); without it every write here
 * would leave data behind, so the live-write groups stay read-only instead.
 */
const CAN_WRITE = TARGET_CAN_WRITE && (!IS_REMOTE || Boolean(process.env.E2E_FASTAPI_URL));
const READ_ONLY_REASON = TARGET_CAN_WRITE
	? 'E2E_FASTAPI_URL is not set — teardown cannot reach the central queue on this target'
	: TARGET_READ_ONLY_REASON;

/** Identity of this run — the last name carries the run id so teardown can find it. */
const LAST_NAME = `ทดสอบ${RUN_ID}`;
const HEAD_ID = fictitiousNationalId(Number.parseInt(RUN_ID, 36) % 1e11);
const MEMBER2_ID = fictitiousNationalId((Number.parseInt(RUN_ID, 36) + 1) % 1e11);
const HEAD_PHONE = fictitiousPhone();
const EMERGENCY_PHONE = fictitiousPhone(7);

const createdQueueIds = new Set<string>();
let shelterCode: string | undefined;
/** Set once a W test starts writing, so read-only / mocked runs never need the admin APIs. */
let liveWritesStarted = false;

/** Everything the run created is gone — queue documents, and the W5 shelter in CouchDB. */
test.afterAll(async () => {
	test.setTimeout(180_000);
	if (!CAN_WRITE || !liveWritesStarted) return;
	await purgeCreatedData(LEDGER_SUITE, LAST_NAME, createdQueueIds);
});

// =============================================================== N — navigation

test.describe(
	'Pre-register: navigation (N)',
	{ tag: ['@pre-register', '@smoke', '@release', '@prod'] },
	() => {
		test('N1 the landing page links to /pre-register and the hero CTA opens the central queue', async ({
			page
		}) => {
			await page.goto('/');
			const links = page.locator('a[href="/pre-register"]');
			await expect(links).toHaveCount(3);
			await expect(links.filter({ visible: true })).toHaveCount(2);

			await page
				.locator('main header')
				.getByRole('link', { name: 'ลงทะเบียนล่วงหน้า', exact: true })
				.click();
			await expect(page).toHaveURL(/\/pre-register\?shelter=unassigned$/);
			await expect(page).toHaveTitle('ลงทะเบียนล่วงหน้า | SmartShelter');
			await expect(
				page.getByRole('heading', { name: 'ลงทะเบียนล่วงหน้า', level: 1 })
			).toBeVisible();
			await expectStep(page, 'shelter');
			await expect(unassignedChoice(page)).toHaveAttribute('aria-checked', 'true');

			await page.goto('/');
			await page
				.getByRole('banner')
				.getByRole('link', { name: 'ลงทะเบียนล่วงหน้า', exact: true })
				.click();
			await expect(page).toHaveURL(/\/pre-register/);
		});

		test('N2 the shelter search offers the queue and never a closed / non-accepting shelter', async ({
			page
		}) => {
			const res = await page.request.get('/api/public/v1/shelters');
			expect(res.ok()).toBe(true);
			const { shelters } = (await res.json()) as {
				shelters: {
					code: string;
					name: string;
					status: string;
					accepts_pre_registration?: boolean;
				}[];
			};
			const bookable = shelters.filter(
				(s) => s.status.toLowerCase() !== 'closed' && s.accepts_pre_registration === true
			);
			const hidden = shelters.filter((s) => !bookable.includes(s));

			await openPreRegister(page);
			await expect(unassignedChoice(page)).toHaveAttribute('aria-checked', 'true');
			await specificShelterChoice(page).click();
			const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
			const optionNamed = (name: string) => new RegExp(`^\\s*${escapeRegExp(name)}(?=\\s|$)`);
			const searchDone = page.getByText(/^ไม่พบศูนย์ที่ตรงกับ|^พบ \d+ ศูนย์/);
			for (const s of bookable.slice(0, 3)) {
				await shelterSearch(page).fill(s.name);
				await expect(searchDone).toBeVisible();
				await expect(page.getByRole('option').filter({ hasText: optionNamed(s.name) })).toHaveCount(
					1
				);
			}
			for (const s of hidden.slice(0, 3)) {
				await shelterSearch(page).fill(s.name);
				await expect(searchDone).toBeVisible();
				await expect(page.getByRole('option').filter({ hasText: optionNamed(s.name) })).toHaveCount(
					0
				);
			}
		});
	}
);

// =============================================================== R — render contract

test.describe('Pre-register: render contract (R)', { tag: ['@pre-register', '@smoke'] }, () => {
	test('R1 the page skeleton is fully rendered', async ({ page }) => {
		await NO_BANNER(page);
		await openPreRegister(page);

		await expect(page.getByRole('heading', { name: 'ลงทะเบียนล่วงหน้า', level: 1 })).toBeVisible();
		await expect(page.getByRole('link', { name: 'กลับหน้าหลัก' })).toBeVisible();
		await expect(page.getByRole('button', { name: 'ลงทะเบียนใหม่' })).toBeVisible();
		await expect(page.getByRole('button', { name: 'ใบลงทะเบียนของฉัน' })).toBeVisible();

		const rail = page.getByRole('navigation', { name: 'ขั้นตอนการลงทะเบียน' });
		await expect(rail).toBeVisible();
		await expect(rail.getByRole('listitem')).toHaveCount(6);
		await expect(rail.locator('[aria-current="step"]')).toContainText('ศูนย์พักพิง');

		await expect(unassignedChoice(page)).toHaveAttribute('aria-checked', 'true');
		await expect(specificShelterChoice(page)).toHaveAttribute('aria-checked', 'false');
		await expect(
			page.getByText(
				'การลงทะเบียนล่วงหน้าเป็นการบันทึกข้อมูลเพื่ออำนวยความสะดวกเท่านั้น ไม่ได้เป็นการรับประกันที่พัก สมาชิกทุกคนยังต้องผ่านการคัดกรองที่ศูนย์พักพิง'
			)
		).toBeVisible();

		// #1659: no summary column beside the steps.
		await expect(page.getByRole('complementary')).toHaveCount(0);

		await expect(nextButton(page)).toBeVisible();
		await expect(page.getByRole('button', { name: SUBMIT_LABEL })).toHaveCount(0);
	});

	test('R2 every primary-contact and address control is rendered, enabled and labelled', async ({
		page
	}) => {
		await NO_BANNER(page);
		await openPreRegister(page);
		await toContactStep(page);

		const card = primaryCard(page);
		await expect(page.locator('#member-0-nickname')).toHaveCount(0);
		const inputs = card.locator('input:not([type="hidden"]):not([type="file"])');
		await expect(inputs.first()).toHaveAttribute('id', 'member-0-first-name');
		const memberControls: [string, string][] = [
			['#member-0-first-name', 'ชื่อ *'],
			['#member-0-last-name', 'นามสกุล'],
			['#member-0-card-number', 'เลขที่บัตรประจำตัว'],
			['#member-0-birth-year', 'ปีเกิด (พ.ศ.)'],
			['#member-0-age', 'อายุ (ปี)'],
			['#member-0-country', 'สัญชาติ *'],
			['#member-0-phone', 'เบอร์โทรศัพท์ *']
		];
		for (const [selector, label] of memberControls) {
			const control = card.locator(selector);
			await expect(control, selector).toBeVisible();
			await expect(control, selector).toBeEnabled();
			await expect(card.getByLabel(label, { exact: true }), `label ${label}`).toHaveAttribute(
				'id',
				selector.slice(1)
			);
		}
		await expect(card.getByRole('radio', { name: 'ชาย' })).toHaveAttribute(
			'id',
			'member-0-gender-male'
		);
		await expect(card.getByRole('radio', { name: 'หญิง' })).toHaveAttribute(
			'id',
			'member-0-gender-female'
		);
		await expect(card.getByRole('radiogroup', { name: /เพศ/ })).toBeVisible();
		await expect(card.getByRole('button', { name: 'ประเภทบัตรประจำตัว' })).toBeEnabled();
		await expect(card.getByRole('button', { name: 'ศาสนา', exact: true })).toBeVisible();
		await expect(
			card.getByRole('group', { name: 'สลับปฏิทินปีเกิด' }).getByRole('button')
		).toHaveText(['พ.ศ.', 'ค.ศ.']);
		await expect(page.locator('#member-0-no-phone')).toHaveCount(0);

		await fillMember(page, 0, BASE_HEAD);
		await nextStep(page);
		await expectStep(page, 'address');
		const addressControls: [string, string][] = [
			['#housing-type', 'ประเภทที่อยู่อาศัย'],
			['#residence-landmark', 'จุดสังเกตที่อยู่'],
			['#address-no', 'บ้านเลขที่ *'],
			['#village-no', 'หมู่ที่ / ตรอก / ซอย / ถนน'],
			['#province', 'จังหวัด *']
		];
		for (const [selector, label] of addressControls) {
			const control = page.locator(selector);
			await expect(control, selector).toBeVisible();
			await expect(control, selector).toBeEnabled();
			await expect(page.getByLabel(label, { exact: true }), `label ${label}`).toHaveAttribute(
				'id',
				selector.slice(1)
			);
		}
		await expect(page.locator('#district')).toBeDisabled();
		await expect(page.locator('#subdistrict')).toBeDisabled();
		await expect(page.locator('#postal_code')).toBeDisabled();
		await pickSearchSelect(page, 'province', 'สงขลา');
		await expect(page.locator('#district')).toBeEnabled();
		await pickSearchSelect(page, 'district', 'หาดใหญ่');
		await expect(page.locator('#subdistrict')).toBeEnabled();
		await expect(page.getByRole('button', { name: 'ใช้ตำแหน่งปัจจุบัน' })).toBeEnabled();
	});

	test('R2 the member editor shows vulnerable groups, special needs and more details', async ({
		page
	}) => {
		await NO_BANNER(page);
		await openPreRegister(page);
		await walkTo(page, 'members');
		await editMember(page, 1);
		const card = primaryCard(page);

		const groups: [string, string][] = [
			['bedridden', 'ผู้ป่วยติดเตียง'],
			['dialysis', 'ผู้ป่วยฟอกไต'],
			['wheelchair', 'ผู้ใช้วีลแชร์'],
			['psychiatric', 'ผู้ป่วยจิตเวช'],
			['elderly_dependent', 'ผู้สูงอายุช่วยเหลือตัวเองไม่ได้'],
			['infant', 'ทารก'],
			['young_child', 'เด็กเล็ก'],
			['pregnant', 'สตรีมีครรภ์'],
			['vision_impaired', 'ผู้พิการทางการมองเห็น'],
			['hearing_impaired', 'ผู้พิการทางการได้ยิน'],
			['disability_other', 'ผู้พิการ (อื่นๆ / ไม่ระบุรายละเอียด)'],
			['chronic_illness', 'ผู้มีโรคประจำตัว/เรื้อรัง']
		];
		for (const [code, label] of groups) {
			const chip = page.locator(`#vg-0-${code}`);
			await expect(chip, code).toBeEnabled();
			await expect(chip, code).toHaveAttribute('aria-pressed', 'false');
			await expect(chip, code).toHaveText(label);
		}
		await expect(card.locator('[id^="vg-0-"][aria-pressed]')).toHaveCount(12);
		await page.locator('#vg-0-disability_other').click();
		await expect(page.locator('#vg-0-disability_other')).toHaveAttribute('aria-pressed', 'true');
		await expect(page.locator('#vg-0-disability-detail')).toBeVisible();

		await openMemberFold(card, 'ความต้องการพิเศษ');
		for (const need of [
			'ใช้วีลแชร์',
			'ผู้ป่วยติดเตียง',
			'ใช้ออกซิเจน',
			'หญิงตั้งครรภ์',
			'ทารก/เด็กเล็ก',
			'ผู้พิการทางการมองเห็น',
			'ผู้พิการทางการได้ยิน',
			'มีภาวะพึ่งพิงสูง'
		]) {
			await expect(card.getByRole('checkbox', { name: need, exact: true }), need).toBeEnabled();
		}
		const custom = card.getByPlaceholder('ระบุความต้องการอื่นๆ (ถ้ามี)');
		await expect(custom).toBeEnabled();
		await expect(card.getByRole('button', { name: 'เพิ่ม', exact: true })).toBeDisabled();
		await custom.fill('ต้องการเตียงเสริม');
		await expect(card.getByRole('button', { name: 'เพิ่ม', exact: true })).toBeEnabled();

		await openMoreDetails(card);
		for (const [selector, label] of [
			['#emergency-name', 'ชื่อผู้ติดต่อฉุกเฉิน'],
			['#emergency-phone', 'เบอร์โทรศัพท์'],
			['#emergency-relation', 'ความสัมพันธ์']
		]) {
			await expect(page.locator(selector), selector).toBeEnabled();
			await expect(card.getByLabel(label, { exact: true }).last(), label).toHaveAttribute(
				'id',
				selector.slice(1)
			);
		}
	});

	test('R2 the pets step asks first, then offers dog / cat / other and their editor', async ({
		page
	}) => {
		await NO_BANNER(page);
		await openPreRegister(page);
		await walkTo(page, 'pets');
		const pets = page.locator('#unified-pets');
		await expect(page.getByRole('radio', { name: 'ไม่มี', exact: true })).toBeVisible();
		await openPets(page);
		for (const label of ['สุนัข', 'แมว', 'สัตว์อื่นๆ']) {
			await expect(pets.getByRole('button', { name: label, exact: true }), label).toBeEnabled();
		}
		await expect(pets.getByText('ยังไม่มีสัตว์เลี้ยงในรายการ กรุณากดเพิ่มด้านล่าง')).toBeVisible();

		await addPet(page, 'แมว');
		await expect(pets.getByText('สัตว์เลี้ยงตัวที่ 1', { exact: true })).toBeVisible();
		await expect(pets.getByPlaceholder('เช่น ถุงเงิน เจ้าส้ม บ๊อบบี้')).toBeEnabled();
		await expect(pets.getByPlaceholder(/มีโรคประจำตัว/)).toBeEnabled();
		await expect(pets.getByRole('checkbox', { name: 'มีกรง สายจูง ตะกร้า' })).toBeEnabled();
		await closePetPage(page);
		await expect(page.getByTestId('wizard-pet-row')).toHaveCount(1);

		await addPet(page, 'สัตว์อื่นๆ');
		await expect(pets.getByPlaceholder('เช่น นกแก้ว กระต่าย ชูก้าไรเดอร์')).toBeEnabled();
	});

	test('R2 member 2 has the same field set and the consent waits on the review step', async ({
		page
	}) => {
		await NO_BANNER(page);
		await openPreRegister(page);
		await walkTo(page, 'members');
		await addMember(page);
		const card = memberCard(page, 2);
		await expect(card).toBeVisible();
		await expect(card.locator('#member-1-nickname')).toHaveCount(0);
		await openMoreDetails(card);
		for (const field of [
			'first-name',
			'last-name',
			'card-number',
			'birth-year',
			'age',
			'country',
			'gender-male',
			'gender-female'
		]) {
			const control = card.locator(`#member-1-${field}`);
			await expect(control, field).toBeVisible();
			await expect(control, field).toBeEnabled();
		}
		await expect(card.getByRole('checkbox', { name: 'ไม่มีเบอร์โทรศัพท์' })).not.toBeChecked();
		await expect(card.locator('#member-1-phone')).toBeEnabled();
		await card.getByRole('checkbox', { name: 'ไม่มีเบอร์โทรศัพท์' }).check();
		await expect(card.locator('#member-1-phone')).toBeDisabled();
		await expect(card.getByRole('button', { name: /^ความต้องการพิเศษ/ })).toBeVisible();
		await card.getByRole('button', { name: 'ลบ' }).click();
		await expect(memberRows(page)).toHaveCount(1);

		await nextStep(page);
		await expectStep(page, 'pets');
		await nextStep(page);
		await expectStep(page, 'review');
		const consent = page.getByRole('checkbox', { name: CONSENT_MAIN_LABEL });
		await expect(consent).toBeEnabled();
		await expect(consent).toBeChecked();
		await expect(page.getByRole('checkbox', { name: CONSENT_COPY.health.short })).toBeChecked();
		await expect(page.getByRole('checkbox', { name: CONSENT_COPY.search.short })).toBeChecked();
	});

	test('R3 every dropdown opens with its real options', async ({ page }) => {
		await NO_BANNER(page);
		await openPreRegister(page);
		await toContactStep(page);

		const card = primaryCard(page);
		await card.getByRole('button', { name: 'ประเภทบัตรประจำตัว' }).click();
		await expect(page.getByRole('option')).toHaveText([
			'เลขประจำตัวประชาชน',
			'หนังสือเดินทาง',
			'บัตรประจำตัวคนซึ่งไม่มีสัญชาติไทย',
			'บัตรประเภทอื่น',
			'ไม่มีบัตร'
		]);
		await page.keyboard.press('Escape');

		await card.getByRole('button', { name: 'ศาสนา', exact: true }).click();
		await expect(page.getByRole('option')).toHaveText([
			'พุทธ',
			'อิสลาม',
			'คริสต์',
			'อื่นๆ (ระบุ)',
			'ไม่ระบุ'
		]);
		await page.keyboard.press('Escape');

		await page.locator('#member-0-country').click();
		await expect(page.getByRole('button', { name: 'ไทย', exact: true }).first()).toBeVisible();
		await page.keyboard.press('Escape');

		await fillMember(page, 0, BASE_HEAD);
		await nextStep(page);
		await expectStep(page, 'address');
		await page.locator('#housing-type').click();
		await expect(page.getByRole('option')).toHaveText([
			'บ้านตนเอง',
			'บ้านเช่า',
			'คอนโด',
			'อะพาร์ตเมนต์ / หอพัก',
			'ไร้ที่อยู่อาศัยเป็นหลักแหล่ง (ไม่มีบ้านเลขที่หรือที่อยู่ที่แน่ชัด)'
		]);
		await page.getByRole('option', { name: /^ไร้ที่อยู่อาศัย/ }).click();
		const housing = page.locator('#housing-type');
		await expect(housing).toHaveAccessibleName('ประเภทที่อยู่อาศัย');
		await expect(housing).toHaveText(
			'ไร้ที่อยู่อาศัยเป็นหลักแหล่ง (ไม่มีบ้านเลขที่หรือที่อยู่ที่แน่ชัด)'
		);
		await expect(housing.locator('[title]')).toHaveCount(0);

		await page.locator('#province').click();
		await expect(page.getByRole('button', { name: 'สงขลา', exact: true })).toBeVisible();
	});

	test('R4 no field is flagged before Next; Next on an empty step flags it and says how many', async ({
		page
	}) => {
		await NO_BANNER(page);
		await NO_THAID(page);
		await openPreRegister(page);
		await toContactStep(page);
		await expect(invalidFields(page)).toHaveCount(0);
		await expect(stepAlert(page)).toHaveCount(0);

		await nextStep(page);
		await expect(stepAlert(page)).toHaveText(/แก้ไข \d+ ช่องก่อนดำเนินการต่อ$/);
		expect(await invalidFields(page).count()).toBeGreaterThan(0);
		await expectStep(page, 'contact');
	});

	for (const viewport of [
		{ name: 'desktop', width: 1440, height: 900 },
		{ name: 'mobile', width: 390, height: 844 }
	]) {
		test(`R5 ${viewport.name}: the wizard renders its progress and the error state`, async ({
			page
		}) => {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await NO_BANNER(page);
			await NO_THAID(page);
			await openPreRegister(page);

			await expect(
				page.getByRole('heading', { name: 'ลงทะเบียนล่วงหน้า', level: 1 })
			).toBeVisible();
			const progress =
				viewport.width < 1024
					? page.getByRole('progressbar', { name: 'ขั้นที่ 1 จาก 6' })
					: page.getByRole('navigation', { name: 'ขั้นตอนการลงทะเบียน' });
			await expect(progress).toBeVisible();
			await expect(nextButton(page)).toBeVisible();

			await toContactStep(page);
			await expect(primaryCard(page)).toBeVisible();
			await nextStep(page);
			await expect(stepAlert(page)).toBeVisible();
			expect(await invalidFields(page).count()).toBeGreaterThan(0);
		});
	}

	test('R6 the page loads and every step fills without errors or failed requests', async ({
		page,
		health
	}) => {
		await NO_BANNER(page);
		await openPreRegister(page);
		await page.waitForLoadState('networkidle');
		await walkTo(page, 'members', { head: { phone: fictitiousPhone() } });
		await addMember(page);
		await fillMember(page, 1, { firstName: 'สมาชิก', gender: 'female' });
		await page.locator('#member-1-no-phone').click();
		await closeMemberPage(page);
		await nextStep(page);
		await expectStep(page, 'pets');
		await addPet(page, 'แมว');
		await closePetPage(page);
		await page.getByRole('button', { name: 'ใบลงทะเบียนของฉัน' }).click();
		await expect(page.getByRole('heading', { name: 'ใบลงทะเบียนของฉัน', level: 2 })).toBeVisible();
		await page.waitForLoadState('networkidle');
		expectHealthy(health);
		expect(health.registrationWrites).toEqual([]);
	});
});

// =============================================================== V — validation gates

/** The error sits in a `p.text-destructive` inside one of the field's own wrappers. */
async function messageUnderField(field: Locator, message: string): Promise<boolean> {
	return field.evaluate((el, text) => {
		let node: HTMLElement | null = el as HTMLElement;
		for (let depth = 0; node && depth < 5; depth++, node = node.parentElement) {
			const hit = [...node.querySelectorAll('p.text-destructive')].some(
				(p) => p.textContent?.trim() === text
			);
			if (hit) return true;
		}
		return false;
	}, message);
}

async function settleScroll(page: Page): Promise<void> {
	let last = -1;
	await expect
		.poll(
			async () => {
				const y = await page.evaluate(() => window.scrollY);
				const settled = y === last;
				last = y;
				return settled;
			},
			{ intervals: [250] }
		)
		.toBe(true);
}

async function focusIsWithin(field: Locator): Promise<boolean> {
	return field.evaluate(
		(el) => el === document.activeElement || el.contains(document.activeElement)
	);
}

const toasts = (page: Page) => page.locator('[data-sonner-toast]');

test.describe('Pre-register: validation gates (V)', { tag: ['@pre-register', '@smoke'] }, () => {
	test('V1 the confirm button is disabled while a required consent is unticked; an empty step sends nothing', async ({
		page,
		health
	}) => {
		await openPreRegister(page);
		await toContactStep(page);
		await nextStep(page);
		await expect(stepAlert(page)).toBeVisible();
		await expect(page.locator('#member-0-first-name')).toBeFocused();
		expect(health.registrationWrites).toEqual([]);

		await fillMember(page, 0, BASE_HEAD);
		await nextStep(page);
		await fillAddress(page);
		await nextStep(page);
		await nextStep(page);
		await nextStep(page);
		await expectStep(page, 'review');
		await expect(page.getByRole('button', { name: SUBMIT_LABEL })).toHaveCount(1);
		await expect(submitButton(page)).toBeEnabled();

		await page.getByRole('checkbox', { name: CONSENT_COPY.health.short }).uncheck();
		await expect(submitButton(page)).toBeDisabled();
		await expect(page.getByTestId('wizard-footer')).toContainText(
			'ยินยอมให้เก็บข้อมูลสุขภาพก่อนบันทึก'
		);

		await page.getByRole('checkbox', { name: CONSENT_COPY.health.short }).check();
		await expect(submitButton(page)).toBeEnabled();
		await page.getByRole('checkbox', { name: CONSENT_MAIN_LABEL }).uncheck();
		await expect(submitButton(page)).toBeDisabled();
		await expect(page.getByTestId('wizard-footer')).toContainText(
			'ยอมรับข้อตกลงและนโยบายความเป็นส่วนตัวก่อนบันทึก'
		);
		expect(health.registrationWrites).toEqual([]);
	});

	test('V2 one Next reports wrong ID checksum + short phone together (gender is never an error), with no toast', async ({
		page,
		health
	}) => {
		await openPreRegister(page);
		await toContactStep(page);
		await fillMember(page, 0, {
			firstName: 'ทดสอบ',
			nationalId: withBrokenChecksum(fictitiousNationalId(12345)),
			phone: '0812'
		});
		await nextStep(page);

		const expected: [Locator, string][] = [
			[
				page.locator('#member-0-card-number'),
				'เลขบัตรประชาชนไม่ถูกต้อง (ตรวจสอบหลักสุดท้ายอีกครั้ง)'
			],
			[page.locator('#member-0-phone'), HEAD_PHONE_INVALID]
		];
		for (const [field, message] of expected) {
			await expect(field).toHaveAttribute('aria-invalid', 'true');
			expect(await messageUnderField(field, message), message).toBe(true);
		}
		await expect(stepAlert(page)).toHaveText('กรุณาแก้ไข 2 ช่องก่อนดำเนินการต่อ');
		await expect(radiogroup(page)).not.toHaveAttribute('aria-invalid', 'true');
		await expect(page.getByText('กรุณาเลือกเพศ')).toHaveCount(0);
		await expect(toasts(page)).toHaveCount(0);
		expect(health.registrationWrites).toEqual([]);
	});

	test('V3 province → district → subdistrict cascade from real data fills the postal code', async ({
		page
	}) => {
		await openPreRegister(page);
		await walkTo(page, 'address');
		await pickSearchSelect(page, 'province', 'สงขลา');
		await expect(page.locator('#province')).toContainText('สงขลา');
		await pickSearchSelect(page, 'district', 'หาดใหญ่');
		await expect(page.locator('#district')).toContainText('หาดใหญ่');
		await expect(page.locator('#postal_code')).toHaveValue('');
		await pickSearchSelect(page, 'subdistrict', 'คอหงส์');
		await expect(page.locator('#subdistrict')).toContainText('คอหงส์');
		await expect(page.locator('#postal_code')).toHaveValue('90110');

		await pickSearchSelect(page, 'province', 'ปัตตานี');
		await expect(page.locator('#district')).not.toContainText('หาดใหญ่');
		await expect(page.locator('#postal_code')).toHaveValue('');
	});
});

// =============================================================== E — error matrix

interface ErrorRow {
	id: string;
	/** Literal message shown under the field. */
	message: string;
	prepare: (page: Page) => Promise<void>;
	field: (page: Page) => Locator;
	alert?: RegExp;
}

const currentBE = new Date().getFullYear() + 543;
const currentCE = new Date().getFullYear();
const HEAD_PHONE_REQUIRED = 'กรุณากรอกเบอร์โทรศัพท์ 10 หลักของผู้ติดต่อหลัก';
const HEAD_PHONE_INVALID = 'เบอร์โทรต้องเป็นตัวเลข 10 หลัก ขึ้นต้นด้วย 0';

const radiogroup = (page: Page, card: Locator = primaryCard(page)) =>
	card.getByRole('radiogroup', { name: /เพศ/ });

const onContact =
	(head: MemberInput, extra?: (page: Page) => Promise<void>) => async (page: Page) => {
		await toContactStep(page);
		await fillMember(page, 0, { ...BASE_HEAD, ...head });
		await extra?.(page);
	};

const onAddress =
	(fill: (page: Page) => Promise<void>) =>
	async (page: Page): Promise<void> => {
		await walkTo(page, 'address');
		await fill(page);
	};

const asDorm = async (page: Page) => {
	await page.locator('#housing-type').click();
	await page.getByRole('option', { name: 'อะพาร์ตเมนต์ / หอพัก' }).click();
	await fillAddress(page, { houseNo: '' });
};

const ERROR_ROWS: ErrorRow[] = [
	{
		id: 'E01',
		message: 'กรุณากรอกบ้านเลขที่',
		prepare: onAddress((page) => fillAddress(page, { houseNo: '' })),
		field: (page) => page.locator('#address-no')
	},
	{
		id: 'E01b',
		message: 'กรุณาเลือกจังหวัด',
		prepare: onAddress((page) => page.locator('#address-no').fill('123/45')),
		field: (page) => page.locator('#province')
	},
	{
		id: 'E02',
		message: 'กรุณากรอกชื่อ',
		prepare: onContact({ firstName: '' }),
		field: (page) => page.locator('#member-0-first-name')
	},
	{
		id: 'E04',
		message: 'เลขบัตรประชาชนไม่ถูกต้อง (ตรวจสอบหลักสุดท้ายอีกครั้ง)',
		prepare: onContact({ nationalId: withBrokenChecksum(fictitiousNationalId(424242)) }),
		field: (page) => page.locator('#member-0-card-number')
	},
	{
		id: 'E05',
		message: 'เลขประจำตัวประชาชนต้องมี 13 หลัก',
		prepare: onContact({ nationalId: fictitiousNationalId(424242).slice(0, 12) }),
		field: (page) => page.locator('#member-0-card-number')
	},
	{
		id: 'E06',
		message: HEAD_PHONE_REQUIRED,
		prepare: onContact({ phone: '' }),
		field: (page) => page.locator('#member-0-phone')
	},
	{
		id: 'E07',
		message: HEAD_PHONE_INVALID,
		prepare: onContact({ phone: '0812' }),
		field: (page) => page.locator('#member-0-phone')
	},
	{
		id: 'E08',
		message: 'กรุณากรอกเบอร์ติดต่อฉุกเฉินให้ครบ 10 หลัก',
		prepare: async (page) => {
			await walkTo(page, 'members');
			await fillEmergencyContact(
				page,
				{ name: 'ผู้ติดต่อ', phone: '12', relation: 'ญาติ' },
				{ save: false }
			);
		},
		field: (page) => page.locator('#emergency-phone'),
		alert: /แก้ไข \d+ ช่องก่อนบันทึก$/
	},
	{
		id: 'E09',
		message: 'กรุณากรอกชื่อ-นามสกุลผู้ติดต่อฉุกเฉิน',
		prepare: async (page) => {
			await walkTo(page, 'members');
			await fillEmergencyContact(
				page,
				{ name: '', phone: '0812345678', relation: 'ญาติ' },
				{ save: false }
			);
		},
		field: (page) => page.locator('#emergency-name'),
		alert: /แก้ไข \d+ ช่องก่อนบันทึก$/
	},
	{
		id: 'E10',
		message: 'กรุณาระบุความสัมพันธ์ของผู้ติดต่อฉุกเฉิน',
		prepare: async (page) => {
			await walkTo(page, 'members');
			await fillEmergencyContact(
				page,
				{ name: 'ผู้ติดต่อ', phone: '0812345678', relation: '' },
				{ save: false }
			);
		},
		field: (page) => page.locator('#emergency-relation'),
		alert: /แก้ไข \d+ ช่องก่อนบันทึก$/
	},
	{
		id: 'E11',
		message: 'กรุณากรอกปีเกิด 4 หลัก',
		prepare: onContact({ birthYear: '254' }),
		field: (page) => page.locator('#member-0-birth-year')
	},
	{
		id: 'E12',
		message: `ปีเกิด (พ.ศ.) ต้องอยู่ระหว่าง ${currentBE - 150}–${currentBE}`,
		prepare: onContact({ birthYear: '2300' }),
		field: (page) => page.locator('#member-0-birth-year')
	},
	{
		id: 'E13',
		message: `ปีเกิด (ค.ศ.) ต้องอยู่ระหว่าง ${currentCE - 150}–${currentCE}`,
		prepare: onContact({}, async (page) => {
			await primaryCard(page).getByRole('button', { name: 'ค.ศ.', exact: true }).click();
			await page.locator('#member-0-birth-year').fill('1700');
		}),
		field: (page) => page.locator('#member-0-birth-year')
	},
	{
		id: 'E14',
		message: 'อายุต้องไม่เกิน 150 ปี',
		prepare: onContact({ age: '151' }),
		field: (page) => page.locator('#member-0-age')
	},
	{
		id: 'E15',
		message: 'กรุณาระบุศาสนา',
		prepare: onContact({}, async (page) => {
			await primaryCard(page).getByRole('button', { name: 'ศาสนา', exact: true }).click();
			await page.getByRole('option', { name: 'อื่นๆ (ระบุ)' }).click();
			await expect(page.locator('#member-0-religion-other')).toBeVisible();
		}),
		field: (page) => page.locator('#member-0-religion-other')
	},
	{
		id: 'E16',
		message: 'กรุณากรอกชื่อ',
		prepare: async (page) => {
			await walkTo(page, 'members');
			await addMember(page);
		},
		field: (page) => memberCard(page, 2).locator('#member-1-first-name'),
		alert: /แก้ไข \d+ ช่องก่อนบันทึก$/
	},
	{
		id: 'E18',
		message: 'กรุณาระบุชนิดสัตว์เมื่อเลือกอื่นๆ',
		prepare: async (page) => {
			await walkTo(page, 'pets');
			await addPet(page, 'สัตว์อื่นๆ');
		},
		field: (page) => page.getByPlaceholder('เช่น นกแก้ว กระต่าย ชูก้าไรเดอร์'),
		alert: /แก้ไข \d+ ช่องก่อนบันทึก$/
	},
	{
		id: 'E19',
		message: 'กรุณากรอกชื่อหอพัก',
		prepare: onAddress(async (page) => {
			await asDorm(page);
			await page.locator('#dorm-room').fill('305');
		}),
		field: (page) => page.locator('#dorm-name')
	},
	{
		id: 'E20',
		message: 'กรุณากรอกเลขห้อง',
		prepare: onAddress(async (page) => {
			await asDorm(page);
			await page.locator('#dorm-name').fill('หอพักสุขใจ');
		}),
		field: (page) => page.locator('#dorm-room')
	},
	{
		id: 'E21',
		message: 'ที่พักแบบไร้บ้านเลขที่ต้องมีจุดสังเกตหรือที่ตั้งครบ',
		prepare: onAddress(async (page) => {
			await page.locator('#housing-type').click();
			await page.getByRole('option', { name: /^ไร้ที่อยู่อาศัย/ }).click();
		}),
		field: (page) => page.locator('#residence-landmark')
	},
	{
		id: 'E22',
		message: 'ลงทะเบียนได้สูงสุด 20 คนต่อครั้ง',
		prepare: async (page) => {
			await walkTo(page, 'members');
			for (let i = 1; i <= 20; i++) {
				await addMember(page);
				await page.locator(`#member-${i}-first-name`).fill(`สมาชิก${i}`);
				await page.locator(`#member-${i}-no-phone`).click();
				await closeMemberPage(page);
			}
			await expect(memberRows(page)).toHaveCount(21);
		},
		field: (page) => page.getByRole('button', { name: 'เพิ่มสมาชิก', exact: true })
	}
];

test.describe('Pre-register: error matrix (E)', { tag: ['@pre-register', '@smoke'] }, () => {
	for (const row of ERROR_ROWS) {
		test(`${row.id} shows "${row.message}"`, async ({ page, health }) => {
			test.setTimeout(row.id === 'E22' ? 240_000 : 60_000);
			await NO_BANNER(page);
			await openPreRegister(page);
			await row.prepare(page);
			await expect(page.locator('[aria-invalid="true"]')).toHaveCount(0);
			await nextStep(page);

			await expect(stepAlert(page)).toHaveText(row.alert ?? /แก้ไข \d+ ช่องก่อนดำเนินการต่อ$/);
			const field = row.field(page);
			await expect(field).toBeVisible();
			expect(await messageUnderField(field, row.message), `${row.id} inline`).toBe(true);
			await expect(field).toHaveAttribute('aria-invalid', 'true');
			const describedBy = await field.getAttribute('aria-describedby');
			expect(describedBy, `${row.id} aria-describedby`).toBeTruthy();
			await expect(page.locator(`[id="${describedBy}"]`)).toHaveText(row.message);
			await settleScroll(page);
			await expect.poll(() => focusIsWithin(field), `${row.id} focus`).toBe(true);
			await expect(toasts(page)).toHaveCount(0);
			expect(health.registrationWrites).toEqual([]);
		});
	}

	type QueueSubmitBody = { members: { first_name: string; gender: string | null }[] };

	/** Answer the queue POST locally and collect its JSON body — nothing is written upstream. */
	async function captureQueueSubmit(
		page: Page,
		health: { allow(...p: RegExp[]): void }
	): Promise<QueueSubmitBody[]> {
		health.allow(/500/);
		const bodies: QueueSubmitBody[] = [];
		await page.route('**/api/public/v1/unassigned-registrations', (route) => {
			if (route.request().method() !== 'POST') return route.continue();
			bodies.push(route.request().postDataJSON() as QueueSubmitBody);
			return route.fulfill({
				status: 500,
				contentType: 'application/json',
				body: JSON.stringify({ success: false, error: 'WRITE_FAILED' })
			});
		});
		return bodies;
	}

	async function expectUnspecifiedPreselected(card: Locator) {
		await expect(card.getByRole('radio', { name: 'ไม่ระบุ' })).toBeChecked();
		await expect(card.getByRole('radio', { name: 'ชาย' })).not.toBeChecked();
		await expect(card.getByRole('radio', { name: 'หญิง' })).not.toBeChecked();
	}

	const NO_RECAPTCHA = (page: Page) =>
		page.route('**/api/public/v1/recaptcha', (route) =>
			route.fulfill({ json: { enabled: false } })
		);

	test('E03 gender is optional — ไม่ระบุ preselected, Next not blocked, payload gender is null', async ({
		page,
		health
	}) => {
		await NO_BANNER(page);
		await NO_RECAPTCHA(page);
		await openPreRegister(page);
		const bodies = await captureQueueSubmit(page, health);
		await toContactStep(page);
		await expectUnspecifiedPreselected(primaryCard(page));
		await nextStep(page);
		await expect(radiogroup(page)).not.toHaveAttribute('aria-invalid', 'true');
		await fillMember(page, 0, { ...BASE_HEAD, gender: undefined });
		await nextStep(page);
		await expectStep(page, 'address');
		await fillAddress(page);
		await nextStep(page);
		await nextStep(page);
		await nextStep(page);
		await expectStep(page, 'review');
		await acceptDisclaimer(page);
		await submitButton(page).click();

		await expect.poll(() => bodies.length).toBe(1);
		expect(bodies[0].members[0].gender).toBeNull();
		await expect(page.getByText('กรุณาเลือกเพศ')).toHaveCount(0);
		expect(health.registrationWrites).toEqual(['POST /api/public/v1/unassigned-registrations']);
	});

	test('E17 gender is optional on member 2 — ไม่ระบุ preselected, payload gender is null', async ({
		page,
		health
	}) => {
		await NO_BANNER(page);
		await NO_RECAPTCHA(page);
		await openPreRegister(page);
		const bodies = await captureQueueSubmit(page, health);
		await walkTo(page, 'members');
		await addMember(page);
		await fillMember(page, 1, { firstName: 'สมาชิกสอง' });
		await expectUnspecifiedPreselected(memberCard(page, 2));
		await page.locator('#member-1-no-phone').click();
		await closeMemberPage(page);
		await expect(memberRows(page)).toHaveCount(2);
		await nextStep(page);
		await nextStep(page);
		await expectStep(page, 'review');
		await acceptDisclaimer(page);
		await submitButton(page).click();

		await expect.poll(() => bodies.length).toBe(1);
		expect(bodies[0].members.map((m) => m.gender)).toEqual(['male', null]);
		expect(health.registrationWrites).toEqual(['POST /api/public/v1/unassigned-registrations']);
	});

	test('E23 a phone with no family on record says a new family will be created', async ({
		page,
		health
	}) => {
		await page.route('**/api/public/v1/households/residence-match', (route) =>
			route.fulfill({ json: { matches: [] } })
		);
		await openPreRegister(page);
		await toContactStep(page);
		await page.locator('#member-0-phone').fill('0812345678');
		await expect(
			page.getByText('ไม่พบเบอร์โทรศัพท์นี้ในระบบ ระบบจะสร้างข้อมูลครอบครัวใหม่')
		).toBeVisible();
		await page.locator('#member-0-phone').fill('');
		await expect(
			page.getByText('ไม่พบเบอร์โทรศัพท์นี้ในระบบ ระบบจะสร้างข้อมูลครอบครัวใหม่')
		).toHaveCount(0);
		expect(health.registrationWrites).toEqual([]);
	});

	test('E24 a head phone that is neither complete nor blank is rejected for a joined family', async ({
		page,
		health
	}) => {
		await page.route('**/api/public/v1/households/residence-match', (route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					matches: [
						{
							match_token: 'e2e-join-token',
							landmark: 'บ้านทดสอบ E2E',
							is_in_shelter: false,
							primary_contact_masked: 'ส*** ใ****',
							member_count: 2,
							address: {
								housing_type: 'owned_house',
								address_no: '9/9',
								subdistrict: 'คอหงส์',
								district: 'หาดใหญ่',
								province: 'สงขลา',
								postal_code: '90110'
							}
						}
					]
				})
			})
		);
		await openPreRegister(page);
		await toContactStep(page);
		await page.locator('#member-0-phone').fill('0812345678');
		await page.getByRole('button', { name: 'เข้าร่วมครอบครัวนี้' }).click();
		await expect(page.getByText('จะเข้าร่วมครอบครัวที่มีอยู่แล้ว')).toBeVisible();

		await fillMember(page, 0, { firstName: 'ทดสอบ', gender: 'male', phone: '12' });
		await nextStep(page);
		const phone = page.locator('#member-0-phone');
		await expect(phone).toHaveAttribute('aria-invalid', 'true');
		expect(await messageUnderField(phone, HEAD_PHONE_INVALID)).toBe(true);
		await expect(stepAlert(page)).toBeVisible();
		expect(health.registrationWrites).toEqual([]);
	});

	test('fixing a field clears its error on the next Next while the others stay', async ({
		page
	}) => {
		await openPreRegister(page);
		await toContactStep(page);
		await fillMember(page, 0, { phone: '0812', nationalId: '123' });
		await nextStep(page);

		const first = page.locator('#member-0-first-name');
		const phone = page.locator('#member-0-phone');
		for (const field of [first, phone]) await expect(field).toHaveAttribute('aria-invalid', 'true');

		await first.fill('ทดสอบ');
		await nextStep(page);
		await expect(first).not.toHaveAttribute('aria-invalid', 'true');
		await expect(phone).toHaveAttribute('aria-invalid', 'true');

		await phone.fill('0899999999');
		await nextStep(page);
		await expect(phone).not.toHaveAttribute('aria-invalid', 'true');
		await expect(page.locator('#member-0-card-number')).toHaveAttribute('aria-invalid', 'true');
		await expect(stepAlert(page)).toHaveText('กรุณาแก้ไข 1 ช่องก่อนดำเนินการต่อ');
		await expectStep(page, 'contact');
	});

	test('a fixed field loses its error as soon as its value is valid, without another Next', async ({
		page
	}) => {
		await openPreRegister(page);
		await toContactStep(page);
		await fillMember(page, 0, { phone: '0812', nationalId: '123' });
		await expect(page.locator('[aria-invalid="true"]')).toHaveCount(0);
		await nextStep(page);

		const first = page.locator('#member-0-first-name');
		const phone = page.locator('#member-0-phone');
		const card = page.locator('#member-0-card-number');
		for (const field of [first, phone, card])
			await expect(field).toHaveAttribute('aria-invalid', 'true');

		await first.fill('ทดสอบ');
		await expect(first).not.toHaveAttribute('aria-invalid', 'true');
		expect(await messageUnderField(first, 'กรุณากรอกชื่อ')).toBe(false);
		await expect(phone).toHaveAttribute('aria-invalid', 'true');

		await phone.fill('089999');
		await expect(phone).toHaveAttribute('aria-invalid', 'true');
		await phone.fill('0899999999');
		await expect(phone).not.toHaveAttribute('aria-invalid', 'true');
		expect(await messageUnderField(phone, HEAD_PHONE_INVALID)).toBe(false);

		await expect(card).toHaveAttribute('aria-invalid', 'true');
		await expect(page.locator('[aria-invalid="true"]')).toHaveCount(1);
		await expect(stepAlert(page)).toHaveText('กรุณาแก้ไข 1 ช่องก่อนดำเนินการต่อ');

		await card.fill(fictitiousNationalId(424242));
		await expect(page.locator('[aria-invalid="true"]')).toHaveCount(0);
		await expect(stepAlert(page)).toHaveCount(0);
	});

	test('each address field clears its own error as soon as it is filled', async ({ page }) => {
		await openPreRegister(page);
		await walkTo(page, 'address');
		await nextStep(page);

		const address = page.locator('#address-no');
		const province = page.locator('#province');
		for (const field of [address, province])
			await expect(field).toHaveAttribute('aria-invalid', 'true');

		await address.fill('123/45');
		await expect(address).not.toHaveAttribute('aria-invalid', 'true');
		await pickSearchSelect(page, 'province', 'สงขลา');
		await expect(province).not.toHaveAttribute('aria-invalid', 'true');
		await expect(page.locator('#district')).toHaveAttribute('aria-invalid', 'true');
		await pickSearchSelect(page, 'district', 'หาดใหญ่');
		await pickSearchSelect(page, 'subdistrict', 'คอหงส์');
		await expect(page.locator('#district')).not.toHaveAttribute('aria-invalid', 'true');
		await expect(page.locator('#subdistrict')).not.toHaveAttribute('aria-invalid', 'true');
		await expect(stepAlert(page)).toHaveCount(0);
	});
});

// =============================================================== S — server / page errors

test.describe(
	'Pre-register: server and page-level errors (S)',
	{ tag: ['@pre-register', '@smoke'] },
	() => {
		async function fillValidQueueForm(page: Page) {
			await openPreRegister(page);
			await walkTo(page, 'review', { head: { firstName: 'ทดสอบ', lastName: LAST_NAME } });
			await acceptDisclaimer(page);
		}

		async function expectFormKept(page: Page) {
			await expectStep(page, 'review');
			const review = page.getByTestId('wizard-review-list');
			await expect(review).toContainText(`ทดสอบ ${LAST_NAME} · 0899999999`);
			await expect(review).toContainText('123/45 คอหงส์ หาดใหญ่ สงขลา');
			await expect(page.getByRole('checkbox', { name: CONSENT_MAIN_LABEL })).toBeChecked();
			await expect(page.getByText('ลงทะเบียนล่วงหน้าสำเร็จ')).toHaveCount(0);
		}

		const serverCases: {
			id: string;
			status: number;
			body: Record<string, unknown>;
			toast: string;
			allow: RegExp;
		}[] = [
			{
				id: 'S1a 409 DUPLICATE_OPEN_IDENTITY',
				status: 409,
				body: { success: false, error: 'DUPLICATE_OPEN_IDENTITY' },
				toast: 'เลขบัตรประชาชนนี้ลงทะเบียนเรียบร้อยแล้ว',
				allow: /409/
			},
			{
				id: 'S1b 422 INVALID_INPUT (field message)',
				status: 422,
				body: {
					success: false,
					error: 'INVALID_INPUT',
					details: {
						formErrors: [],
						fieldErrors: { 'members.0.phone': ['เบอร์โทรไม่ถูกต้องจากเซิร์ฟเวอร์'] }
					}
				},
				toast: 'เบอร์โทรไม่ถูกต้องจากเซิร์ฟเวอร์',
				allow: /422/
			},
			{
				id: 'S1c 422 INVALID_INPUT (no details)',
				status: 422,
				body: { success: false, error: 'INVALID_INPUT' },
				toast: 'ข้อมูลไม่ครบหรือไม่ถูกต้อง',
				allow: /422/
			},
			{
				id: 'S1d 429 RATE_LIMITED',
				status: 429,
				body: { success: false, error: 'RATE_LIMITED' },
				toast: 'ส่งคำขอถี่เกินไป กรุณารอสักครู่แล้วลองใหม่',
				allow: /429/
			},
			{
				id: 'S1e 500 WRITE_FAILED',
				status: 500,
				body: { success: false, error: 'WRITE_FAILED' },
				toast: 'ไม่สามารถบันทึกการลงทะเบียนได้ กรุณาลองใหม่',
				allow: /500/
			}
		];

		for (const c of serverCases) {
			test(`${c.id}: a readable toast and the form data kept`, async ({ page, health }) => {
				health.allow(c.allow);
				await page.route('**/api/public/v1/unassigned-registrations', (route) =>
					route.request().method() === 'POST'
						? route.fulfill({
								status: c.status,
								contentType: 'application/json',
								body: JSON.stringify(c.body)
							})
						: route.continue()
				);
				await fillValidQueueForm(page);
				await submitButton(page).click();
				const toast = toasts(page).filter({ hasText: c.toast });
				await expect(toast).toBeVisible();
				await expect(toasts(page)).not.toContainText(/[A-Z]{2,}_[A-Z_]+/);
				await expectFormKept(page);
				expect(health.registrationWrites).toHaveLength(1);
			});
		}

		/** The write endpoint drops the connection (offline, proxy reset). */
		async function dropConnection(page: Page, health: { allow(...p: RegExp[]): void }) {
			health.allow(/ERR_FAILED|Failed to load resource/);
			await page.route('**/api/public/v1/unassigned-registrations', (route) =>
				route.request().method() === 'POST' ? route.abort('connectionreset') : route.continue()
			);
			await fillValidQueueForm(page);
			await submitButton(page).click();
			await expect(toasts(page).first()).toBeVisible();
		}

		test('S1f a dropped connection raises an error toast and keeps the form', async ({
			page,
			health
		}) => {
			await dropConnection(page, health);
			await expect(page.locator('[data-sonner-toast][data-type="error"]')).toHaveCount(1);
			await expectFormKept(page);
			expect(health.registrationWrites).toHaveLength(1);
		});

		test('S1f a dropped connection is explained in plain language', async ({ page, health }) => {
			await dropConnection(page, health);
			const toast = page.locator('[data-sonner-toast][data-type="error"]');
			await expect(toast).toContainText('เชื่อมต่อไม่สำเร็จ');
			await expect(toast).toContainText('ข้อมูลที่กรอกยังอยู่ครบ');
			await expect(toasts(page)).not.toContainText('Failed to fetch');
			await expectFormKept(page);
		});

		const RECAPTCHA_ON = (page: Page) =>
			page.route('**/api/public/v1/recaptcha', (route) =>
				route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify({ enabled: true })
				})
			);

		test('S3 a reCAPTCHA failure blocks the send with its own message', async ({
			page,
			health
		}) => {
			await RECAPTCHA_ON(page);
			await page.route(/google\.com\/recaptcha/, (route) => route.abort());
			health.allow(/recaptcha|ERR_FAILED|Failed to load resource/i);
			await fillValidQueueForm(page);
			await submitButton(page).click();
			await expect(
				toasts(page)
					.filter({ hasText: 'ระบบยืนยันตัวตน (reCAPTCHA) ขัดข้อง กรุณาลองใหม่อีกครั้ง' })
					.first()
			).toBeVisible();
			expect(health.registrationWrites).toEqual([]);
		});

		test('S3 a reCAPTCHA failure raises a single toast', async ({ page, health }) => {
			await RECAPTCHA_ON(page);
			await page.route(/google\.com\/recaptcha/, (route) => route.abort());
			health.allow(/recaptcha|ERR_FAILED|Failed to load resource/i);
			await fillValidQueueForm(page);
			await submitButton(page).click();
			await expect(page.locator('[data-sonner-toast][data-type="error"]')).toHaveCount(1);
		});

		test('S4 the shelter safety consent is required once a pet comes along', async ({
			page,
			health
		}) => {
			const shelter = {
				code: 'E2E01',
				name: 'ศูนย์ทดสอบ E2E (mock)',
				status: 'open',
				capacity: 50,
				accepts_pre_registration: true,
				province: 'สงขลา',
				district: 'หาดใหญ่',
				vulnerable_groups: [],
				pet_policy: 'conditional'
			};
			await page.route(/\/api\/public\/v1\/shelters(\?|$)/, (route) =>
				route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify({ shelters: [shelter], count: 1, as_of: new Date().toISOString() })
				})
			);
			await page.route('**/api/public/v1/shelters/occupancy**', (route) =>
				route.fulfill({ json: { occupancy: {} } })
			);
			await page.route('**/api/public/v1/config/shelter-policy**', (route) =>
				route.fulfill({
					status: 200,
					contentType: 'application/json',
					body: JSON.stringify({
						code: shelter.code,
						feature_flags: { allow_pets: true },
						admission_policy: { pet_policy: { policy: 'conditional' } }
					})
				})
			);
			await page.route('**/api/public/v1/registrations', (route) => route.abort());
			await openPreRegister(page, '/pre-register');
			await chooseShelter(page, /ศูนย์ทดสอบ E2E/, 'ศูนย์ทดสอบ');
			await walkTo(page, 'pets');
			await addPet(page, 'สุนัข');
			await closePetPage(page);
			await nextStep(page);
			await expectStep(page, 'review');
			await acceptFullConsent(page);
			await expect(
				page.getByText('กรุณากดยืนยันการรับทราบเงื่อนไขและมาตรการด้านความปลอดภัยของศูนย์พักพิง')
			).toBeVisible();
			await expect(submitButton(page)).toBeDisabled();
			await page
				.getByRole('checkbox', { name: /รับทราบและจะปฏิบัติตามกฎความปลอดภัยของศูนย์/ })
				.check();
			await expect(submitButton(page)).toBeEnabled();
			expect(health.registrationWrites).toEqual([]);
		});

		test('S5 pets are capped at five per household', async ({ page }) => {
			test.setTimeout(120_000);
			await openPreRegister(page);
			await walkTo(page, 'pets');
			for (let i = 0; i < 5; i++) {
				await addPet(page, 'แมว');
				await closePetPage(page);
			}
			await expect(page.getByTestId('wizard-pet-row')).toHaveCount(5);
			const add = page.locator('#unified-pets').getByRole('button', { name: 'แมว', exact: true });
			await expect(add).toBeDisabled();
			await expect(
				page.getByText(/ศูนย์พักพิงจำกัดสัตว์เลี้ยงสูงสุด 5 ตัวต่อครอบครัว/).first()
			).toBeVisible();
		});

		test('S6 a failing shelter list shows the load error instead of a broken form', async ({
			page,
			health
		}) => {
			health.allow(/500|Failed to load resource/);
			await page.route('**/api/public/v1/shelters', (route) =>
				route.fulfill({
					status: 500,
					contentType: 'application/json',
					body: JSON.stringify({ error: 'UPSTREAM_DOWN' })
				})
			);
			await page.goto('/pre-register?shelter=unassigned');
			await expect(
				page.getByText('ไม่สามารถโหลดข้อมูลศูนย์พักพิงได้ กรุณาลองใหม่อีกครั้ง')
			).toBeVisible();
			await expect(wizard(page)).toHaveCount(0);
			await expect(page.getByRole('button', { name: SUBMIT_LABEL })).toHaveCount(0);
		});
	}
);

// ====================================================== S2 — shelter that is not accepting

test.describe(
	'Pre-register: shelter not accepting pre-registrations (S2)',
	{ tag: ['@pre-register', '@critical'] },
	() => {
		test.beforeEach(() => {
			test.skip(!CAN_WRITE, READ_ONLY_REASON);
		});

		test('S2 a shelter that does not take pre-registrations cannot be chosen from a link', async ({
			page,
			browser,
			baseURL
		}) => {
			test.setTimeout(240_000);
			liveWritesStarted = true;

			const staffContext = await browser.newContext();
			let code: string | undefined;
			try {
				const staffPage = await staffContext.newPage();
				const admin = await bootstrapAdminSession();
				await routeBrowserCouchThroughApp(staffPage);
				await injectSession(staffPage, admin.user, admin.cookie);
				code = await createShelterViaUi(staffPage, {
					name: `E2E ศูนย์ทดสอบไม่รับจองล่วงหน้า ${RUN_ID}`,
					siteKind: 'evacuation_center',
					lat: 7.0,
					lng: 100.48,
					subdistrict: 'คอหงส์',
					capacity: 40,
					acceptsPreRegistration: false
				});
				recordCreatedShelter(code, LEDGER_SUITE);

				await waitForProjection('shelter open and not accepting in /shelters', async () => {
					const res = await fetch(`${baseURL}/api/public/v1/shelters`);
					const { shelters } = (await res.json()) as {
						shelters: { code: string; status: string; accepts_pre_registration?: boolean }[];
					};
					const row = shelters.find((s) => s.code === code);
					return row?.status === 'open' && row.accepts_pre_registration !== true;
				});

				await page.goto(`/pre-register?shelter=${code}`);
				await expectStep(page, 'shelter');
				await expect(page.getByTestId('shelter-unavailable')).toHaveText(
					'ศูนย์นี้ยังไม่เปิดรับลงทะเบียนล่วงหน้าจากหน้าสาธารณะ'
				);
				await expect(page.getByTestId('shelter-picked')).toHaveCount(0);
				await nextStep(page);
				await expect(page.getByText('กรุณาเลือกศูนย์พักพิง หรือเลือกไม่ระบุศูนย์')).toBeVisible();
				await expectStep(page, 'shelter');
			} finally {
				await staffContext.close().catch(() => undefined);
				if (code) {
					await teardownShelter(code);
					forgetCreatedShelter(code);
				}
			}
		});
	}
);

// =============================================================== U — layout, i18n

test.describe('Pre-register: layout and language (U)', { tag: ['@pre-register', '@smoke'] }, () => {
	for (const viewport of [
		{ name: '1440 desktop', width: 1440, height: 900 },
		{ name: '390 phone', width: 390, height: 844 }
	]) {
		test(`U1 the sticky wizard footer sits above the system banner at ${viewport.name}`, async ({
			page
		}) => {
			await page.setViewportSize({ width: viewport.width, height: viewport.height });
			await mockSystemBanner(page, true);
			await openPreRegister(page);
			await toContactStep(page);
			await expect(page.locator('html')).toHaveAttribute('data-system-banner', '');
			const banner = page.getByRole('status').filter({ hasText: 'ทดสอบระบบ' });
			await expect(banner).toBeVisible();
			const bar = page.getByTestId('wizard-footer');
			await expect(bar).toBeVisible();

			const noOverlap = async () => {
				const [barBox, bannerBox] = [await bar.boundingBox(), await banner.boundingBox()];
				expect(barBox).not.toBeNull();
				expect(bannerBox).not.toBeNull();
				expect(barBox!.y + barBox!.height).toBeLessThanOrEqual(bannerBox!.y + 1);
			};
			await page.evaluate(() => window.scrollTo({ top: 400, behavior: 'instant' }));
			await settleScroll(page);
			await noOverlap();
			await page.evaluate(() =>
				window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' })
			);
			await settleScroll(page);
			await noOverlap();
			await expect(nextButton(page)).toBeVisible();
			const [button, bannerBox] = [
				await nextButton(page).boundingBox(),
				await banner.boundingBox()
			];
			expect(button!.y + button!.height).toBeLessThanOrEqual(bannerBox!.y + 1);
		});
	}

	for (const width of [360, 390]) {
		test(`U2 the page fits ${width}px: no sideways scroll, brand uncut, tabs on one line`, async ({
			page
		}) => {
			await page.setViewportSize({ width, height: 800 });
			await NO_BANNER(page);
			await openPreRegister(page);

			const overflow = await page.evaluate(
				() => document.documentElement.scrollWidth - window.innerWidth
			);
			expect(overflow).toBeLessThanOrEqual(0);

			const brand = page.locator('header').getByText('PSU Smart Shelter', { exact: true });
			await expect(brand).toBeVisible();
			expect(await brand.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

			const tabs = [
				page.getByRole('button', { name: 'ลงทะเบียนใหม่' }),
				page.getByRole('button', { name: 'ใบลงทะเบียนของฉัน' })
			];
			const boxes = await Promise.all(tabs.map((t) => t.boundingBox()));
			expect(Math.abs(boxes[0]!.y - boxes[1]!.y)).toBeLessThan(2);
			for (const [i, tab] of tabs.entries()) {
				expect(boxes[i]!.height, `tab ${i} height`).toBeLessThan(48);
				expect(await tab.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
			}
			await expect(
				page.locator('header').getByRole('link', { name: 'ลงทะเบียนล่วงหน้า', exact: true })
			).toBeVisible();
		});
	}

	test('U3 switching to English retitles the page', async ({ page }) => {
		await openPreRegister(page);
		await page.getByRole('button', { name: 'Switch to English' }).click();
		await expect(page.getByRole('heading', { name: 'Pre-registration', level: 1 })).toBeVisible();
		await expect(page.getByRole('button', { name: 'My registrations' })).toBeVisible();
		await expect(page).toHaveTitle('Pre-registration | SmartShelter');
		await page.getByRole('button', { name: 'เปลี่ยนเป็นภาษาไทย' }).click();
		await expect(page.getByRole('heading', { name: 'ลงทะเบียนล่วงหน้า', level: 1 })).toBeVisible();
	});

	test('U3 on a phone the language toggle stays in the header', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await openPreRegister(page);
		await page.locator('header').getByRole('button', { name: 'Switch to English' }).click();
		await expect(page.getByRole('heading', { name: 'Pre-registration', level: 1 })).toBeVisible();
	});
});

// =============================================================== W — live registration

const TICKET_STORAGE_KEY = 'smartshelter_public_booking_tickets';
const CLAIMED_TOAST = 'ใบลงทะเบียนได้รับการยืนยันเข้าศูนย์พักพิงแล้ว';
const QR_ALT_QUEUE = 'QR สำหรับแสดงต่อเจ้าหน้าที่ลงทะเบียนประจำศูนย์';
const QR_ALT_SHELTER = 'QR สำหรับยืนยันตัวตนที่ประตูศูนย์';
const FIRST_NAME = 'E2Eสมชาย';
// The history list no longer shows the booker's name (#1516 C-FR-4): a queue ticket is told apart
// by this label, a shelter ticket by its shelter name.
const UNASSIGNED_SLIP_LABEL = 'ไม่ระบุศูนย์พักพิง';
const MEMBER2_NAME = 'E2Eสมหญิง';

function storedTicketCodes(page: Page): Promise<string[]> {
	return page.evaluate((key) => {
		try {
			const raw = JSON.parse(localStorage.getItem(key) ?? '[]') as { code: string }[];
			return raw.map((t) => t.code);
		} catch {
			return [];
		}
	}, TICKET_STORAGE_KEY);
}

interface StatusCall {
	status: number;
	body: Record<string, unknown> | null;
}

/** Record the ticket-status BFF responses the page receives. */
function recordStatusCalls(page: Page): StatusCall[] {
	const calls: StatusCall[] = [];
	page.on('response', async (res) => {
		if (new URL(res.url()).pathname !== '/api/public/v1/registrations/status') return;
		calls.push({ status: res.status(), body: await res.json().catch(() => null) });
	});
	return calls;
}

/** Click the confirm button and return the registration POST's response. */
async function submitAndWait(page: Page, endpoint: 'unassigned-registrations' | 'registrations') {
	await acceptFullConsent(page);
	const [response] = await Promise.all([
		page.waitForResponse(
			(r) =>
				r.request().method() === 'POST' &&
				new URL(r.url()).pathname === `/api/public/v1/${endpoint}`
		),
		submitButton(page).click()
	]);
	return response;
}

test.describe(
	'Pre-register: unassigned registration against the real stack (W1–W4, W6)',
	{ tag: ['@pre-register', '@critical', '@release'] },
	() => {
		test.describe.configure({ mode: 'serial' });

		let context: BrowserContext;
		let page: Page;
		let health: PageHealth;
		let statusCalls: StatusCall[];
		let queueId = '';

		// This suite writes through the real reCAPTCHA gate (recaptcha-gate.ts) — a fake
		// __captchaToken never passes real Google verification — so disable the switch for
		// the duration of the writes and restore whatever it was set to beforehand.
		let restoreRecaptcha: (() => Promise<void>) | undefined;

		test.beforeAll(async ({ browser }) => {
			if (!CAN_WRITE) return;
			context = await browser.newContext();
			page = await context.newPage();
			health = watchPage(page);
			statusCalls = recordStatusCalls(page);

			restoreRecaptcha = await suspendRecaptcha(browser);
		});
		test.afterAll(async () => {
			await restoreRecaptcha?.();
			await context?.close();
		});
		test.beforeEach(() => {
			test.skip(!CAN_WRITE, READ_ONLY_REASON);
		});

		test('W1 a full family registers in the central queue and gets its QR ticket', async () => {
			test.setTimeout(120_000);
			liveWritesStarted = true;
			await page.goto('/');
			await page
				.locator('main header')
				.getByRole('link', { name: 'ลงทะเบียนล่วงหน้า', exact: true })
				.click();
			await expect(page).toHaveURL(/\/pre-register\?shelter=unassigned$/);
			await expectStep(page, 'shelter');
			await expect(unassignedChoice(page)).toHaveAttribute('aria-checked', 'true');
			await nextStep(page);

			await fillMember(page, 0, {
				firstName: FIRST_NAME,
				lastName: LAST_NAME,
				nationalId: HEAD_ID,
				birthYear: '2535',
				gender: 'male',
				phone: HEAD_PHONE
			});
			await primaryCard(page).getByRole('button', { name: 'ศาสนา', exact: true }).click();
			await page.getByRole('option', { name: 'อิสลาม' }).click();
			await nextStep(page);

			await expectStep(page, 'address');
			await fillAddress(page, {
				landmark: `E2E ใกล้ตลาดทดสอบ ${RUN_ID}`,
				houseNo: '99/9',
				villageNo: 'หมู่ 9 ถ.ทดสอบ'
			});
			await expect(page.locator('#postal_code')).toHaveValue('90110');
			await nextStep(page);

			await expectStep(page, 'members');
			await fillEmergencyContact(page, {
				name: 'E2E ผู้ติดต่อฉุกเฉิน',
				phone: EMERGENCY_PHONE,
				relation: 'ญาติ'
			});
			await addMember(page);
			const card2 = memberCard(page, 2);
			await fillMember(page, 1, {
				firstName: MEMBER2_NAME,
				lastName: LAST_NAME,
				nationalId: MEMBER2_ID,
				birthYear: '2490',
				gender: 'female'
			});
			await page.locator('#member-1-no-phone').click();
			await page.locator('#vg-1-elderly_dependent').click();
			await page.locator('#vg-1-chronic_illness').click();
			await openMemberFold(card2, 'ความต้องการพิเศษ');
			await card2.getByRole('checkbox', { name: 'ใช้วีลแชร์', exact: true }).click();
			await closeMemberPage(page);
			await expect(memberRows(page)).toHaveCount(2);
			await nextStep(page);

			await expectStep(page, 'pets');
			await addPet(page, 'แมว');
			await page.getByPlaceholder('เช่น ถุงเงิน เจ้าส้ม บ๊อบบี้').fill('มะลิ');
			await page.getByPlaceholder(/มีโรคประจำตัว/).fill(`แมวทดสอบ E2E ${RUN_ID}`);
			await page.getByText('มีกรง สายจูง ตะกร้า').click();
			await closePetPage(page);
			await nextStep(page);

			await expectStep(page, 'review');
			await acceptDisclaimer(page);
			const response = await submitAndWait(page, 'unassigned-registrations');
			expect(response.status()).toBe(201);
			const body = (await response.json()) as { id: string; members: unknown[] };
			queueId = body.id;
			createdQueueIds.add(queueId);
			recordCreatedQueueId(queueId, LEDGER_SUITE);
			expect(body.members).toHaveLength(2);

			// the ticket
			await expect(page.getByText('ลงทะเบียนล่วงหน้าสำเร็จ')).toBeVisible();
			await expect(page.getByAltText(QR_ALT_QUEUE)).toBeVisible();
			await expect(page.getByText(`${FIRST_NAME} ${LAST_NAME}`)).toBeVisible();
			await expect(page.getByText('2 คน', { exact: true })).toBeVisible();
			await expect(
				page.getByText('แสดง QR Code นี้ต่อเจ้าหน้าที่ เพื่อรับเข้าศูนย์')
			).toBeVisible();
			// CR-150: an unassigned ticket prints its queue code under the name (`รหัส: {code}`)
			await expect(page.getByText(`รหัส: ${queueId}`, { exact: true })).toBeVisible();
			await expect.poll(() => storedTicketCodes(page)).toContain(queueId);
			await expect(page.locator('main')).toMatchAriaSnapshot({ name: 'ticket.aria.yml' });
			expectHealthy(health);
		});

		test('W2 the ticket survives the history tab and a reload (BUG-01 regression)', async () => {
			test.setTimeout(90_000);
			const claimedToast = page.getByText(CLAIMED_TOAST);
			statusCalls.length = 0;

			await page.getByRole('button', { name: /ใบลงทะเบียนของฉัน/ }).click();
			await expect(page.getByText(UNASSIGNED_SLIP_LABEL, { exact: true })).toBeVisible();
			// the sync really asked the status endpoint, and was told "still waiting"
			await expect.poll(() => statusCalls.length, { timeout: 15_000 }).toBeGreaterThan(0);
			expect(statusCalls.at(-1)).toMatchObject({
				status: 200,
				body: { success: true, verified: false }
			});
			expect(statusCalls.at(-1)?.body).not.toHaveProperty('notFound');
			await expect(claimedToast).toHaveCount(0);
			expect(await storedTicketCodes(page)).toContain(queueId);

			// reload, open the tab again: the first sync after a reload is where BUG-01 deleted it
			statusCalls.length = 0;
			await page.reload();
			await page.getByRole('button', { name: /ใบลงทะเบียนของฉัน/ }).click();
			await expect(page.getByText(UNASSIGNED_SLIP_LABEL, { exact: true })).toBeVisible();
			await expect.poll(() => statusCalls.length, { timeout: 15_000 }).toBeGreaterThan(0);
			await expect(claimedToast).toHaveCount(0);
			expect(await storedTicketCodes(page)).toContain(queueId);

			// the QR is still reachable from the history list
			await page.getByText(UNASSIGNED_SLIP_LABEL, { exact: true }).click();
			await expect(page.getByAltText(QR_ALT_QUEUE)).toBeVisible();
			expectHealthy(health);
		});

		test('W3 the status BFF reports the real ticket as still open, never as not found', async () => {
			const res = await page.request.post('/api/public/v1/registrations/status', {
				data: { code: queueId }
			});
			expect(res.status()).toBe(200);
			const body = (await res.json()) as Record<string, unknown>;
			expect(body).toMatchObject({ success: true, verified: false, status: 'open' });
			expect(body).not.toHaveProperty('notFound');

			// an id that never existed is the one case reported as not found
			const missing = await page.request.post('/api/public/v1/registrations/status', {
				data: { code: '01ZZZZZZZZZZZZZZZZZZZZZZZZ' }
			});
			expect(await missing.json()).toMatchObject({ verified: false, notFound: true });
		});

		test('W4 the same identity cannot enter the queue twice', async () => {
			health.problems.length = 0; // the 409 below logs a console error on purpose
			await openPreRegister(page, PRE_REGISTER_PATH);
			await walkTo(page, 'review', {
				head: {
					firstName: FIRST_NAME,
					lastName: LAST_NAME,
					nationalId: HEAD_ID,
					gender: 'male',
					phone: HEAD_PHONE
				}
			});
			await acceptDisclaimer(page);
			const response = await submitAndWait(page, 'unassigned-registrations');
			expect(response.status()).toBe(409);
			expect(await response.json()).toMatchObject({
				success: false,
				error: 'DUPLICATE_OPEN_IDENTITY'
			});
			await expect(
				page
					.locator('[data-sonner-toast]')
					.filter({ hasText: 'เลขบัตรประชาชนนี้ลงทะเบียนเรียบร้อยแล้ว' })
			).toBeVisible();
			// nothing was lost: the form keeps what was typed and no ticket appeared
			await expectStep(page, 'review');
			await expect(page.getByTestId('wizard-review-list')).toContainText(
				`${FIRST_NAME} ${LAST_NAME} · ${HEAD_PHONE}`
			);
			await expect(page.getByText('ลงทะเบียนล่วงหน้าสำเร็จ')).toHaveCount(0);
			expect(health.problems.filter((p) => !/409/.test(p))).toEqual([]);
			// and the queue still holds exactly the one registration of this run
			expect(await listUnassignedRegistrations(LAST_NAME)).toEqual([queueId]);
		});

		test('W6 the stored registration matches what was typed', async () => {
			const doc = (await getUnassignedRegistration(queueId)) as {
				status: string;
				household: Record<string, unknown> & { pets: Record<string, unknown>[] };
				members: Record<string, unknown>[];
			};
			expect(doc.status).toBe('open');
			expect(doc.household).toMatchObject({
				housing_type: 'owned_house',
				residence_landmark: `E2E ใกล้ตลาดทดสอบ ${RUN_ID}`,
				address_no: '99/9',
				village_no: 'หมู่ 9 ถ.ทดสอบ',
				subdistrict: 'คอหงส์',
				district: 'หาดใหญ่',
				province: 'สงขลา',
				postal_code: '90110'
			});
			expect(doc.household.pets).toHaveLength(1);
			expect(doc.household.pets[0]).toMatchObject({ species: 'cat', has_cage: true });
			expect(String(doc.household.pets[0].notes)).toContain('มะลิ');
			expect(String(doc.household.pets[0].notes)).toContain(`แมวทดสอบ E2E ${RUN_ID}`);

			expect(doc.members).toHaveLength(2);
			const [head, second] = doc.members;
			expect(head).toMatchObject({
				status: 'open',
				first_name: FIRST_NAME,
				last_name: LAST_NAME,
				gender: 'male',
				phone: HEAD_PHONE,
				birth_year: 2535,
				religion: 'muslim',
				country: 'THAILAND',
				emergency_contact: {
					name: 'E2E ผู้ติดต่อฉุกเฉิน',
					phone: EMERGENCY_PHONE,
					relation: 'ญาติ'
				}
			});
			// Public channel omits the nickname field — stored value stays empty/absent.
			expect(head.nickname == null || head.nickname === '').toBe(true);
			expect(head.person_id).toMatchObject({ number: HEAD_ID });
			expect(head.vulnerable_groups).toEqual([]);
			expect(second).toMatchObject({
				status: 'open',
				first_name: MEMBER2_NAME,
				last_name: LAST_NAME,
				gender: 'female',
				birth_year: 2490
			});
			expect(second.person_id).toMatchObject({ number: MEMBER2_ID });
			expect([...(second.vulnerable_groups as string[])].sort()).toEqual([
				'chronic_illness',
				'elderly_dependent'
			]);
			expect(second.special_needs).toEqual(['ใช้วีลแชร์']);
		});
	}
);

test.describe(
	'Pre-register: shelter booking against the real stack (W5, W6)',
	{ tag: ['@pre-register', '@critical', '@release'] },
	() => {
		test.describe.configure({ mode: 'serial' });

		const SHELTER_NAME = `E2E ศูนย์ทดสอบจองล่วงหน้า ${RUN_ID}`;
		let context: BrowserContext;
		let page: Page;
		let health: PageHealth;
		let statusCalls: StatusCall[];
		let ticketCode = '';

		// This booking also writes through the real reCAPTCHA gate (recaptcha-gate.ts) — see
		// the W1-W4/W6 block above for why it must be disabled for the duration of the writes.
		let restoreRecaptcha: (() => Promise<void>) | undefined;
		const canWrite = () => CAN_WRITE && Boolean(process.env.COUCHDB_PUBLIC_WRITER_URL);

		test.beforeEach(() => {
			test.skip(!CAN_WRITE, READ_ONLY_REASON);
			// the production-mode app writes bookings as the limited `public_writer` CouchDB user
			test.skip(
				!process.env.COUCHDB_PUBLIC_WRITER_URL,
				'COUCHDB_PUBLIC_WRITER_URL is not set (and public_writer provisioned via pnpm seed:master)'
			);
		});
		test.beforeAll(async ({ browser }) => {
			if (!canWrite()) return;
			restoreRecaptcha = await suspendRecaptcha(browser);
		});
		test.afterAll(async () => {
			await restoreRecaptcha?.();
			await context?.close();
		});

		test('W5 staff opens a shelter to pre-registration; a citizen books it and keeps the ticket', async ({
			browser,
			baseURL
		}) => {
			test.setTimeout(240_000);
			liveWritesStarted = true;

			// staff: create the shelter through the UI, accepting pre-registrations
			const staffContext = await browser.newContext();
			const staffPage = await staffContext.newPage();
			const admin = await bootstrapAdminSession();
			await routeBrowserCouchThroughApp(staffPage);
			await injectSession(staffPage, admin.user, admin.cookie);
			shelterCode = await createShelterViaUi(staffPage, {
				name: SHELTER_NAME,
				siteKind: 'evacuation_center',
				lat: 7.0,
				lng: 100.48,
				subdistrict: 'คอหงส์',
				capacity: 40,
				acceptsPreRegistration: true
			});
			recordCreatedShelter(shelterCode, LEDGER_SUITE);
			await staffContext.close();

			// the worker projects it asynchronously — wait until the public API offers it
			await waitForProjection('shelter bookable in /shelters', async () => {
				const res = await fetch(`${baseURL}/api/public/v1/shelters`);
				const { shelters } = (await res.json()) as {
					shelters: { code: string; status: string; accepts_pre_registration?: boolean }[];
				};
				const row = shelters.find((s) => s.code === shelterCode);
				return row?.status === 'open' && row.accepts_pre_registration === true;
			});

			// citizen: a fresh browser, no staff session
			context = await browser.newContext();
			page = await context.newPage();
			health = watchPage(page);
			statusCalls = recordStatusCalls(page);
			await openPreRegister(page, '/pre-register');
			await chooseShelter(page, new RegExp(SHELTER_NAME), SHELTER_NAME);
			await expect(page).toHaveURL(new RegExp(`shelter=${shelterCode}`));
			await expect(page.getByTestId('shelter-picked')).toContainText(SHELTER_NAME);

			await walkTo(page, 'members', {
				head: {
					firstName: FIRST_NAME,
					lastName: LAST_NAME,
					nationalId: fictitiousNationalId((Number.parseInt(RUN_ID, 36) + 2) % 1e11),
					gender: 'female',
					phone: fictitiousPhone(31)
				},
				address: { houseNo: '5/5' }
			});
			await editMember(page, 1);
			await page.locator('#vg-0-pregnant').click();
			await closeMemberPage(page);
			await nextStep(page);
			await expectStep(page, 'pets');
			await nextStep(page);
			await expectStep(page, 'review');

			const response = await submitAndWait(page, 'registrations');
			expect(response.status()).toBe(201);
			const body = (await response.json()) as {
				code: string;
				shelter_code: string;
				status: string;
			};
			ticketCode = body.code;
			expect(body.shelter_code).toBe(shelterCode);

			await expect(page.getByAltText(QR_ALT_SHELTER)).toBeVisible();
			await expect(page.getByText(SHELTER_NAME).first()).toBeVisible();
			await expect(page.getByText(`${FIRST_NAME} ${LAST_NAME}`)).toBeVisible();
			await expect.poll(() => storedTicketCodes(page)).toContain(ticketCode);

			// reload → the ticket is still in "my registrations" and still pending
			statusCalls.length = 0;
			await page.reload();
			await page.getByRole('button', { name: /ใบลงทะเบียนของฉัน/ }).click();
			await expect(page.getByText(SHELTER_NAME).first()).toBeVisible();
			await expect.poll(() => statusCalls.length, { timeout: 15_000 }).toBeGreaterThan(0);
			expect(statusCalls.at(-1)).toMatchObject({
				status: 200,
				body: { success: true, verified: false, status: 'pre_registered' }
			});
			await expect(page.getByText(CLAIMED_TOAST)).toHaveCount(0);
			expect(await storedTicketCodes(page)).toContain(ticketCode);
			expectHealthy(health);
		});

		test('W6 the booked evacuee and household in CouchDB match what was typed', async () => {
			const db = `shelter_${shelterCode!.toLowerCase()}`;
			const res = await couchReq('GET', `/${db}/_all_docs?include_docs=true`);
			expect(res.status).toBe(200);
			const docs = (res.data as { rows: { doc: Record<string, unknown> }[] }).rows.map(
				(r) => r.doc
			);
			const evacuees = docs.filter((d) => d.type === 'evacuee' && d.last_name === LAST_NAME);
			const households = docs.filter((d) => d.type === 'household');
			expect(evacuees).toHaveLength(1);
			expect(households).toHaveLength(1);
			expect(evacuees[0]).toMatchObject({
				first_name: FIRST_NAME,
				gender: 'female',
				vulnerable_groups: ['pregnant'],
				current_stay: { status: 'pre_registered' }
			});
			expect(households[0]).toMatchObject({
				address_no: '5/5',
				subdistrict: 'คอหงส์',
				district: 'หาดใหญ่',
				province: 'สงขลา',
				postal_code: '90110'
			});
		});
	}
);

// =============================================================== zero-leak

/** Registered last, so it runs after every W group. */
test.describe(
	'Pre-register: teardown leaves nothing behind',
	{ tag: ['@pre-register', '@critical', '@release'] },
	() => {
		test.beforeEach(() => {
			test.skip(!CAN_WRITE, READ_ONLY_REASON);
		});

		test('Z the central queue and CouchDB hold nothing of this run', async () => {
			test.setTimeout(240_000);
			// remove what this suite created (ledger + this run's registrations) …
			const created = await purgeCreatedData(LEDGER_SUITE, LAST_NAME, createdQueueIds);
			// … then prove it is gone
			expect(await listUnassignedRegistrations(LAST_NAME)).toEqual([]);
			for (const id of created.queue) expect(await getUnassignedRegistration(id)).toBeNull();
			for (const code of created.shelters) {
				expect((await couchReq('GET', `/shelter_${code.toLowerCase()}`)).status).toBe(404);
				const byCode = await couchReq(
					'GET',
					`/registry/_design/app/_view/by_code?key=${encodeURIComponent(JSON.stringify(code))}`
				);
				expect((byCode.data as { rows: unknown[] }).rows).toEqual([]);
			}
			// the top-level afterAll safety net finds nothing left to do
			shelterCode = undefined;
			createdQueueIds.clear();
		});
	}
);
