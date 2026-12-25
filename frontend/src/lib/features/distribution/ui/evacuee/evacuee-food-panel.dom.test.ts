// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import EvacueeFoodPanel from './evacuee-food-panel.svelte';

const env = vi.hoisted(() => ({
	logs: {
		data: { items: [] as unknown[], skipped: [] as unknown[] } as unknown,
		isLoading: false,
		isError: false
	},
	tickets: { data: [] as unknown[], isLoading: false, isError: false },
	services: { data: [] as unknown[], isLoading: false, isError: false },
	receipts: { data: [] as unknown[], isLoading: false, isError: false },
	names: { data: [] as unknown[] },
	roles: ['shelter_manager', 'shelter:SH001'] as string[],
	goto: vi.fn(),
	groups: [{ _id: 'kiosk_banner_group:aaa', name: 'โถงทางเข้า', device_ids: [] as string[] }],
	nameIds: undefined as (() => string[]) | undefined
}));

vi.mock('$app/navigation', () => ({ goto: env.goto }));
vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: {
		get user() {
			return { name: 'staff', roles: env.roles };
		}
	}
}));
vi.mock('$lib/stores/shelter.svelte', () => ({
	shelterStore: { selectedShelterCode: 'SH001', listDefaultCode: undefined }
}));
vi.mock('../../application/queries', () => ({
	useDistributionLogsByRecipient: () => env.logs,
	useRequisitionTickets: () => env.tickets
}));
vi.mock('$lib/features/kitchen', async (orig) => ({
	...(await orig<typeof import('$lib/features/kitchen')>()),
	useMealServices: () => env.services,
	useMealServiceReceipts: () => env.receipts
}));
vi.mock('$lib/features/people', () => ({
	useEvacueeNames: (ids: () => string[]) => {
		env.nameIds = ids;
		return env.names;
	}
}));
vi.mock('$lib/features/kiosk-banners/application/kiosk-banner.queries', () => ({
	useKioskBannerGroups: () => ({
		get data() {
			return env.groups;
		},
		isPending: false
	})
}));
vi.mock('$lib/features/kiosk-devices', () => ({
	useScannerDevices: () => ({ data: [], isPending: false })
}));

// 2026-12-12 14:00 Asia/Bangkok
const NOW = new Date('2026-12-12T07:00:00.000Z');
const evacuee = {
	_id: 'evacuee:A',
	first_name: 'สมชาย',
	last_name: 'ใจดี',
	current_stay: { status: 'active' }
};
let current: typeof evacuee = evacuee;

function service(meal: string, id = `meal_service:${meal}`) {
	return { _id: id, date: '2026-12-12', meal, actual_yield: 100 };
}

function log(n: number, extra: Record<string, unknown> = {}) {
	return {
		_id: `distribution_log:${n}`,
		type: 'distribution_log',
		ticket_id: 'requisition_ticket:T1',
		item_id: 'item:rice',
		qty: '1',
		recipient_type: 'evacuee',
		recipient_id: 'evacuee:A',
		meal: 'lunch',
		is_returnable: false,
		status: 'fulfilled',
		distributed_at: '2026-12-12T05:00:00.000Z',
		distributed_by: 'user:counter',
		...extra
	};
}

let instance: ReturnType<typeof mount> | null = null;

function render(options: { dateFilter?: boolean } = {}) {
	instance = mount(EvacueeFoodPanel, {
		target: document.body,
		props: { evacuee: current, profileHref: (id: string) => `/people/${id}`, ...options }
	});
	flushSync();
}

const text = () => document.body.textContent ?? '';
const button = (label: string) =>
	[...document.body.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
		(b.textContent ?? '').includes(label)
	);
const rows = () => [...document.body.querySelectorAll('[role="table"] [role="row"]')].slice(1);

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(NOW);
	env.logs = { data: { items: [], skipped: [] }, isLoading: false, isError: false };
	env.tickets = {
		data: [
			{
				_id: 'requisition_ticket:T1',
				requisition_type: 'food',
				items: [{ item_id: 'item:rice', item_name: 'ข้าวกล่อง' }]
			}
		],
		isLoading: false,
		isError: false
	};
	env.services = {
		data: [service('breakfast'), service('lunch'), service('dinner')],
		isLoading: false,
		isError: false
	};
	env.receipts = { data: [], isLoading: false, isError: false };
	env.names = { data: [] };
	env.roles = ['shelter_manager', 'shelter:SH001'];
	env.goto.mockReset();
	current = evacuee;
});

afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
	vi.useRealTimers();
});

