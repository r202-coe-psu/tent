// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import type { OverviewQueries } from '../application/queries';

const NOW = new Date('2026-12-26T12:00:00+07:00');
const TODAY = '2026-12-26';

type FakeQuery = { data: unknown; isError: boolean; refetch: () => void };
const mocks = vi.hoisted(() => ({ queries: {} as Record<string, unknown> }));

vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
vi.mock('../application/queries', () => ({ useOverviewQueries: () => mocks.queries }));

import ShelterOverviewPage from './shelter-overview-page.svelte';

const ok = (data: unknown): FakeQuery => ({
	data,
	isError: false,
	refetch: vi.fn()
});
const failed = (): FakeQuery => ({ ...ok(undefined), isError: true });
const loading = (): FakeQuery => ok(undefined);

const people = (over = {}) => ({
	in_shelter: 0,
	temporary_leave: 0,
	pre_registered: 0,
	kiosk_registered: 0,
	arriving: 0,
	...over
});
const shift = (over = {}) => ({
	id: 's1',
	date: TODAY,
	end_date: TODAY,
	start_time: '11:00',
	end_time: '16:00',
	quota: 3,
	...over
});
const master = (id: string, category: string) => ({
	_id: `item_master:${id}`,
	type: 'item_master',
	name: id,
	category,
	base_unit: 'kg',
	conversions: []
});
const ledgerRow = (id: string, qty: string) => ({
	_id: `stock_ledger:${id}${qty}`,
	type: 'stock_ledger',
	item_id: `item_master:${id}`,
	qty,
	unit: 'kg',
	reason: 'donation',
	occurred_at: '2026-12-01T00:00:00.000Z',
	created_at: '2026-12-01T00:00:00.000Z'
});
const donation = (ref: string, over = {}) => ({
	booking_ref: ref,
	shelter_code: 'SH001',
	status: 'verifying',
	donor_name: 'สมชาย ใจดี',
	donor_phone: '0812344021',
	donor_email: 'somchai@example.com',
	delivery_method: 'self_dropoff',
	items: [{ free_text: 'ผ้าห่ม', qty: '20', unit: 'ผืน', review_status: 'approved' }],
	point_receipts: [],
	slot: { date: TODAY, from: '13:00', to: '15:00' },
	...over
});

const incident = (id: string, over = {}) => ({
	_id: `shelter_incident:${id}`,
	title: `เหตุ ${id}`,
	location_detail: 'โซน B เต็นท์ 14',
	category: 'dispute',
	severity: 'high',
	current_status: 'reported',
	occurred_at: `${TODAY}T03:00:00.000Z`,
	created_at: `${TODAY}T03:33:00.000Z`,
	reported_by: 'reporter_x',
	assigned_to: 'staff_a',
	complainant: { type: 'external', evacuee_id: null, name_or_detail: 'ผู้แจ้งลับ' },
	respondent: { status: 'known_external', evacuee_id: null, name_or_detail: 'คู่กรณีลับ' },
	...over
});

function setQueries(over: Record<string, FakeQuery> = {}) {
	mocks.queries = {
		occupancy: ok(people()),
		donations: ok([]),
		shelter: ok({ capacity: 100 }),
		shelterNames: ok({}),
		mealSessions: ok([]),
		mealPlans: ok([]),
		mealServices: ok([]),
		mealReceipts: ok([]),
		jobs: ok([]),
		assignments: ok([]),
		tickets: ok([]),
		referrals: ok([]),
		ledger: ok([]),
		supplyItems: ok([]),
		itemMasters: ok([]),
		itemCategories: ok([]),
		units: ok([]),
		thresholdOverrides: ok([]),
		incomingStock: ok({ items: [], unmatched_count: 0 }),
		incidents: ok([]),
		shelterStaff: ok([]),
		...over
	} satisfies Record<keyof OverviewQueries, FakeQuery>;
}

let instance: ReturnType<typeof mount> | null = null;

