// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount, type Snippet } from 'svelte';
import { QueryClient, QueryClientProvider } from '@tanstack/svelte-query';
import type { DonationOverview, OverviewSlip } from '../domain/donation-overview';

vi.setConfig({ testTimeout: 20_000 });

const downloadCsv = vi.hoisted(() => vi.fn());
const stock = vi.hoisted(() => ({ isLoading: false }));
vi.mock('$lib/utils/download-csv', () => ({ downloadCsv }));
vi.mock('$lib/features/operations', () => ({
	useStockFormItems: () => ({
		items: [{ _id: 'item:rice', name: 'ข้าวสาร' }],
		isLoading: stock.isLoading
	})
}));
vi.mock('$lib/features/catalog', () => ({
	useUnitsOfMeasure: () => ({ data: [] }),
	formatUnit: (unit: string) => (unit === 'kg' ? 'กก.' : unit)
}));

const { default: Panel } = await import('./donation-overview-panel.svelte');

const slip = (id: string, over: Partial<OverviewSlip> = {}): OverviewSlip => ({
	id,
	ref: `DN-${id}`,
	donorName: `ผู้บริจาค ${id}`,
	donorPhone: '0812344021',
	vehiclePlate: 'บต 4021 กรุงเทพฯ',
	channel: 'public',
	appointment: { day: '2026-12-11', from: '16:00', to: '17:00' },
	points: ['จุดรับ A · ประตูหน้า'],
	declaredAt: '2026-12-09T07:20:00.000Z',
	note: null,
	items: [
		{ itemId: 'item:rice', qty: '80', unit: 'kg' },
		{ name: 'น้ำดื่ม', qty: '200', unit: 'ขวด' }
	],
	...over
});

const overview = (over: Partial<DonationOverview> = {}): DonationOverview => ({
	shelterCode: 'SH001',
	range: { from: '2026-12-05', to: '2026-12-11' },
	generatedAt: '2026-12-11T08:00:00.000Z',
	pendingReview: { count: 12, oldestDeclaredAt: '2026-12-11T04:40:00.000Z' },
	receivedToday: { slips: 28, lines: 41, donors: 19 },
	openNeeds: { count: 9, critical: 3 },
	upcoming: ['1', '2', '3', '4', '5', '6'].map((id) => slip(id)),
	overdue: [
		slip('O1', { appointment: { day: '2026-12-10', from: '13:00', to: '15:00' } }),
		slip('O2', { appointment: { day: '2026-12-10', from: '09:00', to: '11:00' } })
	],
	attendance: { came: 76, noShow: 14, cancelled: 10 },
	statuses: {
		pendingReview: 7,
		awaiting: 5,
		received: 168,
		rejected: 6,
		redirected: 3,
		missedOrCancelled: 12
	},
	daily: [
		{ day: '2026-12-09', public: 20, m6: 5, walkIn: 3 },
		{ day: '2026-12-10', public: 17, m6: 4, walkIn: 3 },
		{ day: '2026-12-11', public: 19, m6: 5, walkIn: 4 }
	],
	exportRows: [
		{
			ref: 'DN-1',
			declaredAt: '2026-12-09T07:20:00.000Z',
			channel: 'public',
			status: 'awaiting',
			appointment: null,
			points: [],
			receivedAt: null,
			items: [{ itemId: 'item:rice', qty: '80', unit: 'kg' }]
		}
	],
	...over
});

const EMPTY = overview({
	pendingReview: { count: 0, oldestDeclaredAt: null },
	receivedToday: { slips: 0, lines: 0, donors: 0 },
	openNeeds: { count: 0, critical: 0 },
	upcoming: [],
	overdue: [],
	attendance: { came: 0, noShow: 0, cancelled: 0 },
	statuses: {
		pendingReview: 0,
		awaiting: 0,
		received: 0,
		rejected: 0,
		redirected: 0,
		missedOrCancelled: 0
	},
	daily: [{ day: '2026-12-11', public: 0, m6: 0, walkIn: 0 }],
	exportRows: []
});

