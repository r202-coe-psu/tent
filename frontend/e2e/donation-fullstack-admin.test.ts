import { test, expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { bangkokToday } from '../src/lib/utils/date';
import { couchReq } from './helpers/couch';
import { CAN_WRITE, READ_ONLY_REASON } from './helpers/e2e-env';
import { clearSession } from './helpers/login';
import {
	BOARD_SYNC,
	RUN_ID,
	RunLedger,
	addSlotViaUi,
	bookAsDonor,
	boardLineFor,
	catalogItem,
	createCampaignViaUi,
	createWarehouseStaff,
	expectRunGone,
	fillExpiry,
	findDonation,
	ledgerRowsFor,
	openBackOffice,
	openNeed,
	openSlots,
	pickTime,
	provisionShelter,
	shelterDb,
	slotRow,
	suspendRecaptcha,
	teardownRun,
	todayYmd,
	type PublicNeed,
	type PublicShelter,
	type SlotMode,
	type SlotWindow,
	type Staff
} from './helpers/donation-fullstack';

/**
 * Back-office setup that the donor side depends on, against the REAL stack: campaigns on
 * the public needs board, queue slots, and counter walk-ins — on this run's own
 * `E2E Donation admin …` shelter (README §4), driven through the back-office screens.
 *
 * Needs `docker compose up -d` (CouchDB, Mongo, worker, FastAPI) and a seeded catalog
 * (`pnpm seed`). Locally use the dev server — only it skips reCAPTCHA keys:
 *   PLAYWRIGHT_TEST_BASE_URL=http://localhost:5173 \
 *     pnpm exec playwright test e2e/donation-fullstack-admin.test.ts
 * On a writable remote target (`E2E_BASE_URL` + `ALLOW_REMOTE_WRITES=true`, i.e. staging)
 * it runs like any `@critical` suite; read-only targets skip it.
 *
 * Teardown (`teardownRun`, ids from the per-run ledger only): cancel the booking still
 * open as its donor would, delete the shelter (campaigns, slots and the walk-in's
 * append-only ledger row go with its database) and the staff user; the last test (Z)
 * asserts nothing is left. Residue the test side cannot remove: the Mongo intake-buffer /
 * `public_donations` rows of the one booking (retention purges them on its TTL) and the
 * closed `public_shelters` row (dropped by the worker within minutes).
 */

// Exists only as `item_master:canned-fish`: the campaign this spec creates and edits.
const CAMPAIGN_ITEM = 'ปลากระป๋อง';
// The need donors book against in the queue-slot tests (carries `shelf_life_days`).
const BOOKING_ITEM = 'ยาสีฟัน';

const ledger = new RunLedger('donation-fullstack-admin');
let shelter: PublicShelter;
let slotNeed: PublicNeed;
let staff: Staff;
let restoreRecaptcha: (() => Promise<void>) | undefined;

test.afterEach(async ({ page }) => {
	await clearSession(page);
});

/** The public board's line for CAMPAIGN_ITEM at the E2E shelter, if any. */
const boardLine = (request: APIRequestContext) =>
	boardLineFor(request, shelter.code, CAMPAIGN_ITEM);

// Campaigns reach the public board through the worker's Mongo projection.
const SYNC = BOARD_SYNC;

test.describe('Donation full-stack: back office', { tag: ['@critical', '@donation'] }, () => {
	test.describe.configure({ mode: 'serial', timeout: 240_000 });

	test.beforeAll(async ({ request, browser }) => {
		test.skip(!CAN_WRITE, READ_ONLY_REASON);
		test.setTimeout(360_000);
		restoreRecaptcha = await suspendRecaptcha(browser);
		const created = await provisionShelter(browser, ledger, 'admin');
		staff = await createWarehouseStaff(ledger, created.code, 'bo');

		const context = await browser.newContext();
		try {
			slotNeed = await createCampaignViaUi(await context.newPage(), request, staff, created.code, {
				item: BOOKING_ITEM,
				target: 50,
				notes: `e2e admin ${RUN_ID}`
			});
		} finally {
			await context.close();
		}
		shelter = { ...created, needs: [slotNeed] };
	});

	test.afterAll(async ({ request }) => {
		if (!CAN_WRITE) return;
		test.setTimeout(240_000);
		await restoreRecaptcha?.();
		await teardownRun(request, ledger);
	});

	test.describe('needs board (campaigns)', () => {
		test('create → public board → edit → hide → force cut-off → reopen', async ({
			page,
			request
		}) => {
			test.setTimeout(180_000);
			await openBackOffice(page, staff);
			await page.getByRole('tab', { name: 'จัดการความต้องการ' }).click();

			// ── Create ──────────────────────────────────────────────────────────────
			await page.getByRole('button', { name: /สร้างประกาศแบบกำหนดเอง/ }).click();
			await expect(page.getByRole('heading', { name: 'สร้างประกาศขอรับบริจาค' })).toBeVisible();
			const picker = page.locator('#campaign-item-title');
			await picker.fill(CAMPAIGN_ITEM);
			await picker.press('Enter');
			await expect(page.getByText('กระป๋อง', { exact: true }).first()).toBeVisible();
			await page.getByRole('textbox', { name: /จำนวนเป้าหมาย/ }).fill('40');
			await page
				.getByRole('textbox', { name: /เหตุผลหรือรายละเอียดเพิ่มเติม/ })
				.fill(`e2e ${RUN_ID}`);
			await page.getByRole('button', { name: 'ประกาศขอรับบริจาคผ่านหน้าเว็บสาธารณะ' }).click();
			await expect(
				page.getByText(`เพิ่มประกาศความต้องการ "${CAMPAIGN_ITEM}" สำเร็จ`)
			).toBeVisible();

			const row = page.getByRole('row').filter({ hasText: CAMPAIGN_ITEM });
			await expect(row).toBeVisible();
			await expect(row).toContainText('40 กระป๋อง');
			// Every figure carries its unit, and what donors can still book has its own
			// column (#689): จองแล้ว · ในคลัง · เป้าหมาย · คงเหลือรับได้.
			const cells = row.getByRole('cell');
			await expect(cells.nth(1)).toHaveText(/^\s*0\s*กระป๋อง\s*$/);
			await expect(cells.nth(2)).toHaveText(/^\s*0\s*กระป๋อง\s*$/);
			await expect(cells.nth(4)).toHaveText(/^\s*40\s*กระป๋อง\s*$/);

			// The default level on the form is critical; the board reads the stored level.
			await expect.poll(async () => (await boardLine(request))?.urgency, SYNC).toBe('critical');
			expect(Number((await boardLine(request))!.qty_needed)).toBe(40);

			// ── The donor sees it ───────────────────────────────────────────────────
			await clearSession(page);
			// Opening the line proves it is bookable at THIS shelter, not just listed somewhere.
			await openNeed(page, shelter, CAMPAIGN_ITEM);
			await expect(page.getByRole('textbox', { name: 'ชื่อสิ่งของ' })).toHaveValue(CAMPAIGN_ITEM);

			// ── Edit the target ─────────────────────────────────────────────────────
			await openBackOffice(page, staff);
			await page.getByRole('tab', { name: 'จัดการความต้องการ' }).click();
			await row.getByRole('button', { name: 'แก้ไข' }).click();
			await expect(
				page.getByRole('heading', { name: 'แก้ไขประกาศ (Edit Campaign)' })
			).toBeVisible();
			await page.getByRole('textbox', { name: /เป้าหมายที่ต้องการ/ }).fill('25');
			await page.getByRole('button', { name: 'บันทึกการแก้ไข' }).click();
			await expect(row).toContainText('25 กระป๋อง');
			await expect.poll(async () => Number((await boardLine(request))?.qty_needed), SYNC).toBe(25);

			// ── Hide from the public home ───────────────────────────────────────────
			const showOnWeb = row.getByRole('switch', { name: 'แสดงบนหน้าเว็บสาธารณะ' });
			await expect(showOnWeb).toBeChecked();
			await showOnWeb.click();
			await expect(page.getByText(`ซ่อน "${CAMPAIGN_ITEM}" จากหน้าแรก`)).toBeVisible();
			await expect.poll(async () => await boardLine(request), SYNC).toBeUndefined();
			// …and back, so the cut-off below has a public line to close.
			await expect(showOnWeb).not.toBeChecked();
			await showOnWeb.click();
			await expect.poll(async () => (await boardLine(request))?.status, SYNC).toBe('open');

			// ── Force cut-off needs a reason ────────────────────────────────────────
			await row.getByRole('button', { name: 'ปิดรับบริจาคด่วน' }).click();
			const dialog = page.getByRole('dialog', { name: 'ปิดรับบริจาคด่วน' });
			const confirm = dialog.getByRole('button', { name: 'ยืนยันปิดรับ' });
			await expect(confirm).toBeDisabled();
			await dialog.getByRole('textbox', { name: 'เหตุผลการปิดรับ *' }).fill(`คลังเต็ม ${RUN_ID}`);
			await confirm.click();
			await expect(page.getByText(`ปิดรับบริจาคสำหรับ "${CAMPAIGN_ITEM}" แล้ว`)).toBeVisible();
			await expect
				.poll(async () => (await boardLine(request))?.status ?? 'gone', SYNC)
				.not.toBe('open');
			// A need closed by hand takes nothing more, whatever is left of its target.
			await expect(cells.nth(4)).toHaveText(/^\s*0\s*กระป๋อง\s*$/);

			// ── Reopen: no reason asked ─────────────────────────────────────────────
			await row.getByRole('button', { name: 'เปิดรับบริจาคอีกครั้ง' }).click();
			await expect(page.getByText(`เปิดรับบริจาคสำหรับ "${CAMPAIGN_ITEM}" อีกครั้ง`)).toBeVisible();
			await expect.poll(async () => (await boardLine(request))?.status, SYNC).toBe('open');
		});
	});

	test.describe('queue slots (DN-5)', () => {
		// A fresh shelter has no booking and no slot, so fixed evening windows are always free.
		const PICKUP: SlotWindow = { from: '18:00', to: '18:20' };
		const DROPOFF: SlotWindow = { from: '18:30', to: '18:50' };
		const CAPPED: SlotWindow = { from: '19:00', to: '19:20' };

		const openQueue = (page: Page, mode: SlotMode) => openSlots(page, staff, mode);

		/** Anonymous donor up to the logistics step, with `mode` chosen. */
		async function donorAtLogistics(page: Page, mode: RegExp) {
			await clearSession(page);
			await openNeed(page, shelter, slotNeed.name);
			await page.locator('#donor-name').fill(`E2E ดูคิว ${RUN_ID}`);
			await page.locator('#donor-phone').fill('0889012345');
			await page.getByRole('spinbutton', { name: 'ปริมาณ' }).fill('1');
			await page.getByRole('button', { name: 'ถัดไป: นัดหมายการส่งของบริจาค' }).click();
			await page.getByRole('button', { name: mode }).click();
		}

		const windowButton = (page: Page, w: SlotWindow) =>
			page.getByRole('button', { name: new RegExp(`^${w.from} - ${w.to}`) });

		/** Pick `ymd` in the wizard's calendar; its day buttons carry an English full date. */
		async function donorPicksDate(page: Page, ymd: string) {
			await page
				.getByRole('button', { name: /^\d{4}-\d{2}-\d{2}$/ })
				.first()
				.click();
			const label = new Date(`${ymd}T00:00:00`).toLocaleDateString('en-US', {
				weekday: 'long',
				month: 'long',
				day: 'numeric',
				year: 'numeric'
			});
			const day = page.getByRole('button', { name: label, exact: true });
			if (!(await day.isVisible())) await page.getByRole('button', { name: 'Next' }).click();
			await day.click();
			// The popover stays open after a pick; left open, it eats the next click.
			await page.keyboard.press('Escape');
			await expect(page.getByRole('button', { name: ymd, exact: true }).first()).toBeVisible();
		}

		/**
		 * Open a slot row's edit dialog and wait until its open animation has finished: filling
		 * while bits-ui is still mounting the dialog (zoom/fade-in) can lose the typed value, so
		 * the save then sends nothing.
		 */
		async function openEditDialog(page: Page, row: Locator) {
			await row.getByRole('button', { name: 'แก้ไข' }).click();
			// Not pinned to the start time: saving clears the dialog's `editing`, which rewrites its
			// title, so a title-specific name would stop matching and `toBeHidden` would pass vacuously.
			const dialog = page.getByRole('dialog', { name: /^แก้ไขช่วง/ });
			await expect(dialog).toBeVisible();
			await dialog.evaluate((el) =>
				Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished))
			);
			return dialog;
		}

		/** The slot screen's date box takes the Thai dd/mm/yyyy (Gregorian year). */
		async function staffPicksDate(page: Page, ymd: string) {
			const [y, m, d] = ymd.split('-');
			const box = page.getByRole('textbox', { name: 'วันที่ของช่วงเวลา' });
			await box.fill(`${d}/${m}/${y}`);
			await box.press('Enter');
			await expect(page.getByRole('heading', { name: `ช่วงเวลาวันที่ ${ymd}` })).toBeVisible();
		}

		test('pickup slot with 1 trip: booked → full for the next donor → freed by a cancel', async ({
			page
		}) => {
			await openQueue(page, 'รถศูนย์ไปรับ');
			const slot = await addSlotViaUi(page, PICKUP, 1);
			await expect(slot).toContainText('เปิดรับ');
			await expect(slot).toContainText('จองแล้ว 0 / 1 เที่ยว');

			await clearSession(page);
			const { bookingRef, trackingToken } = await bookAsDonor(page, {
				shelter,
				need: slotNeed,
				ledger,
				donorName: `E2E รถไปรับ ${RUN_ID}`,
				phone: '0878901234',
				mode: {
					kind: 'pickup',
					address: `99/1 ถ.ทดสอบ (e2e ${RUN_ID})`,
					slot: new RegExp(`^${PICKUP.from} - ${PICKUP.to} ว่าง`)
				}
			});
			await expect
				.poll(async () => {
					const d = await findDonation(shelter.code, bookingRef);
					return (d?.logistics as { pickup_address?: string } | undefined)?.pickup_address;
				})
				.toContain(RUN_ID);

			// Next donor: the one trip is taken.
			await donorAtLogistics(page, /ต้องการให้รถศูนย์ไปรับ/);
			await expect(windowButton(page, PICKUP)).toBeDisabled();
			await expect(windowButton(page, PICKUP)).not.toHaveAccessibleName(/ว่าง/);

			await openQueue(page, 'รถศูนย์ไปรับ');
			await expect(slot).toContainText('คิวเต็ม');
			await expect(slot).toContainText('จองแล้ว 1 / 1 เที่ยว');
			// Booked → it cannot be deleted, only closed.
			await expect(slot.getByRole('button', { name: 'ลบ' })).toBeDisabled();
			await expect(slot).toContainText('มีผู้จองแล้ว ลบไม่ได้');

			// The first donor cancels — the trip goes back on offer.
			await clearSession(page);
			await page.goto(`/donations/track/${trackingToken}`);
			await page.getByRole('button', { name: 'ยกเลิกการจองนี้' }).click();
			await page.getByRole('button', { name: 'ยืนยันยกเลิกการจอง' }).click();
			await expect
				.poll(async () => (await findDonation(shelter.code, bookingRef))?.status)
				.toBe('cancelled');
			await donorAtLogistics(page, /ต้องการให้รถศูนย์ไปรับ/);
			await expect(windowButton(page, PICKUP)).toBeEnabled();
			await expect(windowButton(page, PICKUP)).toHaveAccessibleName(/ว่าง/);
		});

		test('drop-off slot the staff close stays listed but cannot be picked, until reopened', async ({
			page
		}) => {
			await openQueue(page, 'ผู้บริจาคมาส่งเอง');
			const slot = await addSlotViaUi(page, DROPOFF);
			await expect(slot).toContainText('ไม่จำกัด');

			await donorAtLogistics(page, /^นำมาส่งด้วยตนเอง$/);
			await expect(windowButton(page, DROPOFF)).toBeEnabled();

			await openQueue(page, 'ผู้บริจาคมาส่งเอง');
			await slot.getByRole('button', { name: 'งดรับ' }).click();
			await expect(slot.getByRole('button', { name: 'เปิดรับ' })).toBeVisible();

			await donorAtLogistics(page, /^นำมาส่งด้วยตนเอง$/);
			await expect(windowButton(page, DROPOFF)).toBeDisabled();
			await expect(windowButton(page, DROPOFF)).not.toHaveAccessibleName(/ว่าง/);

			// Reopen — the window is bookable again.
			await openQueue(page, 'ผู้บริจาคมาส่งเอง');
			await slot.getByRole('button', { name: 'เปิดรับ' }).click();
			await expect(slot.getByRole('button', { name: 'งดรับ' })).toBeVisible();
			await donorAtLogistics(page, /^นำมาส่งด้วยตนเอง$/);
			await expect(windowButton(page, DROPOFF)).toBeEnabled();
			await expect(windowButton(page, DROPOFF)).toHaveAccessibleName(/ว่าง/);
		});

		test('staff edit a window (end, ceiling, note), then delete it while nobody has booked it', async ({
			page
		}) => {
			await openQueue(page, 'ผู้บริจาคมาส่งเอง');
			const original = await addSlotViaUi(page, CAPPED);
			await expect(original).toContainText('ไม่จำกัด');

			// Edit: the start is the window's identity, so only end / ceiling / note move.
			const [h, m] = CAPPED.from.split(':').map(Number);
			const endMin = h * 60 + m + 15;
			const newTo = `${String(Math.floor(endMin / 60)).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}`;
			const note = `ประตู 2 (e2e ${RUN_ID})`;
			const dialog = await openEditDialog(page, original);
			await pickTime(page, '#edit-slot-to', newTo);
			const capacity = dialog.locator('#edit-slot-capacity');
			await capacity.fill('2');
			await expect(capacity).toHaveValue('2');
			const noteBox = dialog.locator('#edit-slot-note');
			await noteBox.fill(note);
			await expect(noteBox).toHaveValue(note);
			await dialog.getByRole('button', { name: 'บันทึกการแก้ไข' }).click();
			await expect(page.getByText(`แก้ไขช่วง ${CAPPED.from} - ${newTo} แล้ว`)).toBeVisible();
			await expect(dialog).toBeHidden();

			const edited = slotRow(page, { from: CAPPED.from, to: newTo });
			await expect(edited).toContainText('จองแล้ว 0 / 2 คิว');
			await expect(edited).toContainText('ประตู 2');

			// Lift the ceiling again from the same dialog.
			const reopened = await openEditDialog(page, edited);
			const ceiling = reopened.locator('#edit-slot-capacity');
			await ceiling.fill('');
			await expect(ceiling).toHaveValue('');
			await reopened.getByRole('button', { name: 'บันทึกการแก้ไข' }).click();
			await expect(reopened).toBeHidden();
			await expect(edited).toContainText('ไม่จำกัด');

			// Same start again → refused; still one row for it.
			await pickTime(page, '#slot-from', CAPPED.from);
			await pickTime(page, '#slot-to', CAPPED.to);
			await page.getByRole('button', { name: 'เพิ่มช่วงเวลา' }).click();
			await expect(page.getByText(`มีช่วงเวลา ${CAPPED.from} ของวันนี้อยู่แล้ว`)).toBeVisible();
			await expect(edited).toHaveCount(1);

			// Nobody booked it → delete is offered, behind a confirmation.
			await edited.getByRole('button', { name: 'ลบ' }).click();
			const confirm = page.getByRole('alertdialog', { name: new RegExp(`^ลบช่วง ${CAPPED.from}`) });
			await confirm.getByRole('button', { name: 'ยืนยันลบ' }).click();
			await expect(page.getByText(`ลบช่วง ${CAPPED.from} - ${newTo} แล้ว`)).toBeVisible();
			await expect(edited).toHaveCount(0);
			const slotId = `donation_slot:dropoff:${todayYmd()}:${CAPPED.from}`;
			expect(
				(await couchReq('GET', `/${shelterDb(shelter.code)}/${encodeURIComponent(slotId)}`)).status
			).toBe(404);
		});

		test('another day: no truck until staff open the day (เปิดรอบรถทั้งวัน), then donors see it', async ({
			page
		}) => {
			const tomorrow = bangkokToday(new Date(Date.now() + 24 * 3600 * 1000));

			// Donor: tomorrow has no truck — told so, nothing to book.
			await donorAtLogistics(page, /ต้องการให้รถศูนย์ไปรับ/);
			await donorPicksDate(page, tomorrow);
			await expect(page.getByText(/ศูนย์นี้ยังไม่เปิดรอบรถเข้ารับของในวันที่เลือก/)).toBeVisible();
			await expect(page.getByRole('button', { name: 'ยืนยันการจองคิวบริจาค' })).toBeDisabled();

			// …while dropping off yourself falls back to the standard windows.
			await page.getByRole('button', { name: 'นำมาส่งด้วยตนเอง' }).click();
			await expect(
				page.getByRole('button', { name: /^\d{2}:\d{2} - \d{2}:\d{2} ว่าง/ })
			).toHaveCount(5);

			// Staff: open tomorrow's truck in one click — it needs a trip count first.
			await openQueue(page, 'รถศูนย์ไปรับ');
			await staffPicksDate(page, tomorrow);
			const standard = page.getByRole('button', { name: 'เปิดรอบรถทั้งวัน' });
			await standard.click();
			await expect(page.getByText('กรอกจำนวนเที่ยวรถก่อน แล้วค่อยกดเปิดทั้งวัน')).toBeVisible();
			await page.locator('#slot-capacity').fill('2');
			await standard.click();
			const rows = page.getByRole('listitem').filter({ hasText: 'จองแล้ว 0 / 2 เที่ยว' });
			await expect(rows).toHaveCount(5);
			await standard.click();
			await expect(page.getByText('วันนี้มีช่วงเวลามาตรฐานครบแล้ว')).toBeVisible();

			// Donor: tomorrow now offers the five trips.
			await donorAtLogistics(page, /ต้องการให้รถศูนย์ไปรับ/);
			await donorPicksDate(page, tomorrow);
			await expect(
				page.getByRole('button', { name: /^\d{2}:\d{2} - \d{2}:\d{2} ว่าง/ })
			).toHaveCount(5);
		});

		test('invalid add form is refused with the reason, not raw validation JSON', async ({
			page
		}) => {
			await openQueue(page, 'รถศูนย์ไปรับ');
			const add = page.getByRole('button', { name: 'เพิ่มช่วงเวลา' });
			const toast = page.locator('[data-sonner-toast]').last();

			// The picker cannot be emptied, so the bad input left is an end before the start.
			await pickTime(page, '#slot-from', '10:00');
			await pickTime(page, '#slot-to', '09:00');
			await add.click();
			await expect(toast).toContainText('เวลาสิ้นสุดต้องหลังเวลาเริ่ม');
			await expect(toast).not.toContainText('[');

			// Times fine, but a truck window needs a trip count.
			await pickTime(page, '#slot-from', '09:00');
			await pickTime(page, '#slot-to', '10:00');
			await add.click();
			await expect(page.getByText('คิวรถไปรับต้องกำหนดจำนวนเที่ยว')).toBeVisible();
		});

		test('slot form buttons stay inside their card on a desktop screen', async ({ page }) => {
			// Regression: the two form buttons sat side by side from `sm` up, and Button being
			// `shrink-0` pushed the second one out of its card, under the list, unclickable.
			await page.setViewportSize({ width: 1280, height: 720 });
			for (const mode of ['ผู้บริจาคมาส่งเอง', 'รถศูนย์ไปรับ'] as const) {
				await openQueue(page, mode);
				const card = page
					.locator('div')
					.filter({ has: page.getByRole('button', { name: 'เพิ่มช่วงเวลา' }) })
					.filter({ has: page.locator('#slot-date') })
					.last();
				const cardBox = (await card.boundingBox())!;
				for (const name of ['เพิ่มช่วงเวลา', /เปิดรอบรถทั้งวัน|ดึงช่วงมาตรฐานมาแก้/]) {
					const box = (await page.getByRole('button', { name }).boundingBox())!;
					expect(
						box.x + box.width,
						`${mode}: "${name}" ends at x=${Math.round(box.x + box.width)}, card at x=${Math.round(cardBox.x + cardBox.width)}`
					).toBeLessThanOrEqual(cardBox.x + cardBox.width);
				}
			}
		});
	});

	test.describe('scan station walk-in', () => {
		test('counter walk-in goes straight to received with a ledger row', async ({ page }) => {
			await openBackOffice(page, staff);
			await page.getByRole('button', { name: 'รับบริจาคหน้าเคาน์เตอร์' }).click();
			await expect(
				page.getByRole('heading', { name: 'บันทึกข้อมูลบริจาคหน้าเคาน์เตอร์' })
			).toBeVisible();

			const save = page.getByRole('button', { name: 'บันทึกและตรวจรับพัสดุ' });
			await page
				.getByRole('textbox', { name: 'ชื่อผู้บริจาค/ผู้ติดต่อ *' })
				.fill(`E2E Walk-in ${RUN_ID}`);
			await page.getByRole('textbox', { name: 'เบอร์โทรศัพท์ (ถ้ามี)' }).fill('0801234567');
			// Searchable item picker (#638): type part of the name, then pick the row.
			const itemPicker = page.getByRole('combobox', { name: /^เลือกประเภทสิ่งของ/ });
			// Thai text is inserted without key events, so open the list with ArrowDown first.
			await itemPicker.click();
			await itemPicker.press('ArrowDown');
			await itemPicker.pressSequentially('สบู่');
			await page.getByRole('option', { name: /^สบู่ก้อน/ }).click();
			await page.getByRole('textbox', { name: 'จำนวนที่รับจริง *' }).fill('3');
			// สบู่ก้อน carries `shelf_life_days`, so the walk-in will not save without an expiry.
			await fillExpiry(page.getByRole('textbox', { name: 'วันหมดอายุ' }));

			const posted = page.waitForResponse(
				(r) => r.url().endsWith('/api/back-office/donations') && r.request().method() === 'POST'
			);
			await save.click();
			const res = await posted;
			const body = (await res.json()) as { success: boolean; error?: string } & Record<
				string,
				unknown
			>;
			expect(body.success, `walk-in failed: ${body.error}`).toBe(true);

			const walkin = await couchReq('POST', `/${shelterDb(shelter.code)}/_find`, {
				selector: { type: 'donation', 'donor.name': `E2E Walk-in ${RUN_ID}` },
				limit: 1
			});
			const doc = (walkin.data as { docs: Record<string, unknown>[] }).docs[0];
			expect(doc, 'walk-in donation doc').toBeTruthy();
			expect(doc.status).toBe('received');
			expect(doc.channel ?? doc.source).toMatch(/walk/);
			const soap = await catalogItem('สบู่ก้อน');
			expect(await ledgerRowsFor(shelter.code, doc._id as string)).toEqual([
				expect.objectContaining({ item_id: soap.id, qty: '3' })
			]);
			expect(await findDonation(shelter.code, doc.booking_ref as string)).toBeTruthy();
		});
	});

	test('Z teardown leaves nothing of this run behind', async ({ request }) => {
		test.setTimeout(240_000);
		const run = await teardownRun(request, ledger);
		// The ledger may also hold shelters from an aborted earlier run; this teardown purges those too.
		expect(run.shelters).toContain(shelter.code);
		await expectRunGone(request, run);
	});
});
