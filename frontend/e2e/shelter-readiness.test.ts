/**
 * Shelter readiness assessment (`/back-office/shelters/readiness/[id]`) — the whole flow through
 * the real UI on an own `E2E` shelter (never SH001), every save read back from CouchDB.
 *
 *   - render: empty history, the start dialog (no "copy latest" before the first round), the form
 *   - error contract: a bad phone, a cleared capacity, a verdict submit without verdict/reason —
 *     each shows the literal message at the field, a toast, and writes nothing
 *   - tier change with answers asks first; cancel keeps the answers, confirm resets them
 *   - critical flow: header + answers (with notes) → draft → back to history → continue → verdict
 *     → submitted, read-only; then a new round copied from it
 *   - roles: a shelter account without `shelter_manager` is sent away
 *
 * Data safety (e2e/README.md §4): the shelter is created through the staff UI and recorded in the
 * ledger; `teardownShelter` drops its database (the assessments with it). The last test asserts
 * nothing is left. Every free-text value carries the `E2E` marker and the run id.
 *
 * Local: `docker compose up -d`, `pnpm seed:master`, then
 *   pnpm exec vite build --mode test
 *   PLAYWRIGHT_TEST_BASE_URL=http://localhost:4173 pnpm exec playwright test \
 *     e2e/shelter-readiness.test.ts
 */
import { test, expect, type Locator, type Page } from '@playwright/test';
import {
	bootstrapAdminSession,
	couchLogin,
	couchReq,
	createCouchUser,
	deleteCouchUser,
	seedSecurityQuestion,
	type TestUser
} from './helpers/couch';
import { CAN_WRITE, LOCAL_RUN_ID as RUN_ID, READ_ONLY_REASON } from './helpers/e2e-env';
import { clearSession, injectSession, routeBrowserCouchThroughApp } from './helpers/login';
import { recordCreatedShelter, teardownShelter } from './helpers/public-cleanup';
import { createShelterViaUi, pinActiveShelter } from './helpers/staff-ui';
import { THAI_CONTACT_PHONE_MESSAGE } from '../src/lib/db/model';
import {
	getReadinessCatalogByTier,
	READINESS_SECTIONS
} from '../src/lib/features/shelter-readiness/domain/readiness-catalog';
import {
	READINESS_JUSTIFICATION_REQUIRED_MESSAGE,
	READINESS_VERDICT_REQUIRED_MESSAGE
} from '../src/lib/features/shelter-readiness/domain/readiness.form';
import type { ShelterReadinessAssessmentDoc } from '../src/lib/features/shelter-readiness/domain/readiness.types';

/** Id of this spec's created-data ledger (see helpers/public-cleanup.ts). */
const LEDGER_SUITE = 'shelter-readiness';

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 15_000 });

const PASSWORD = 'Password1!';
const MARKER = `E2E Readiness ${RUN_ID}`;
const COMMUNITY = getReadinessCatalogByTier('community');
const LOCAL_ADMIN = getReadinessCatalogByTier('local_admin');
const CITY = getReadinessCatalogByTier('city');
const STATUS_LABELS = ['มีครบ', 'มีบางส่วน', 'ไม่มี'] as const;
const STATUS_VALUES = ['fully_ready', 'partial', 'none'] as const;
const VERDICTS = [
	{ id: 'ready', label: 'พร้อมเปิดใช้งาน' },
	{ id: 'conditional_pass', label: 'พร้อมแบบมีเงื่อนไข' },
	{ id: 'not_ready', label: 'ยังไม่พร้อมเปิดใช้งาน' },
	{ id: 'pending_improvement', label: 'อยู่ระหว่างปรับปรุง / รอตรวจซ้ำ' }
] as const;

let shelterCode: string | undefined;
let manager: { user: TestUser; session: string } | undefined;
let outsider: { user: TestUser; session: string } | undefined;
let liveWritesStarted = false;

const dbName = () => `shelter_${shelterCode!.toLowerCase()}`;
const formUrl = () => `/back-office/shelters/readiness/${shelterCode}`;

/** Every readiness document of the E2E shelter, oldest first. */
async function readinessDocs(): Promise<ShelterReadinessAssessmentDoc[]> {
	const prefix = `shelter_readiness_assessment:${shelterCode}:`;
	const res = await couchReq(
		'GET',
		`/${dbName()}/_all_docs?include_docs=true&startkey=${encodeURIComponent(
			JSON.stringify(prefix)
		)}&endkey=${encodeURIComponent(JSON.stringify(`${prefix}￰`))}`
	);
	expect(res.status, 'list readiness docs').toBe(200);
	const rows = (res.data as { rows: { doc: ShelterReadinessAssessmentDoc }[] }).rows;
	return rows.map((row) => row.doc);
}