function render() {
	instance = mount(ShelterOverviewPage, {
		target: document.body,
		props: { shelterCode: 'SH001' }
	});
	flushSync();
}
const text = (el: Element | null | undefined) =>
	(el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const region = (name: string) => {
	const heading = [...document.querySelectorAll('h2, h3')].find((h) => text(h) === name);
	const found = heading?.closest('section, article');
	if (!found) throw new Error(`no section "${name}"`);
	return found;
};
const dialog = () => document.querySelector('[role="dialog"]');
async function press(scope: Element, label: string) {
	const button = [...scope.querySelectorAll('button')].find((b) =>
		(b.getAttribute('aria-label') ?? text(b)).includes(label)
	);
	if (!button) throw new Error(`no button "${label}" in: ${text(scope)}`);
	button.click();
	flushSync();
	await tick();
}

beforeEach(() => {
	vi.useFakeTimers({ now: NOW, toFake: ['Date', 'setInterval', 'clearInterval'] });
	setQueries();
});
afterEach(async () => {
	if (instance) await unmount(instance);
	instance = null;
	document.body.innerHTML = '';
	vi.useRealTimers();
});

describe('centre overview page (CR-267 §10)', () => {
	it('explains how each number card is counted when its hint is pressed', async () => {
		render();
		for (const [title, part] of [
			['ผู้เข้าพัก', 'ความจุ − ผู้เข้าพัก − รอเข้าพัก'],
			['มื้ออาหาร', 'ผลรวมทุกเมนูที่ครัววางแผนไว้'],
			['อาสาสมัครวันนี้', 'คนที่เกินจำนวนของกะ และเจ้าหน้าที่']
		]) {
			expect(text(document.body)).not.toContain(part);
			await press(region(title), `คำอธิบาย${title}`);
			expect(text(document.body)).toContain(part);
		}
	});

	it('shows the people card with places, waiting people and the level in words', () => {
		setQueries({
			occupancy: ok(
				people({
					in_shelter: 1248,
					temporary_leave: 12,
					pre_registered: 25,
					kiosk_registered: 10,
					arriving: 30
				})
			),
			shelter: ok({ capacity: 1500 })
		});
		render();
		const card = text(region('ผู้เข้าพัก'));
		expect(card).toContain('1,260');
		expect(card).toContain('ต้องดู');
		expect(card).toContain('ว่าง 200 ที่');
		expect(card).toContain('รอเข้าพัก กันที่ไว้แล้ว 40 คน');
		expect(card).toContain('ลงทะเบียนล่วงหน้า 25 คน');
	});

	it('leaves the held-places line out when nobody is waiting', () => {
		setQueries({ occupancy: ok(people({ in_shelter: 10 })) });
		render();
		const card = text(region('ผู้เข้าพัก'));
		expect(card).toContain('ลงทะเบียนล่วงหน้า 0 คน');
		expect(card).not.toContain('รอเข้าพัก');
	});

	it('says a section failed instead of showing 0, and keeps the other sections', () => {
		setQueries({ occupancy: failed() });
		render();
		const card = text(region('ผู้เข้าพัก'));
		expect(card).toContain('โหลดข้อมูลไม่สำเร็จ');
		expect(card).not.toMatch(/\d/);
		expect(text(region('อาสาสมัครวันนี้'))).not.toContain('โหลดข้อมูลไม่สำเร็จ');
		expect(text(region('มื้ออาหาร'))).toContain('ยังไม่มีแผนมื้อวันนี้');
	});

	it('retries only what the failed section needs', async () => {
		const tickets = failed();
		const jobs = ok([]);
		setQueries({ tickets, jobs });
		render();
		await press(region('คลัง / ตั๋วเบิก'), 'ลองใหม่');
		expect(tickets.refetch).toHaveBeenCalledOnce();
		expect(jobs.refetch).not.toHaveBeenCalled();
	});

	it('shows no number while a section is still loading', () => {
		setQueries({ occupancy: loading() });
		render();
		const card = region('ผู้เข้าพัก');
		expect(card.querySelector('[aria-busy="true"]')).not.toBeNull();
		expect(text(card)).not.toMatch(/\d/);
	});

	it('starts at the cards, with no page title or date line', () => {
		render();
		expect(document.querySelector('h1')).toBeNull();
		expect(text(document.body)).not.toMatch(/ข้อมูลถึง|2569|อัปเดตล่าสุดไม่สำเร็จ/);
	});

	it('still warns when a later refresh failed and old numbers are on screen', () => {
		setQueries({ occupancy: { ...ok(people({ in_shelter: 10 })), isError: true } });
		render();
		expect(text(region('ผู้เข้าพัก'))).toContain('10');
		expect(text(document.querySelector('[role="status"]'))).toBe(
			'อัปเดตล่าสุดไม่สำเร็จ กำลังแสดงข้อมูลเดิม'
		);
	});

	it.each([
		'mealSessions',
		'mealPlans',
		'mealServices',
		'mealReceipts',
		'jobs',
		'assignments',
		'tickets',
		'referrals',
		'ledger',
		'supplyItems',
		'itemMasters',
		'itemCategories',
		'thresholdOverrides',
		'donations',
		'incidents'
	])('warns when %s keeps its old data after a failed refresh', (key) => {
		setQueries({ [key]: { ...ok([]), isError: true } });
		render();
		expect(text(document.querySelector('[role="status"]'))).toContain('กำลังแสดงข้อมูลเดิม');
		expect(text(document.body)).not.toContain('โหลดข้อมูลไม่สำเร็จ');
	});

	it('leaves a section that never loaded to say so itself', () => {
		setQueries({ tickets: failed() });
		render();
		expect(document.querySelector('[role="status"]')).toBeNull();
	});

	it('lists the short shifts in a read-only popup that links to the assignment page', async () => {
		setQueries({
			jobs: ok([{ _id: 'job:J1', title: 'ครัวกลาง', status: 'open', shifts: [shift()] }])
		});
		render();
		expect(text(region('อาสาสมัครวันนี้'))).toContain('ขาด 3 คน');
		await press(region('อาสาสมัครวันนี้'), 'ดูกะที่ขาดคน');
		expect(text(dialog())).toMatch(/ครัวกลาง.*11:00–16:00.*0 \/ 3/);
		expect(dialog()?.querySelector('a')?.getAttribute('href')).toBe(
			'/back-office/volunteers/jobs/job%3AJ1/assign?shift=s1'
		);
		expect(dialog()?.querySelector('input, form')).toBeNull();
	});

	it('splits stock into goods and food, and opens the items of one card', async () => {
		setQueries({
			itemMasters: ok([
				master('ข้าวสาร', 'item_category:food'),
				master('ไข่', 'item_category:food'),
				master('สบู่', 'item_category:hygiene')
			]),
			ledger: ok([
				ledgerRow('ข้าวสาร', '10'),
				ledgerRow('ไข่', '5'),
				ledgerRow('ไข่', '-5'),
				ledgerRow('สบู่', '7')
			]),
			incomingStock: ok({
				items: [{ item_id: 'item_master:ไข่', qty: '30', earliest_date: TODAY }],
				unmatched_count: 0
			})
		});
		render();
		expect(text(region('อาหาร'))).toMatch(/หมด 1 รายการ/);
		expect(text(region('ของใช้'))).toMatch(/หมด 0 รายการ/);
		await press(region('อาหาร'), 'หมด 1 รายการ');
		expect(text(dialog())).toContain('ไข่');
		expect(text(dialog())).toContain('30');
		expect(text(dialog())).not.toContain('ข้าวสาร');
	});

	it('shows a coming donation without the full name, phone or email of the donor', async () => {
		setQueries({ donations: ok([donation('DN-1'), donation('DN-2', { shelter_code: 'SH002' })]) });
		render();
		const card = region('ของบริจาคที่กำลังมา');
		expect(text(card)).toContain('วันนี้ 13:00–15:00');
		expect(card.querySelectorAll('li')).toHaveLength(1);
		await press(card, 'ดูใบบริจาค');
		expect(text(dialog())).toMatch(/DN-1.*xxx-xxx-4021/);
		expect(text(dialog())).toContain('ผ้าห่ม');
		expect(document.body.innerHTML).not.toMatch(/ใจดี|0812344021|example\.com/);
	});

	it('warns by name when the stock history of an item is inconsistent', () => {
		setQueries({
			itemMasters: ok([master('rice', 'item_category:food')]),
			ledger: ok([
				ledgerRow('rice', '10'),
				{ ...ledgerRow('rice', '-4'), lot_ref: 'stock_ledger:missing' }
			])
		});
		render();
		expect(text(region('อาหาร'))).toContain('ประวัติคลังของ rice ไม่สอดคล้องกัน');
		expect(text(region('ของใช้'))).not.toContain('ไม่สอดคล้องกัน');
	});

	it('opens the slip of a donation task on top of the to-do popup, donor masked', async () => {
		setQueries({
			donations: ok([donation('DN-1', { slot: { date: TODAY, from: '08:00', to: '09:00' } })])
		});
		render();
		await press(region('ของบริจาค'), 'ดูงาน');
		expect(text(dialog())).toMatch(/ผ้าห่ม 20 ผืน สมชาย ใ\*+ เลยนัดยังไม่มา เลยมา 3 ชม\./);
		await press(dialog()!, 'ดูรายละเอียด');
		const titles = [...document.querySelectorAll('[role="dialog"]')].map((el) => text(el));
		expect(titles.some((title) => title.includes('ใบบริจาค DN-1'))).toBe(true);
		expect(titles.some((title) => title.includes('งานค้างแต่ละสถานะ'))).toBe(true);
		expect(document.body.innerHTML).not.toMatch(/ใจดี|0812344021|example\.com/);
	});

	it('says how many more donations are coming above the link, only when there are more', () => {
		const slips = (n: number) => Array.from({ length: n }, (_, i) => donation(`DN-${i + 1}`));
		setQueries({ donations: ok(slips(5)) });
		render();
		const card = region('ของบริจาคที่กำลังมา');
		expect(card.querySelectorAll('li')).toHaveLength(3);
		expect(text(card)).toMatch(/และอีก 2 ใบ\s*ดูของบริจาคทั้งหมด/);
	});

	it('does not mention more donations when all of them are shown', () => {
		setQueries({ donations: ok([donation('DN-1'), donation('DN-2'), donation('DN-3')]) });
		render();
		expect(text(region('ของบริจาคที่กำลังมา'))).not.toContain('และอีก');
	});

	it('draws one bar per group, scaled to the largest, red when overdue and none for zero', () => {
		const ticket = (no: string, status: string, time: string) => ({
			_id: `requisition_ticket:${no}`,
			ticket_no: no,
			status,
			items: [],
			created_at: `${TODAY}T${time}:00+07:00`
		});
		setQueries({
			tickets: ok([
				ticket('TK-1', 'PENDING_PICK', '07:00'),
				ticket('TK-2', 'IN_TRANSIT', '11:00'),
				ticket('TK-3', 'IN_TRANSIT', '11:00')
			])
		});
		render();
		const bars = [...region('คลัง / ตั๋วเบิก').querySelectorAll<HTMLElement>('[data-bar]')];
		expect(bars.map((bar) => [bar.dataset.bar, bar.style.height])).toEqual([
			['PENDING_PICK', '50%'],
			['READY_FOR_DISPATCH', '0%'],
			['IN_TRANSIT', '100%']
		]);
		expect(bars.map((bar) => bar.className.includes('bg-red-600'))).toEqual([true, false, false]);
	});

	it('shows overdue work per area and filters its popup by group', async () => {
		const ticket = (no: string, status: string, time: string) => ({
			_id: `requisition_ticket:${no}`,
			ticket_no: no,
			status,
			items: [],
			created_at: `${TODAY}T${time}:00+07:00`
		});
		setQueries({
			tickets: ok([
				ticket('TK-NEW', 'IN_TRANSIT', '11:00'),
				ticket('TK-OLD', 'PENDING_PICK', '07:00')
			])
		});
		render();
		const area = region('คลัง / ตั๋วเบิก');
		expect(text(area)).toContain('เกินเกณฑ์ 1');
		expect(text(area)).toContain('ค้างนานสุด 5 ชม.');
		expect(text(area)).not.toContain('TK-OLD');
		expect(text(region('ครัว'))).toContain('ไม่มีงานค้าง');
		await press(area, 'ดูงาน');
		expect(text(dialog())).toMatch(/รอจัดของเกิน 4 ชม\..*TK-OLD.*TK-NEW/);
		expect(text(dialog())).toMatch(/ตามเวลาที่ค้าง: < 2 ชม\. 1\s?2–4 ชม\. 0\s?> 4 ชม\. 1/);
		await press(dialog()!, 'รอจัดของ');
		expect(text(dialog())).toContain('TK-OLD');
		expect(text(dialog())).not.toContain('TK-NEW');

		const bar = (label: string) =>
			[...dialog()!.querySelectorAll('button')].find((b) => text(b).includes(label))!;
		expect(bar('รอจัดของ').getAttribute('aria-pressed')).toBe('true');
		expect(bar('รอจัดของ').querySelector<HTMLElement>('[data-bar]')?.style.height).toBe('100%');
		expect(bar('พร้อมจัดส่ง').disabled).toBe(true);
		expect(text(dialog())).toContain('เฉพาะ รอจัดของ');
		await press(dialog()!, 'รอจัดของ');
		expect(text(dialog())).toContain('TK-NEW');
		expect(text(dialog())).not.toContain('เฉพาะ');
	});

	it('colours a card border only when its status needs a look', () => {
		const review = (hour: string) =>
			donation(`DN-${hour}`, {
				status: 'pending_review',
				declared_at: `${TODAY}T${hour}:00:00+07:00`
			});
		setQueries({
			occupancy: ok(people({ in_shelter: 85 })),
			donations: ok([review('11')]),
			itemMasters: ok([master('rice', 'item_category:food')]),
			ledger: ok([ledgerRow('rice', '10'), ledgerRow('rice', '-10')])
		});
		render();
		const borders = (el: Element) =>
			['amber', 'red'].filter((c) => el.className.includes(`border-${c}-200`));
		expect(borders(region('ผู้เข้าพัก'))).toEqual(['amber']);
		expect(borders(region('มื้ออาหาร'))).toEqual([]);
		expect(borders(region('ของบริจาค'))).toEqual(['amber']);
		expect(borders(region('กะงาน'))).toEqual([]);
		const stock = [...region('อาหาร').querySelectorAll('button')];
		expect(stock.map((card) => card.className.includes('bg-red-50'))).toEqual([
			true,
			false,
			false,
			false,
			false
		]);
		if (instance) unmount(instance);

		setQueries({
			occupancy: ok(people({ in_shelter: 10 })),
			donations: ok([review('01')])
		});
		render();
		expect(borders(region('ผู้เข้าพัก'))).toEqual([]);
		expect(borders(region('ของบริจาค'))).toEqual(['red']);
	});

	describe('incidents (§11)', () => {
		const section = () => region('เหตุการณ์ในศูนย์');
		const links = () =>
			[...section().querySelectorAll('a')].map((a) => [text(a), a.getAttribute('href')]);

		it('sits between food and the to-do section', () => {
			render();
			const order = [...document.querySelectorAll('h2')].map((h) => text(h));
			expect(order.slice(-3)).toEqual(['อาหาร', 'เหตุการณ์ในศูนย์', 'ต้องจัดการ']);
		});

		it('links every count to the list already filtered by that status', () => {
			setQueries({
				incidents: ok([
					incident('1'),
					incident('2'),
					incident('3', { current_status: 'action_in_progress' }),
					incident('4', { current_status: 'resolved' }),
					incident('5', { current_status: 'resolved' }),
					incident('6', { current_status: 'closed' })
				])
			});
			render();
			expect(text(section())).toContain('ยังไม่ปิด 5 เคส');
			expect(links().filter(([, href]) => href?.includes('?'))).toEqual([
				['ยังไม่ดำเนินการ 2 เคส ดูรายการ', '/back-office/incidents?status=reported'],
				['กำลังดำเนินการ 1 เคส ดูรายการ', '/back-office/incidents?status=action_in_progress'],
				['จัดการเรียบร้อย 2 เคส ดูรายการ', '/back-office/incidents?status=resolved'],
				['ดูทั้งหมด 5 รายการ', '/back-office/incidents?status=open']
			]);
		});

		it('shows a case with its place, owner, status, open time and a link to its page', () => {
			setQueries({
				incidents: ok([incident('1')]),
				shelterStaff: ok([{ name: 'staff_a', display_name: 'วิชัย น.' }])
			});
			render();
			expect(text(section().querySelector('li'))).toBe(
				'สูง เหตุ 1 โซน B เต็นท์ 14 · เจ้าของเคส วิชัย น. ยังไม่ดำเนินการ เปิดมาแล้ว 1 ชม. 27 นาที ดูรายละเอียด'
			);
			const link = section().querySelector('li a');
			expect(link?.getAttribute('href')).toBe('/back-office/incidents/shelter_incident%3A1');
			expect(link?.getAttribute('aria-label')).toBe('ดูรายละเอียด เหตุ 1');
			expect(section().querySelector('button')).toBeNull();
			expect(section().innerHTML).not.toMatch(/ลับ|reporter_x/);
		});

		it('greys out a status with no case, and says when nothing is open', () => {
			setQueries({ incidents: ok([incident('1', { current_status: 'closed' })]) });
			render();
			expect(text(section())).toContain('ยังไม่ดำเนินการ 0 เคส');
			expect(text(section())).toContain('ไม่มีเหตุการณ์ที่ยังไม่ปิด');
			expect(links()).toEqual([]);
		});

		it('says it failed instead of showing 0, and keeps the other sections', () => {
			setQueries({ incidents: failed() });
			render();
			expect(text(section())).toContain('โหลดข้อมูลไม่สำเร็จ');
			expect(text(section())).not.toMatch(/\d/);
			expect(text(region('อาหาร'))).not.toContain('โหลดข้อมูลไม่สำเร็จ');
		});

		it('still shows the cases when the staff names cannot be read', () => {
			setQueries({ incidents: ok([incident('1')]), shelterStaff: failed() });
			render();
			expect(text(section().querySelector('li'))).toContain('เจ้าของเคส staff_a');
		});
	});
});