let instance: ReturnType<typeof mount> | null = null;
const fetchMock = vi.fn();
/** Runs the panel's own minute tick without waiting a minute. */
let tickToday = () => {};

function render() {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	instance = mount(QueryClientProvider, {
		target: document.body,
		props: {
			client,
			children: ((anchor: Comment) =>
				Panel(anchor as never, { shelterCode: 'SH001' })) as unknown as Snippet
		}
	});
	flushSync();
}
async function show(data: DonationOverview = overview()) {
	fetchMock.mockImplementation(async () => Response.json(data));
	render();
	await vi.waitFor(() => {
		flushSync();
		expect(document.querySelector('[data-kpi]')).not.toBeNull();
	});
}
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const section = (title: string) =>
	[...document.querySelectorAll('section')].find((s) => text(s.querySelector('h3')) === title);
const button = (label: string, root: ParentNode = document) =>
	[...root.querySelectorAll('button')].find((b) => text(b).includes(label));
const kpi = (id: string) => text(document.querySelector(`[data-kpi="${id}"]`));

beforeEach(() => {
	stock.isLoading = false;
	const realSetInterval = globalThis.setInterval;
	vi.spyOn(globalThis, 'setInterval').mockImplementation(((run: () => void, ms?: number) => {
		if (ms === 60_000) tickToday = run;
		return realSetInterval(run, ms);
	}) as typeof setInterval);
	vi.useFakeTimers({ now: new Date('2026-12-11T08:00:00.000Z'), toFake: ['Date'] });
	vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
	fetchMock.mockReset();
	downloadCsv.mockReset();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	vi.useRealTimers();
});