describe('EvacueeFoodPanel — missed meals banner', () => {
	it('warns with the served meals that have no record today and the last record', () => {
		env.logs.data = {
			items: [log(1, { meal: 'dinner', distributed_at: '2026-12-11T11:05:00.000Z' })],
			skipped: []
		};
		render();

		const alert = document.body.querySelector('[role="alert"]')!;
		expect(alert.textContent).toContain('ยังไม่ได้รับอาหารอย่างน้อย 2 มื้อในวันนี้');
		expect(alert.textContent).toContain(
			'12 ธ.ค. 69 ยังไม่มีบันทึกรับอาหาร 3 มื้อ — มื้อเช้า · มื้อกลางวัน · มื้อเย็น'
		);
		expect(alert.textContent).toContain('รับครั้งล่าสุด 11 ธ.ค. 69 · 18:05 (มื้อเย็น)');
		expect(text()).not.toContain('ไม่ได้กิน');
	});

	it('is not shown when only one served meal is missing', () => {
		env.logs.data = {
			items: [log(1, { meal: 'breakfast' }), log(2, { meal: 'lunch' })],
			skipped: []
		};
		render();

		expect(document.body.querySelector('[role="alert"]')).toBeNull();
	});

	it.each(['active', 'room_confirmed'])('is shown for somebody who is %s', (status) => {
		current = { ...evacuee, current_stay: { status } };
		render();

		expect(document.body.querySelector('[role="alert"]')).not.toBeNull();
	});

	it.each(['pre_registered', 'kiosk_registered', 'checked_out', 'transferred', 'cancelled'])(
		'is not shown for somebody who is %s, so nobody is called to the counter for it',
		(status) => {
			current = { ...evacuee, current_stay: { status } };
			render();

			expect(document.body.querySelector('[role="alert"]')).toBeNull();
			expect(button('สร้างประกาศ')).toBeUndefined();
			// The history of what they did receive is still there.
			expect(text()).toContain('ประวัติการรับอาหาร');
		}
	);

	it('is not shown while the kitchen data is still loading', () => {
		env.services = { data: [], isLoading: true, isError: false };
		render();

		expect(document.body.querySelector('[role="alert"]')).toBeNull();
	});

	it('says the missed-meal check could not run when kitchen data fails to load', () => {
		env.services = { data: [], isLoading: false, isError: true };
		render();

		expect(document.body.querySelector('[role="alert"]')).toBeNull();
		expect(document.body.textContent).toContain('ตรวจสอบมื้อที่ขาดของวันนี้ไม่ได้');
	});

	it('gives no credit for a meal this person only collected for somebody else', () => {
		env.logs.data = {
			items: [
				log(1, { meal: 'dinner' }),
				log(2, { meal: 'lunch', recipient_id: 'evacuee:B', collected_by_recipient_id: 'evacuee:A' })
			],
			skipped: []
		};
		render();

		expect(document.body.querySelector('[role="alert"]')!.textContent).toContain(
			'ยังไม่มีบันทึกรับอาหาร 2 มื้อ — มื้อเช้า · มื้อกลางวัน'
		);
		expect(rows()).toHaveLength(1);
	});
});

describe('EvacueeFoodPanel — create announcement', () => {
	beforeEach(() => {
		env.logs.data = { items: [], skipped: [] };
	});

	it('hides the button from someone who cannot manage banners', () => {
		env.roles = ['registration_staff', 'shelter:SH001'];
		render();

		expect(document.body.querySelector('[role="alert"]')).not.toBeNull();
		expect(button('สร้างประกาศ')).toBeUndefined();
	});

	it('opens the group step and goes to the banner form with this person prefilled', () => {
		render();
		button('สร้างประกาศ')!.click();
		flushSync();

		const group = [...document.body.querySelectorAll<HTMLElement>('[role="radio"]')].find((el) =>
			(el.closest('label')?.textContent ?? '').includes('โถงทางเข้า')
		)!;
		group.click();
		flushSync();
		button('ไปสร้างแบนเนอร์')!.click();
		flushSync();

		expect(env.goto).toHaveBeenCalledTimes(1);
		const [url, options] = env.goto.mock.calls[0];
		expect(String(url)).toContain('/back-office/kiosks/banners/new');
		expect(String(url)).toContain('group=kiosk_banner_group%3Aaaa');
		expect(options.state.bannerPrefill.template.body).toContain('สมชาย ใ****');
	});
});

describe('EvacueeFoodPanel — create announcement, reopening', () => {
	beforeEach(() => {
		env.logs.data = { items: [], skipped: [] };
	});

	function pickGroupAndGoBack() {
		button('สร้างประกาศ')!.click();
		flushSync();
		[...document.body.querySelectorAll<HTMLElement>('[role="radio"]')]
			.find((el) => (el.closest('label')?.textContent ?? '').includes('โถงทางเข้า'))!
			.click();
		flushSync();
		button('ยกเลิก')!.click();
		flushSync();
	}

	it('starts from a clean dialog when it is opened again', () => {
		render();
		pickGroupAndGoBack();
		button('สร้างประกาศ')!.click();
		flushSync();

		expect(button('ไปสร้างแบนเนอร์')!.disabled).toBe(true);
	});
});