async function makeAccount(key: string, roles: string[]) {
	const user: TestUser = {
		name: `rdy_${key}_${RUN_ID}`.toLowerCase(),
		password: PASSWORD,
		roles,
		display_name: `${MARKER} ${key}`
	};
	await createCouchUser(user);
	await seedSecurityQuestion(user.name);
	return { user, session: await couchLogin(user.name, user.password) };
}

async function signIn(page: Page, account: { user: TestUser; session: string }) {
	await routeBrowserCouchThroughApp(page);
	await injectSession(page, account.user, account.session);
	await pinActiveShelter(page, shelterCode!);
}

/** Watch for anything that should never happen on this page. */
function watchHygiene(page: Page): string[] {
	const problems: string[] = [];
	page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
	page.on('console', (msg) => {
		// Browser network noise (a Docker bridge coming up, an aborted long-poll) is the machine,
		// not the page: only the app's own errors count.
		if (msg.type() === 'error' && !/Failed to load resource: net::/.test(msg.text())) {
			problems.push(`console.error: ${msg.text()}`);
		}
	});
	return problems;
}

// ─── UI helpers ────────────────────────────────────────────────────────────────

async function openHistory(page: Page): Promise<void> {
	await page.goto(formUrl());
	await expect(startButton(page)).toBeVisible({
		timeout: 30_000
	});
}

const startButton = (page: Page) => page.getByRole('button', { name: 'เริ่มทำแบบประเมิน' });
const startDialog = (page: Page) =>
	page.getByRole('dialog', { name: /เลือกรูปแบบการทำแบบประเมิน/ });
const saveDraftButton = (page: Page) => page.getByRole('button', { name: 'บันทึกแบบร่าง' });
const submitButton = (page: Page) => page.getByRole('button', { name: 'ยืนยันผลการประเมิน' });
/** The header card's tier picker — the only select inside the assessment form. */
const tierSelect = (page: Page) => page.locator('form [data-slot="select-trigger"]');
const formHeading = (page: Page) =>
	page.getByRole('heading', { name: 'แบบประเมินความพร้อมศูนย์พักพิงอัจฉริยะ' });

/** The tier picker inside the start dialog (it sits inside a <label>, so match it by slot). */
const dialogTierSelect = (dialog: Locator) => dialog.locator('[data-slot="select-trigger"]');

/** Start dialog → "new, blank form" at `tierLabel` → the form opens. */
async function startBlank(page: Page, tierLabel: RegExp): Promise<void> {
	await startButton(page).click();
	const dialog = startDialog(page);
	await expect(dialog).toBeVisible();
	await dialog.getByText('เริ่มประเมินใหม่ทั้งหมด (ฟอร์มว่าง)').click();
	await dialogTierSelect(dialog).click();
	await page.getByRole('option', { name: tierLabel }).click();
	await dialog.getByRole('button', { name: 'เริ่มต้นการประเมิน' }).click();
	await expect(dialog).toBeHidden();
	await expect(formHeading(page)).toBeVisible();
}

/** The status toggle group of one question (its accessible name is the question title). */
const statusGroup = (page: Page, title: string) =>
	page.getByRole('group', { name: `สถานะ: ${title}`, exact: true });

async function setStatus(page: Page, title: string, label: 'มีครบ' | 'มีบางส่วน' | 'ไม่มี') {
	const option = statusGroup(page, title).getByText(label, { exact: true });
	await option.evaluate((el) => el.scrollIntoView({ block: 'center' }));
	await option.click();
}

const noteInput = (page: Page, title: string) =>
	page.getByRole('textbox', { name: `หมายเหตุ: ${title}`, exact: true });

/** One question's card (the innermost rounded card around its status group). */
const questionCard = (page: Page, title: string) =>
	page
		.locator('div.rounded-xl')
		.filter({ has: statusGroup(page, title) })
		.last();

const verdictRadio = (page: Page, label: string) =>
	page.getByRole('radio', { name: label, exact: true });

const JUSTIFICATION = 'เหตุผลประกอบการตัดสินใจ / มาตรการชดเชยรองรับความเสี่ยง *';
const UNASSESSED_WARNING = /ยังมีคำถามที่ยังไม่ได้ตรวจจำนวน/;

/** Answer every question of `items`, cycling มีครบ → มีบางส่วน → ไม่มี; returns what was chosen. */
async function answerAll(
	page: Page,
	items: readonly { id: string; title: string }[]
): Promise<Map<string, string>> {
	const chosen = new Map<string, string>();
	for (const [index, item] of items.entries()) {
		const k = index % 3;
		await setStatus(page, item.title, STATUS_LABELS[k]);
		if (k > 0) await noteInput(page, item.title).fill(`${MARKER} note ${index + 1}`);
		chosen.set(item.id, STATUS_VALUES[k]);
	}
	return chosen;
}