describe('donation overview tab', () => {
	it('opens on the last 7 days of this shelter and shows the five numbers', async () => {
		await show();
		expect(String(fetchMock.mock.calls[0][0])).toBe(
			'/api/back-office/shelter/SH001/dashboard/donations?from=2026-12-05&to=2026-12-11'
		);
		expect(kpi('pending')).toBe('รอประเมิน 12ใบ ต้องดู · รอนานสุด 3 ชม. 20 น.');
		expect(kpi('received')).toBe('รับจริงวันนี้ 28ใบ 41 รายการ จาก 19 ผู้บริจาค');
		expect(kpi('attendance')).toBe('นัดแล้วมาจริง 76% ไม่มาตามนัด 14% · ยกเลิก 10%');
		expect(kpi('needs')).toBe('ความต้องการที่ยังขาด 9รายการ ต้องดู · เร่งด่วน 3 รายการ');
		expect(kpi('refused')).toBe('ปฏิเสธ / ส่งต่อ 9ใบ ปฏิเสธ 6 · ส่งต่อศูนย์อื่น 3');
	});

	const dialog = (title: string) =>
		[...document.querySelectorAll('[role=dialog]')].find((d) => text(d).includes(title));
	const rows = (root: ParentNode | undefined) => root?.querySelectorAll('[data-slip]').length;
	const openDialog = async (title: string) => {
		await vi.waitFor(() => {
			flushSync();
			expect(dialog(title)).toBeDefined();
		});
		return dialog(title)!;
	};
	const UPCOMING = 'ช่วงเวลานัดส่งที่จะถึง';

	it('gives each window one block, however many deliveries it has', async () => {
		await show();
		const upcoming = section(UPCOMING)!;
		expect(rows(upcoming)).toBe(1);
		for (const part of [
			'วันนี้ 16:00–17:00 · 6 ใบ',
			'จุดรับ A · ประตูหน้า',
			'ผู้บริจาค 1',
			'โทร 081-234-4021',
			'ทะเบียน บต 4021 กรุงเทพฯ',
			'ข้าวสาร 80 กก. · น้ำดื่ม 200 ขวด',
			'และอีก 5 ใบในช่วงนี้',
			'ดูทั้ง 6 ใบ'
		]) {
			expect(text(upcoming)).toContain(part);
		}
	});

	it('shows three windows and offers the whole list', async () => {
		const at = (n: number) =>
			slip(`W${n}`, { appointment: { day: `2026-12-${12 + n}`, from: '09:00', to: '11:00' } });
		await show(overview({ upcoming: [1, 2, 3, 4, 5].map(at) }));
		const upcoming = section(UPCOMING)!;
		expect(rows(upcoming)).toBe(3);
		button('ดูทั้งหมด 5 ใบ · 5 วัน', upcoming)!.click();
		expect(rows(await openDialog(`${UPCOMING} · 5 ใบ`))).toBe(5);
	});

	it('offers no list when the card already shows everything', async () => {
		await show(overview({ upcoming: [slip('1')] }));
		expect(button('ดูทั้งหมด', section(UPCOMING)!)).toBeUndefined();
		expect(button('ดูทั้งหมด', section('อัตราส่วนการมาส่งของบริจาค')!)).toBeUndefined();
	});

	it('narrows the list by day and by search, and opens a slip on top of it', async () => {
		const tomorrow = { day: '2026-12-12', from: '09:00', to: '11:00' };
		await show(
			overview({
				upcoming: [
					...['1', '2', '3'].map((id) => slip(id)),
					slip('T1', { appointment: tomorrow }),
					slip('T2', { appointment: tomorrow, donorPhone: '0899999999' })
				]
			})
		);
		button('ดูทั้ง 3 ใบ', section(UPCOMING)!)!.click();
		const list = await openDialog(`${UPCOMING} · 5 ใบ`);
		button('พรุ่งนี้ · 2 ใบ', list)!.click();
		flushSync();
		expect(rows(list)).toBe(2);

		const search = list.querySelector('input')!;
		const type = (value: string) => {
			search.value = value;
			search.dispatchEvent(new Event('input', { bubbles: true }));
			flushSync();
		};
		type('089-999');
		expect(rows(list)).toBe(1);
		expect(text(list)).toContain('ผู้บริจาค T2');
		button('ดูใบบริจาค', list)!.click();
		expect(text(await openDialog('รายละเอียดรายการบริจาค'))).toContain('ใบบริจาคของ ผู้บริจาค T2');
		expect(document.contains(list)).toBe(true);

		type('ไม่มีคนนี้');
		expect(rows(list)).toBe(0);
		expect(text(list)).toContain('ไม่พบใบที่ตรงกับที่ค้นหา');
	});

	it('puts a slip opened from the list in front of the list', async () => {
		await show();
		button('ดูทั้ง 6 ใบ')!.click();
		button('ดูใบบริจาค', await openDialog(UPCOMING))!.click();
		await openDialog('ใบบริจาคของ');
		// Both layers share one z-index, so the later one in the page is the one on top.
		const layers = [...document.querySelectorAll('[role=dialog]')].map(text);
		expect(layers).toHaveLength(2);
		expect(layers[1]).toContain('ใบบริจาคของ');
	});

	it('keeps the day buttons to one row when bookings span many days', async () => {
		const at = (n: number) =>
			slip(`D${n}`, { appointment: { day: `2026-12-${10 + n}`, from: '09:00', to: '17:00' } });
		await show(overview({ upcoming: Array.from({ length: 20 }, (_, n) => at(n + 1)) }));
		button('ดูทั้งหมด 20 ใบ', section(UPCOMING)!)!.click();
		const days = (await openDialog(`${UPCOMING} · 20 ใบ`)).querySelector('[role=group]')!;
		expect([...days.querySelectorAll('button')].map(text)).toEqual([
			'ทุกวัน · 20 ใบ',
			'วันนี้ · 1 ใบ',
			'พรุ่งนี้ · 1 ใบ',
			'วันอื่น · อีก 18 วัน'
		]);
	});

	it('opens the list of a window on its own day', async () => {
		await show();
		button('ดูทั้ง 6 ใบ', section(UPCOMING)!)!.click();
		const list = await openDialog(`${UPCOMING} · 6 ใบ`);
		expect(rows(list)).toBe(6);
		expect(button('วันนี้ · 6 ใบ', list)!.getAttribute('aria-pressed')).toBe('true');
	});

	it('lists every missed booking on request', async () => {
		const at = (n: number) =>
			slip(`O${n}`, { appointment: { day: `2026-12-0${n}`, from: '09:00', to: '11:00' } });
		await show(overview({ overdue: [8, 7, 6, 5, 4, 3, 2].map(at) }));
		const missed = section('อัตราส่วนการมาส่งของบริจาค')!;
		expect(rows(missed)).toBe(6);
		button('ดูทั้งหมด 7 ใบ', missed)!.click();
		expect(rows(await openDialog('เลยกำหนดส่งแต่ยังไม่มา · 7 ใบ'))).toBe(7);
	});

	it('opens the slip of a missed booking', async () => {
		await show();
		const missed = section('อัตราส่วนการมาส่งของบริจาค')!;
		expect(text(missed)).toContain('ข้าวสาร 80 กก. และอีก 1 รายการ');
		expect(text(missed)).toContain('นัดเมื่อวาน 13:00');
		button('ดูใบบริจาค', missed)!.click();
		await vi.waitFor(() => {
			flushSync();
			expect(document.querySelector('[role=dialog]')).not.toBeNull();
		});
		const dialog = text(document.querySelector('[role=dialog]'));
		for (const part of [
			'รายละเอียดรายการบริจาค · DN-O1',
			'ใบบริจาคของ ผู้บริจาค O1',
			'ช่องทาง ผู้บริจาคจองผ่านเว็บ',
			'นัดส่ง เมื่อวาน 13:00–15:00',
			'แจ้งเมื่อ 9 ธ.ค. 2569 14:20',
			'หมายเหตุ —',
			'น้ำดื่ม 200 ขวด'
		]) {
			expect(dialog).toContain(part);
		}
	});

	it('reads out the pointed or focused day, and the last day otherwise', async () => {
		await show();
		const chart = section('รับจริงรายวัน แยกตามช่องทาง')!;
		const readout = () => text(chart.querySelector('[aria-live]'));
		expect(readout()).toBe('วันนี้ · 28 ใบ (เว็บ 19 · M6 5 · หน้างาน 4)');
		const bar = chart.querySelector('[data-day="2026-12-09"]')!;
		bar.dispatchEvent(new Event('focus'));
		flushSync();
		expect(readout()).toBe('วันพ. · 28 ใบ (เว็บ 20 · M6 5 · หน้างาน 3)');
		bar.dispatchEvent(new Event('blur'));
		flushSync();
		expect(readout()).toContain('วันนี้');
		expect(chart.querySelectorAll('table tbody tr')).toHaveLength(3);
	});

	it('shows every status with its count', async () => {
		await show();
		const statuses = section('ใบบริจาคตามสถานะ')!;
		expect(text(statuses)).toContain('7 วันที่ผ่านมา · ทั้งหมด 201 ใบ');
		expect([...statuses.querySelectorAll('li')].map(text)).toEqual([
			'รอประเมิน 7',
			'รอมาส่ง 5',
			'รับแล้ว 168',
			'ปฏิเสธ 6',
			'ส่งต่อ 3',
			'ไม่มาตามนัด / ยกเลิก 12'
		]);
	});

	it('exports the slips of the range', async () => {
		await show();
		button('ส่งออก CSV')!.click();
		expect(downloadCsv).toHaveBeenCalledTimes(1);
		const [name, csv] = downloadCsv.mock.calls[0];
		expect(name).toBe('donations-SH001-2026-12-05_2026-12-11.csv');
		expect(csv).toContain('ข้าวสาร 80 กก.');
	});

	it('holds the export back until the item names are in', async () => {
		stock.isLoading = true;
		await show();
		expect(button('ส่งออก CSV')!.disabled).toBe(true);
	});

	it('reads again by itself once the next window ends', async () => {
		await show(
			overview({
				generatedAt: '2026-12-11T09:59:59.900Z',
				upcoming: [slip('1', { appointment: { day: '2026-12-11', from: '16:00', to: '17:00' } })]
			})
		);
		expect(fetchMock).toHaveBeenCalledTimes(1);
		await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2), 5_000);
	});

	it('keeps the page and an open list while another range loads, under its own label', async () => {
		await show();
		button('ดูทั้ง 6 ใบ')!.click();
		await openDialog(UPCOMING);
		fetchMock.mockImplementation(() => new Promise(() => {}));
		// Midnight passes: the last 7 days are now another range.
		vi.setSystemTime(new Date('2026-12-11T17:00:30.000Z'));
		tickToday();
		await vi.waitFor(() => {
			flushSync();
			expect(String(fetchMock.mock.lastCall?.[0])).toContain('from=2026-12-06&to=2026-12-12');
		});
		expect(dialog(UPCOMING)).toBeDefined();
		expect(document.querySelector('[data-kpi]')).not.toBeNull();
		expect(document.querySelector('[aria-busy=true]')).not.toBeNull();
		// The old numbers must not stand under the new range's name.
		expect(text(document.querySelector('[aria-busy=true]'))).not.toContain('7 วันที่ผ่านมา');
		expect(button('ส่งออก CSV')!.disabled).toBe(true);
	});

	it('offers a retry when a later read fails, and keeps the last numbers', async () => {
		await show(
			overview({
				generatedAt: '2026-12-11T09:59:59.900Z',
				upcoming: [slip('1', { appointment: { day: '2026-12-11', from: '16:00', to: '17:00' } })]
			})
		);
		fetchMock.mockImplementation(async () => Response.json({}, { status: 500 }));
		await vi.waitFor(() => {
			flushSync();
			expect(text(document.body)).toContain('อัปเดตข้อมูลไม่สำเร็จ');
		}, 5_000);
		expect(document.querySelector('[data-kpi]')).not.toBeNull();
		fetchMock.mockImplementation(async () => Response.json(overview()));
		button('ลองอีกครั้ง')!.click();
		await vi.waitFor(() => {
			flushSync();
			expect(text(document.body)).not.toContain('อัปเดตข้อมูลไม่สำเร็จ');
		});
	});

	it('says so in every part that has nothing to show', async () => {
		await show(EMPTY);
		expect(kpi('pending')).toBe('รอประเมิน 0ใบ ไม่มีใบที่รอ');
		expect(kpi('attendance')).toBe('นัดแล้วมาจริง — ยังไม่มีใบที่ถึงกำหนด');
		for (const message of [
			'ยังไม่มีนัดส่งที่จะถึง',
			'ยังไม่มีใบที่ถึงกำหนดในช่วงนี้',
			'ไม่มีใบที่เลยกำหนด',
			'ไม่มีการรับของในช่วงนี้',
			'ไม่มีใบบริจาคในช่วงนี้'
		]) {
			expect(text(document.body)).toContain(message);
		}
		expect(button('ส่งออก CSV')!.disabled).toBe(true);
	});

	it('shows an error and no number when the read fails, then recovers on retry', async () => {
		fetchMock.mockImplementation(async () =>
			Response.json({ error: { code: 'INTERNAL', message: 'x' } }, { status: 500 })
		);
		render();
		expect(document.querySelector('[role=status][aria-label="กำลังโหลด"]')).not.toBeNull();
		await vi.waitFor(() => {
			flushSync();
			expect(text(document.body)).toContain('โหลดข้อมูลของบริจาคไม่สำเร็จ');
		});
		expect(document.querySelector('[data-kpi]')).toBeNull();
		fetchMock.mockImplementation(async () => Response.json(overview()));
		button('ลองอีกครั้ง')!.click();
		await vi.waitFor(() => {
			flushSync();
			expect(document.querySelector('[data-kpi]')).not.toBeNull();
		});
	});
});