describe('EvacueeFoodPanel — history', () => {
	it('shows a skeleton, not raw item ids, while the tickets load', () => {
		env.logs.data = { items: [log(1)], skipped: [] };
		env.tickets = { data: [], isLoading: true, isError: false };
		render();

		expect(text()).not.toContain('item:rice');
		expect(rows()).toHaveLength(0);
		expect(document.body.querySelector('[role="status"][aria-label]')).not.toBeNull();
	});

	it('says the item names could not be loaded and never shows the raw item id', () => {
		env.logs.data = { items: [log(1)], skipped: [] };
		env.tickets = { data: [], isLoading: false, isError: true };
		render();

		expect(text()).toContain('โหลดข้อมูลใบเบิกไม่สำเร็จ');
		expect(text()).not.toContain('item:rice');
		expect(rows()).toHaveLength(1);
	});

	it('lists every log newest first with item, qty and status, voided included', () => {
		env.logs.data = {
			items: [
				log(1, { qty: '2', distributed_at: '2026-12-11T11:05:00.000Z', meal: 'dinner' }),
				log(2, {
					status: 'voided',
					voided_at: '2026-12-12T06:00:00.000Z',
					voided_by: 'user:x',
					meal: 'lunch'
				})
			],
			skipped: []
		};
		render();

		expect(text()).toContain('ประวัติการรับอาหาร');
		expect(text()).toContain('ทั้งหมด 2 รายการ · ศูนย์ปัจจุบันเท่านั้น');
		const [first, second] = rows();
		expect(first.textContent).toContain('มื้อกลางวัน');
		expect(first.textContent).toContain('ข้าวกล่อง');
		expect(first.textContent).toContain('ยกเลิก');
		expect(second.textContent).toContain('11 ธ.ค. 69');
		expect(second.textContent).toContain('18:05');
		expect(second.textContent).toContain('รับแล้ว');
		expect(second.textContent).toContain('รับเอง');
	});

	it('names the person who collected for them, linked to their profile', () => {
		env.logs.data = { items: [log(1, { collected_by_recipient_id: 'evacuee:B' })], skipped: [] };
		env.names = { data: [{ _id: 'evacuee:B', first_name: 'สมหญิง', last_name: 'รักดี' }] };
		render();

		const row = rows()[0];
		expect(row.textContent).toContain('รับแทน');
		const link = row.querySelector<HTMLAnchorElement>('a')!;
		expect(link.textContent).toBe('สมหญิง รักดี');
		expect(link.getAttribute('href')).toBe('/people/evacuee:B');
		expect(env.nameIds?.()).toEqual(['evacuee:B']);
	});

	it('says nothing was recorded for a person with no logs', () => {
		render();

		expect(text()).toContain('ยังไม่มีบันทึกการรับอาหารในศูนย์นี้');
		expect(rows()).toHaveLength(0);
	});

	it('says the history could not be loaded and shows no banner', () => {
		env.logs = { data: undefined as never, isLoading: false, isError: true };
		render();

		expect(text()).toContain('โหลดประวัติการรับอาหารไม่สำเร็จ');
		expect(document.body.querySelector('[role="alert"]')).toBeNull();
	});

	it('warns that unreadable logs may make the counts too low', () => {
		env.logs.data = { items: [], skipped: [{ _id: 'distribution_log:bad' }] };
		render();

		expect(text()).toContain('มีบันทึก 1 รายการที่อ่านไม่ได้');
	});
});

describe('EvacueeFoodPanel with a date range', () => {
	const at = (day: number, extra: Record<string, unknown> = {}) =>
		log(day, {
			distributed_at: `2026-12-${String(day).padStart(2, '0')}T05:00:00.000Z`,
			...extra
		});

	it('starts at the last seven days, today included', () => {
		env.logs.data = {
			items: [at(12), at(6, { status: 'voided' }), at(5)],
			skipped: []
		};
		render({ dateFilter: true });
		expect(rows()).toHaveLength(2);
		expect(text()).toContain('รับแล้ว 1 รายการ · ยกเลิก 1 รายการ');
	});

	it('names the days shown and widens to the whole history from the phone buttons', () => {
		env.logs.data = { items: [at(12), at(1)], skipped: [] };
		render({ dateFilter: true });
		expect(rows()).toHaveLength(1);
		expect(text()).toContain('6 ธ.ค. 69 – 12 ธ.ค. 69 · รับแล้ว 1 รายการ');

		button('ทั้งหมด')!.click();
		flushSync();
		expect(rows()).toHaveLength(2);
		expect(button('ทั้งหมด')!.getAttribute('aria-pressed')).toBe('true');
	});

	it('says the range is empty, not that there is no history', () => {
		env.logs.data = { items: [at(1)], skipped: [] };
		render({ dateFilter: true });
		expect(text()).toContain('ไม่มีบันทึกการรับอาหารในช่วงวันที่เลือก');
		expect(text()).not.toContain('ยังไม่มีบันทึกการรับอาหารในศูนย์นี้');
	});

	it('pages ten at a time', () => {
		env.logs.data = {
			items: Array.from({ length: 12 }, (_, i) => log(i)),
			skipped: []
		};
		render({ dateFilter: true });
		expect(rows()).toHaveLength(10);
		expect(text()).toContain('แสดง 1–10 จาก 12 รายการ');
		expect(button('แสดงเพิ่ม')).toBeUndefined();
	});

	it('leaves the evacuee history as one list without a range', () => {
		env.logs.data = { items: [at(12), at(1)], skipped: [] };
		render();
		expect(rows()).toHaveLength(2);
		expect(text()).not.toContain('7 วันล่าสุด');
	});
});