const field = (page: Page, label: string) => page.getByLabel(label, { exact: true });

async function expectFieldError(page: Page, label: string, message: string): Promise<void> {
	const input = field(page, label);
	await expect(input).toHaveAttribute('aria-invalid', 'true');
	const describedBy = (await input.getAttribute('aria-describedby')) ?? '';
	expect(describedBy, `${label} is described by its error`).not.toBe('');
	await expect(page.getByText(message, { exact: true }).first()).toBeVisible();
}

// ─── Suite ─────────────────────────────────────────────────────────────────────

test.afterAll(async () => {
	test.setTimeout(180_000);
	if (!CAN_WRITE || !liveWritesStarted) return;
	if (shelterCode) await teardownShelter(shelterCode).catch(() => undefined);
	for (const account of [manager, outsider]) {
		if (account) await deleteCouchUser(account.user.name).catch(() => undefined);
	}
});

test.describe(
	'Shelter readiness assessment on an own E2E shelter',
	{ tag: ['@shelter-readiness', '@critical', '@back-office'] },
	() => {
		// eslint-disable-next-line no-empty-pattern -- Playwright needs a destructured first argument
		test.beforeEach(({}, testInfo) => {
			test.skip(!CAN_WRITE, READ_ONLY_REASON);
			test.skip(!shelterCode && !testInfo.title.startsWith('provision'), 'no E2E shelter this run');
		});

		test.afterEach(async ({ page }) => {
			await clearSession(page);
			await page.unrouteAll({ behavior: 'ignoreErrors' });
		});

		test('provision an E2E shelter, a manager and a non-manager account', async ({ page }) => {
			test.setTimeout(180_000);
			liveWritesStarted = true;
			const admin = await bootstrapAdminSession();
			await routeBrowserCouchThroughApp(page);
			await injectSession(page, admin.user, admin.cookie);
			shelterCode = await createShelterViaUi(page, {
				name: `E2E Readiness ${RUN_ID}`,
				siteKind: 'evacuation_center',
				lat: 7.006,
				lng: 100.498,
				subdistrict: 'คอหงส์',
				capacity: 80
			});
			recordCreatedShelter(shelterCode, LEDGER_SUITE);
			manager = await makeAccount('sm', [`shelter:${shelterCode}`, 'shelter_manager']);
			outsider = await makeAccount('dist', [`shelter:${shelterCode}`, 'distribution_staff']);
		});

		test('a non-manager account cannot open the page', async ({ page }) => {
			await signIn(page, outsider!);
			await page.goto(formUrl());
			await expect(page).not.toHaveURL(/\/shelters\/readiness\//, { timeout: 30_000 });
			await expect(startButton(page)).toHaveCount(0);
		});

		test('empty history, start dialog without a previous round, blank form', async ({ page }) => {
			const problems = watchHygiene(page);
			await signIn(page, manager!);
			await openHistory(page);
			await expect(page.getByText(/ยังไม่มีประวัติการตรวจประเมิน/)).toBeVisible();

			await startButton(page).click();
			const dialog = startDialog(page);
			await expect(dialog).toBeVisible();
			// No round yet: only the blank-form option, at the default tier (อปท.).
			await expect(dialog.getByText('คัดลอกจากรอบล่าสุดมาตั้งต้น (แนะนำ)')).toHaveCount(0);
			await dialog.getByText('เริ่มประเมินใหม่ทั้งหมด (ฟอร์มว่าง)').click();
			await expect(dialogTierSelect(dialog)).toContainText('ระดับ อปท.');
			// Cancel leaves nothing behind.
			await dialog.getByRole('button', { name: 'ยกเลิก' }).click();
			await expect(dialog).toBeHidden();
			await expect(formHeading(page)).toHaveCount(0);

			await startBlank(page, /^ระดับชุมชน/);
			await expect(tierSelect(page)).toContainText('ระดับชุมชน');
			await expect(page.getByText(`ตรวจแล้ว 0/${COMMUNITY.length} (0%)`)).toBeVisible();
			// Every community question is listed with its own status control.
			for (const item of COMMUNITY) await expect(statusGroup(page, item.title)).toBeAttached();
			await expect(field(page, 'ชื่อศูนย์พักพิง')).toHaveValue(`E2E Readiness ${RUN_ID}`);
			expect(await readinessDocs(), 'opening the form writes nothing').toHaveLength(0);
			expect(problems).toEqual([]);
		});

		test('invalid header values and a bare verdict submit are refused at the field', async ({
			page
		}) => {
			await signIn(page, manager!);
			await openHistory(page);
			await startBlank(page, /^ระดับชุมชน/);

			// Phone: letters are dropped while typing, a short number is refused on save.
			await field(page, 'เบอร์โทรศัพท์ติดต่อ').fill('07ab4-12');
			await expect(field(page, 'เบอร์โทรศัพท์ติดต่อ')).not.toHaveValue(/[a-z]/);
			await saveDraftButton(page).click();
			await expectFieldError(page, 'เบอร์โทรศัพท์ติดต่อ', THAI_CONTACT_PHONE_MESSAGE);
			await expect(page.getByText(`บันทึกไม่ได้ — ${THAI_CONTACT_PHONE_MESSAGE}`)).toBeVisible();
			expect(await readinessDocs(), 'an invalid phone writes nothing').toHaveLength(0);
			await field(page, 'เบอร์โทรศัพท์ติดต่อ').fill('074123456');

			// Capacity: a cleared number is refused.
			await field(page, 'ความจุสูงสุด (คน)').fill('');
			await saveDraftButton(page).click();
			await expectFieldError(page, 'ความจุสูงสุด (คน)', 'กรุณาระบุความจุเป็นตัวเลข');
			expect(await readinessDocs(), 'a cleared capacity writes nothing').toHaveLength(0);
			await field(page, 'ความจุสูงสุด (คน)').fill('120');

			// Verdict submit needs a verdict and a reason.
			await submitButton(page).click();
			await expect(page.getByText(READINESS_VERDICT_REQUIRED_MESSAGE).first()).toBeVisible();
			await expectFieldError(
				page,
				'เหตุผลประกอบการตัดสินใจ / มาตรการชดเชยรองรับความเสี่ยง *',
				READINESS_JUSTIFICATION_REQUIRED_MESSAGE
			);
			expect(await readinessDocs(), 'a bare submit writes nothing').toHaveLength(0);
		});

		test('changing the tier after answering asks first; cancel keeps, confirm resets', async ({
			page
		}) => {
			await signIn(page, manager!);
			await openHistory(page);
			await startBlank(page, /^ระดับชุมชน/);
			// Unanswered form: the tier changes straight away.
			await tierSelect(page).click();
			await page.getByRole('option', { name: /^ระดับ อปท\./ }).click();
			await expect(page.getByText(`ตรวจแล้ว 0/${LOCAL_ADMIN.length} (0%)`)).toBeVisible();

			await setStatus(page, LOCAL_ADMIN[0].title, 'มีครบ');
			await expect(page.getByText(`ตรวจแล้ว 1/${LOCAL_ADMIN.length}`)).toBeVisible();

			const confirm = page.getByRole('alertdialog', { name: 'ยืนยันการเปลี่ยนระดับศูนย์พักพิง' });
			await tierSelect(page).click();
			await page.getByRole('option', { name: /^ระดับเมือง/ }).click();
			await expect(confirm).toBeVisible();
			await expect(confirm).toContainText('ระดับเมือง');
			await confirm.getByRole('button', { name: 'ยกเลิก' }).click();
			await expect(confirm).toBeHidden();
			await expect(tierSelect(page)).toContainText('ระดับ อปท.');
			await expect(page.getByText(`ตรวจแล้ว 1/${LOCAL_ADMIN.length}`)).toBeVisible();

			await tierSelect(page).click();
			await page.getByRole('option', { name: /^ระดับชุมชน/ }).click();
			await confirm.getByRole('button', { name: 'ยืนยันและรีเซ็ตคำตอบ' }).click();
			await expect(page.getByText('รีเซ็ตแบบประเมินตามระดับใหม่เรียบร้อยแล้ว')).toBeVisible();
			await expect(tierSelect(page)).toContainText('ระดับชุมชน');
			await expect(page.getByText(`ตรวจแล้ว 0/${COMMUNITY.length} (0%)`)).toBeVisible();
			expect(await readinessDocs(), 'switching tiers writes nothing').toHaveLength(0);
		});

		test('fill, save a draft, continue it, submit the verdict, view it read-only', async ({
			page
		}) => {
			test.setTimeout(180_000);
			const problems = watchHygiene(page);
			await signIn(page, manager!);
			await openHistory(page);
			await startBlank(page, /^ระดับชุมชน/);

			// Header.
			await field(page, 'ประเภทอาคาร / สถานที่').fill(`${MARKER} ศาลาวัด`);
			await field(page, 'ความจุสูงสุด (คน)').fill('120');
			await field(page, 'ชุมชน / หมู่บ้าน').fill(`${MARKER} บ้านคอหงส์`);
			await field(page, 'หน่วยงาน / ผู้รับผิดชอบ').fill(`${MARKER} เทศบาลคอหงส์`);
			await field(page, 'เบอร์โทรศัพท์ติดต่อ').fill('074-123456');
			// Typing keeps digits only: the dash is dropped as the assessor types.
			await expect(field(page, 'เบอร์โทรศัพท์ติดต่อ')).toHaveValue('074123456');

			// Answers: one of each status, partial/none open their note box.
			const [q1, q2, q3] = COMMUNITY;
			await setStatus(page, q1.title, 'มีครบ');
			await expect(noteInput(page, q1.title)).toHaveCount(0);
			await setStatus(page, q2.title, 'มีบางส่วน');
			await noteInput(page, q2.title).fill(`${MARKER} ขาดราวจับ`);
			await setStatus(page, q3.title, 'ไม่มี');
			await noteInput(page, q3.title).fill(`${MARKER} ต้องจัดหา`);
			await expect(page.getByText(`ตรวจแล้ว 3/${COMMUNITY.length}`)).toBeVisible();

			await saveDraftButton(page).click();
			await expect(page.getByText('บันทึกแบบร่างเรียบร้อยแล้ว')).toBeVisible();
			await expect.poll(async () => (await readinessDocs()).length).toBe(1);
			const [draft] = await readinessDocs();
			expect(draft).toMatchObject({
				status: 'draft',
				tier: 'community',
				verdict: null,
				shelter_code: shelterCode,
				created_by: expect.any(String),
				header: {
					building_type: `${MARKER} ศาลาวัด`,
					max_capacity: 120,
					community_name: `${MARKER} บ้านคอหงส์`,
					operating_agency: `${MARKER} เทศบาลคอหงส์`,
					phone_contact: '074123456'
				},
				summary: {
					fully_ready_count: 1,
					partial_count: 1,
					none_count: 1,
					unassessed_count: COMMUNITY.length - 3
				}
			});
			const byId = new Map(draft.items.map((item) => [item.question_id, item]));
			expect(byId.get(q1.id)).toMatchObject({ status: 'fully_ready' });
			expect(byId.get(q2.id)).toMatchObject({ status: 'partial', note: `${MARKER} ขาดราวจับ` });
			expect(byId.get(q3.id)).toMatchObject({ status: 'none', note: `${MARKER} ต้องจัดหา` });

			// Back to history, then continue the draft from a fresh load.
			await page.getByRole('button', { name: 'กลับหน้ารวมประวัติ' }).click();
			await page.reload();
			await expect(page.getByText('1 รอบ')).toBeVisible({ timeout: 30_000 });
			await page.getByRole('button', { name: 'ทำต่อ' }).first().click();
			await expect(formHeading(page)).toBeVisible();
			await expect(field(page, 'ประเภทอาคาร / สถานที่')).toHaveValue(`${MARKER} ศาลาวัด`);
			await expect(noteInput(page, q2.title)).toHaveValue(`${MARKER} ขาดราวจับ`);
			await expect(page.getByText(`ตรวจแล้ว 3/${COMMUNITY.length}`)).toBeVisible();

			// Change one answer and remove its note, then submit with a verdict and reason.
			await setStatus(page, q3.title, 'มีครบ');
			await noteInput(page, q3.title).fill('');
			await page.getByRole('radio', { name: 'พร้อมแบบมีเงื่อนไข', exact: true }).click();
			await field(page, 'เหตุผลประกอบการตัดสินใจ / มาตรการชดเชยรองรับความเสี่ยง *').fill(
				`${MARKER} อปท. ข้างเคียงส่งเครื่องปั่นไฟสำรอง`
			);
			await submitButton(page).click();
			await expect(page.getByText('ยืนยันและบันทึกผลการประเมินความพร้อมสำเร็จ')).toBeVisible();
			// Submitting returns to history.
			await expect(startButton(page)).toBeVisible();

			const [submitted] = await readinessDocs();
			expect(submitted._id, 'the draft itself is submitted').toBe(draft._id);
			expect(submitted).toMatchObject({
				status: 'submitted',
				verdict: 'conditional_pass',
				justification_note: `${MARKER} อปท. ข้างเคียงส่งเครื่องปั่นไฟสำรอง`,
				summary: { fully_ready_count: 2, partial_count: 1, none_count: 0 }
			});
			expect(submitted.submitted_at).toBeTruthy();

			// Read-only view.
			await page.getByRole('button', { name: /^ดูผล/ }).first().click();
			await expect(page.getByText('คุณกำลังดูผลการตรวจรอบที่เสร็จสมบูรณ์แล้ว')).toBeVisible();
			await expect(saveDraftButton(page)).toHaveCount(0);
			await expect(submitButton(page)).toHaveCount(0);
			await expect(tierSelect(page)).toHaveCount(0);
			await expect(field(page, 'ประเภทอาคาร / สถานที่')).toBeDisabled();
			await expect(
				page.getByRole('radio', { name: 'พร้อมแบบมีเงื่อนไข', exact: true })
			).toBeChecked();
			await expect(page.getByText(`${MARKER} ขาดราวจับ`)).toBeVisible();
			expect(problems).toEqual([]);
		});

		test('a new round copied from the submitted one starts as an editable draft', async ({
			page
		}) => {
			await signIn(page, manager!);
			await openHistory(page);
			await startButton(page).click();
			const dialog = startDialog(page);
			// With a submitted round, "copy latest" is offered and preselected.
			await expect(dialog.getByText('คัดลอกจากรอบล่าสุดมาตั้งต้น (แนะนำ)')).toBeVisible();
			await expect(dialog.getByRole('radio').first()).toBeChecked();
			await dialog.getByRole('button', { name: 'เริ่มต้นการประเมิน' }).click();

			await expect(page.getByText(/คัดลอกผลจากรอบล่าสุดมาตั้งต้นเรียบร้อยแล้ว/)).toBeVisible();
			await expect(field(page, 'ประเภทอาคาร / สถานที่')).toBeEnabled();
			await expect(field(page, 'ประเภทอาคาร / สถานที่')).toHaveValue(`${MARKER} ศาลาวัด`);
			await expect(page.getByText(`ตรวจแล้ว 3/${COMMUNITY.length}`)).toBeVisible();
			// The verdict is not copied.
			await expect(
				page.getByRole('radio', { name: 'พร้อมแบบมีเงื่อนไข', exact: true })
			).not.toBeChecked();

			await saveDraftButton(page).click();
			await expect(page.getByText('บันทึกแบบร่างเรียบร้อยแล้ว')).toBeVisible();
			await expect.poll(async () => (await readinessDocs()).length).toBe(2);
			const docs = await readinessDocs();
			const copy = docs.find((doc) => doc.status === 'draft')!;
			expect(copy).toMatchObject({ tier: 'community', verdict: null });
			expect(copy.summary.fully_ready_count).toBe(2);
			expect(
				docs.filter((doc) => doc.status === 'submitted'),
				'the original stays'
			).toHaveLength(1);
		});

		test('every header field: edit, capacity rules, date typed and from the calendar', async ({
			page
		}) => {
			await signIn(page, manager!);
			await openHistory(page);
			await startBlank(page, /^ระดับชุมชน/);
			const before = (await readinessDocs()).length;

			// Capacity: negative and decimal numbers are refused with their own message.
			await field(page, 'ความจุสูงสุด (คน)').fill('-5');
			await saveDraftButton(page).click();
			await expectFieldError(page, 'ความจุสูงสุด (คน)', 'ความจุต้องไม่ต่ำกว่า 0');
			await field(page, 'ความจุสูงสุด (คน)').fill('12.5');
			await saveDraftButton(page).click();
			await expectFieldError(page, 'ความจุสูงสุด (คน)', 'ความจุต้องเป็นจำนวนเต็ม');
			expect(await readinessDocs(), 'refused capacities write nothing').toHaveLength(before);
			await field(page, 'ความจุสูงสุด (คน)').fill('0');
			await expect(field(page, 'ความจุสูงสุด (คน)')).not.toHaveAttribute('aria-invalid', 'true');

			// Phone: a mobile number (10 digits) is accepted too.
			await field(page, 'เบอร์โทรศัพท์ติดต่อ').fill('0812345678');

			// Text fields, the shelter name and the assessor included.
			await field(page, 'ชื่อศูนย์พักพิง').fill(`${MARKER} ศูนย์แก้ชื่อ`);
			await field(page, 'ประเภทอาคาร / สถานที่').fill(`${MARKER} โรงเรียน`);
			await field(page, 'ชุมชน / หมู่บ้าน').fill(`${MARKER} หมู่ 3`);
			await field(page, 'หน่วยงาน / ผู้รับผิดชอบ').fill(`${MARKER} อบต.`);
			await field(page, 'ผู้ประเมิน').fill(`${MARKER} ผู้ตรวจ`);

			// Date: typed as dd/mm/yyyy; garbage reverts to the last valid date on blur.
			const date = page.getByRole('textbox', { name: 'วันที่ประเมิน' });
			await date.fill('15/11/2026');
			await date.blur();
			await expect(date).toHaveValue('15/11/2026');
			await date.fill('99/99/9999');
			await date.blur();
			await expect(date).toHaveValue('15/11/2026');
			// The calendar button opens a calendar; Escape closes it without changing the date.
			await page.getByRole('button', { name: 'เปิดปฏิทินเลือกวันที่' }).click({ force: true });
			await expect(page.getByRole('application').or(page.getByRole('grid')).first()).toBeVisible();
			await page.keyboard.press('Escape');
			await expect(date).toHaveValue('15/11/2026');

			await saveDraftButton(page).click();
			await expect(page.getByText('บันทึกแบบร่างเรียบร้อยแล้ว')).toBeVisible();
			await expect.poll(async () => (await readinessDocs()).length).toBe(before + 1);
			const saved = (await readinessDocs()).find(
				(doc) => doc.header.assessor_name === `${MARKER} ผู้ตรวจ`
			)!;
			expect(saved.header).toMatchObject({
				shelter_name: `${MARKER} ศูนย์แก้ชื่อ`,
				building_type: `${MARKER} โรงเรียน`,
				community_name: `${MARKER} หมู่ 3`,
				operating_agency: `${MARKER} อบต.`,
				assessor_name: `${MARKER} ผู้ตรวจ`,
				phone_contact: '0812345678',
				max_capacity: 0,
				assessed_date: '2026-11-15'
			});
		});

		test('every question, note button, section jump and verdict option on one full round', async ({
			page
		}) => {
			test.setTimeout(300_000);
			const problems = watchHygiene(page);
			await signIn(page, manager!);
			await openHistory(page);
			await startBlank(page, /^ระดับชุมชน/);
			const before = (await readinessDocs()).length;

			// Section jump buttons scroll each section into view.
			for (const [index, section] of [...READINESS_SECTIONS].reverse().entries()) {
				await page
					.getByRole('button', {
						name: `${READINESS_SECTIONS.length - index} ${section.shortLabel}`
					})
					.click();
				await expect(
					page.getByRole('heading', { name: section.label, exact: true })
				).toBeInViewport();
			}

			// "+ add note" on an answered-fully question, then remove it again.
			const [first, second] = COMMUNITY;
			await setStatus(page, first.title, 'มีครบ');
			await expect(noteInput(page, first.title)).toHaveCount(0);
			await questionCard(page, first.title)
				.getByRole('button', { name: /เพิ่มหมายเหตุสำหรับข้อนี้/ })
				.click();
			await noteInput(page, first.title).fill(`${MARKER} note on a full answer`);
			await setStatus(page, second.title, 'ไม่มี');
			await noteInput(page, second.title).fill(`${MARKER} removed`);
			await questionCard(page, second.title)
				.getByRole('button', { name: 'ลบ', exact: true })
				.click();
			await expect(noteInput(page, second.title)).toHaveCount(0);
			// Clicking the active status keeps it (a status can be changed, never unset).
			await statusGroup(page, second.title).getByText('ไม่มี', { exact: true }).click();
			await expect(
				statusGroup(page, second.title).getByRole('radio', { name: 'ไม่มี' })
			).toBeChecked();

			// Every question.
			await expect(page.getByText(UNASSESSED_WARNING)).toBeVisible();
			const chosen = await answerAll(page, COMMUNITY);
			await noteInput(page, first.title).fill(`${MARKER} note on a full answer`);
			const counts = STATUS_VALUES.map((v) => [...chosen.values()].filter((c) => c === v).length);
			await expect(
				page.getByText(`ตรวจแล้ว ${COMMUNITY.length}/${COMMUNITY.length} (100%)`)
			).toBeVisible();
			await expect(page.getByText(UNASSESSED_WARNING)).toHaveCount(0);

			// Every verdict option can be picked; only one stays selected.
			for (const verdict of VERDICTS) {
				await verdictRadio(page, verdict.label).click();
				for (const other of VERDICTS) {
					const radio = verdictRadio(page, other.label);
					if (other.id === verdict.id) await expect(radio).toBeChecked();
					else await expect(radio).not.toBeChecked();
				}
			}
			await verdictRadio(page, 'ยังไม่พร้อมเปิดใช้งาน').click();
			// A reason of spaces only is not a reason.
			await field(page, JUSTIFICATION).fill('   ');
			await submitButton(page).click();
			await expectFieldError(page, JUSTIFICATION, READINESS_JUSTIFICATION_REQUIRED_MESSAGE);
			expect(await readinessDocs(), 'a blank reason writes nothing').toHaveLength(before);
			await field(page, JUSTIFICATION).fill(`${MARKER} ไม่มีไฟสำรอง`);
			await submitButton(page).click();
			await expect(page.getByText('ยืนยันและบันทึกผลการประเมินความพร้อมสำเร็จ')).toBeVisible();
			await expect(startButton(page)).toBeVisible();

			await expect.poll(async () => (await readinessDocs()).length).toBe(before + 1);
			const doc = (await readinessDocs()).find((d) => d.verdict === 'not_ready')!;
			expect(doc).toMatchObject({
				status: 'submitted',
				justification_note: `${MARKER} ไม่มีไฟสำรอง`,
				summary: {
					fully_ready_count: counts[0],
					partial_count: counts[1],
					none_count: counts[2],
					unassessed_count: 0
				}
			});
			for (const item of doc.items) {
				expect(item.status, item.question_id).toBe(chosen.get(item.question_id));
			}
			expect(doc.items.find((i) => i.question_id === first.id)?.note).toBe(
				`${MARKER} note on a full answer`
			);
			// The history lists the round with its verdict counts.
			await expect(page.getByText(`${before + 1} รอบ`)).toBeVisible();
			expect(problems).toEqual([]);
		});

		test('read-only banner "new round from this", leaving without saving, the in-form start button', async ({
			page
		}) => {
			await signIn(page, manager!);
			await openHistory(page);
			const before = await readinessDocs();
			const submittedCount = before.filter((d) => d.status === 'submitted').length;
			await expect(page.getByRole('button', { name: /^ดูผล/ })).toHaveCount(submittedCount);
			await expect(page.getByRole('button', { name: 'ทำต่อ' })).toHaveCount(
				before.length - submittedCount
			);

			// Open a submitted round → banner button → a draft copy, editable.
			await page.getByRole('button', { name: /^ดูผล/ }).first().click();
			await expect(page.getByText('คุณกำลังดูผลการตรวจรอบที่เสร็จสมบูรณ์แล้ว')).toBeVisible();
			await page.getByRole('button', { name: 'เปิดรอบใหม่โดยใช้ผลนี้' }).click();
			await expect(page.getByText('คุณกำลังดูผลการตรวจรอบที่เสร็จสมบูรณ์แล้ว')).toHaveCount(0);
			await expect(saveDraftButton(page)).toBeVisible();
			await expect(field(page, 'ประเภทอาคาร / สถานที่')).toBeEnabled();

			// Back to history without saving: nothing written.
			await page.getByRole('button', { name: 'กลับหน้ารวมประวัติ' }).click();
			await expect(startButton(page)).toBeVisible();
			expect(await readinessDocs(), 'leaving unsaved writes nothing').toHaveLength(before.length);

			// The in-form "เริ่มรอบใหม่" opens the same start dialog; city tier, blank form.
			await page.getByRole('button', { name: 'ทำต่อ' }).first().click();
			await page.getByRole('button', { name: 'เริ่มรอบใหม่' }).click();
			const dialog = startDialog(page);
			await expect(dialog).toBeVisible();
			await dialog.getByText('เริ่มประเมินใหม่ทั้งหมด (ฟอร์มว่าง)').click();
			await dialogTierSelect(dialog).click();
			await page.getByRole('option', { name: /^ระดับเมือง/ }).click();
			await dialog.getByRole('button', { name: 'เริ่มต้นการประเมิน' }).click();
			await expect(page.getByText(`ตรวจแล้ว 0/${CITY.length} (0%)`)).toBeVisible();
			await expect(page.getByText(/เปิดแบบประเมินฉบับใหม่ \(/)).toBeVisible();
		});

		for (const [tier, items, label] of [
			['local_admin', LOCAL_ADMIN, /^ระดับ อปท\./],
			['city', CITY, /^ระดับเมือง/]
		] as const) {
			test(`${tier}: every question answered and saved as a draft`, async ({ page }) => {
				test.setTimeout(300_000);
				await signIn(page, manager!);
				await openHistory(page);
				await startBlank(page, label);
				for (const item of items) await expect(statusGroup(page, item.title)).toBeAttached();
				const before = (await readinessDocs()).length;
				const chosen = await answerAll(page, items);
				await expect(
					page.getByText(`ตรวจแล้ว ${items.length}/${items.length} (100%)`)
				).toBeVisible();
				await saveDraftButton(page).click();
				await expect(page.getByText('บันทึกแบบร่างเรียบร้อยแล้ว')).toBeVisible();
				await expect.poll(async () => (await readinessDocs()).length).toBe(before + 1);
				const doc = (await readinessDocs()).find(
					(d) => d.tier === tier && d.summary.unassessed_count === 0 && d.status === 'draft'
				)!;
				expect(doc.items).toHaveLength(items.length);
				for (const item of doc.items) {
					expect(item.status, item.question_id).toBe(chosen.get(item.question_id));
				}
			});
		}

		// ── Zero-leak ───────────────────────────────────────────────────────────
		test('Z: teardown leaves no E2E shelter database or account behind', async () => {
			test.setTimeout(180_000);
			const code = shelterCode!;
			await teardownShelter(code);
			for (const account of [manager!, outsider!]) await deleteCouchUser(account.user.name);
			shelterCode = undefined;

			expect((await couchReq('GET', `/shelter_${code.toLowerCase()}`)).status).toBe(404);
			for (const account of [manager!, outsider!]) {
				const user = await couchReq(
					'GET',
					`/_users/org.couchdb.user:${encodeURIComponent(account.user.name)}`
				);
				expect(user.status, `${account.user.name} removed`).toBe(404);
			}
		});
	}
);
