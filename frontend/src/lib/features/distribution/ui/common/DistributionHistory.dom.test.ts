// @vitest-environment happy-dom
// CR-281 part A: the history panel reads one page at a time and its numbers from a view.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { QueryClient, QueryClientProvider } from '@tanstack/svelte-query';
import type { RequisitionTicket, TicketHistoryQuery } from '../../domain/food-supplies';

const repo = vi.hoisted(() => ({
	findTicketHistoryPage: vi.fn(),
	countTicketHistory: vi.fn(),
	countTicketRecipients: vi.fn(),
	list: vi.fn(),
	listWithSkipped: vi.fn()
}));
const people = vi.hoisted(() => ({ searchEvacueesPage: vi.fn(), names: vi.fn() }));
const searchVolunteerIdsByName = vi.hoisted(() => vi.fn());
const listStaff = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

vi.mock('svelte-sonner', () => ({ toast }));
vi.mock('$lib/features/people', () => ({
	peopleRepository: () => people,
	useEvacueeNames: (ids: () => string[]) => ({
		get data() {
			people.names(ids());
			return ids().map((id) => ({ _id: id, first_name: `ชื่อ${id}`, last_name: '' }));
		}
	}),
	peopleKeys: {}
}));
vi.mock('$lib/features/volunteers', () => ({
	searchVolunteerIdsByName,
	useVolunteerNames: () => ({ data: [] })
}));
vi.mock('$lib/features/users', async () => {
	const { createQuery } = await import('@tanstack/svelte-query');
	return {
		staffRecipientId: (name: string) => `user:${name}`,
		userNameFromStaffRecipientId: (id: string) => id.slice('user:'.length),
		useShelterStaffDirectory: (code: () => string | null) =>
			createQuery(() => ({
				queryKey: ['staff', code()],
				queryFn: listStaff,
				enabled: Boolean(code())
			}))
	};
});
vi.mock('../../application/queries', async () => ({
	...(await import('../../application/query/ticket-log-queries')),
	resolveShelterCode: (code?: string) => code ?? 'SH001'
}));
vi.mock('../../application/query/shared', () => ({
	resolveShelterCode: (code?: string) => code ?? 'SH001'
}));
vi.mock('../../application/query/repositories', () => ({
	distributionLogRepository: () => repo
}));

import { distributionKeys } from '../../application/query/keys';
import DistributionHistory from './DistributionHistory.svelte';

const ticket = {
	_id: 'requisition_ticket:01J00000000000000000000000',
	items: [{ item_id: 'item:rice', item_name: 'ข้าวกล่อง' }]
} as unknown as RequisitionTicket;

const row = (n: number, extra: object = {}) => ({
	_id: `distribution_log:${String(n).padStart(26, '0')}`,
	item_id: 'item:rice',
	qty: '1',
	recipient_type: 'evacuee',
	recipient_id: `evacuee:${n}`,
	status: 'fulfilled',
	is_returnable: false,
	is_override: false,
	distributed_at: '2026-12-25T05:00:00.000Z',
	...extra
});

/** A ticket with `size` logs behind every filter, answered 20 at a time like CouchDB. */
function historyOf(size: number) {
	repo.findTicketHistoryPage.mockImplementation(
		async (_: TicketHistoryQuery, bookmark: string | null) => {
			const start = Number(bookmark ?? 0);
			const rowCount = Math.max(0, Math.min(20, size - start));
			return {
				rows: Array.from({ length: rowCount }, (_v, i) => row(start + i + 1)),
				rowCount,
				bookmark: rowCount === 20 ? String(start + 20) : null
			};
		}
	);
	repo.countTicketHistory.mockResolvedValue({
		chips: { all: size, override: Math.min(size, 25), expired: 0, voided: 0 },
		handouts: size
	});
}

let app: ReturnType<typeof mount> | undefined;
let client: QueryClient;
const text = () => (document.body.textContent ?? '').replace(/\s+/g, ' ');
const rowsShown = () => document.querySelectorAll('li').length;
const button = (pattern: RegExp) =>
	[...document.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
		pattern.test((b.textContent ?? '').trim())
	);
const until = (check: () => void) =>
	vi.waitFor(
		() => {
			flushSync();
			check();
		},
		{ timeout: 3000 }
	);
const lastQuery = () => repo.findTicketHistoryPage.mock.lastCall![0] as TicketHistoryQuery;

function mountPanel() {
	client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
	const render = DistributionHistory as unknown as (anchor: never, props: object) => void;
	app = mount(QueryClientProvider, {
		target: document.body,
		props: {
			client,
			children: ((anchor: never) => render(anchor, { ticket, shelterCode: 'SH001' })) as never
		}
	});
	flushSync();
}
const toggle = () => {
	button(/ประวัติการแจกของตั๋วนี้/)!.click();
	flushSync();
};
function type(value: string) {
	const input = document.querySelector<HTMLInputElement>('input[type="search"]')!;
	input.value = value;
	input.dispatchEvent(new Event('input', { bubbles: true }));
	flushSync();
}
async function openWith(size: number) {
	historyOf(size);
	mountPanel();
	toggle();
	await until(() => expect(rowsShown()).toBe(Math.min(size, 20)));
}

beforeEach(() => {
	for (const fn of [
		...Object.values(repo),
		...Object.values(people),
		searchVolunteerIdsByName,
		listStaff,
		toast.error
	]) {
		fn.mockReset();
	}
	repo.countTicketRecipients.mockResolvedValue(41);
	people.searchEvacueesPage.mockResolvedValue({ items: [], nextCursor: null });
	searchVolunteerIdsByName.mockResolvedValue([]);
	listStaff.mockResolvedValue([{ name: 'desk01', display_name: 'มาลี ประจำจุดแจก' }]);
	Element.prototype.scrollIntoView = vi.fn();
});
afterEach(async () => {
	if (app) await unmount(app);
	app = undefined;
	client.clear();
	document.body.innerHTML = '';
});

describe('closed panel', () => {
	it('reads only the counts', async () => {
		historyOf(45);
		mountPanel();
		await until(() => expect(text()).toContain('ประวัติการแจกของตั๋วนี้ 45'));
		expect(repo.countTicketHistory).toHaveBeenCalledExactlyOnceWith(ticket._id);
		expect(repo.findTicketHistoryPage).not.toHaveBeenCalled();
		expect(repo.countTicketRecipients).not.toHaveBeenCalled();
		expect(listStaff).not.toHaveBeenCalled();
	});

	it('says the counts failed instead of showing a number', async () => {
		repo.countTicketHistory.mockRejectedValue(new Error('missing_named_view'));
		mountPanel();
		expect(text()).not.toMatch(/\d/);
		await until(() => expect(text()).toContain('โหลดไม่สำเร็จ'));
		expect(text()).not.toMatch(/\d/);
		expect(toast.error).toHaveBeenCalled();
	});
});

describe('pages', () => {
	it('shows 20 rows at a time and never reads the logs of the whole shelter', async () => {
		await openWith(45);
		await until(() => expect(text()).toContain('แจกแล้ว 45 ครั้ง · 41 คน'));
		expect(repo.findTicketHistoryPage).toHaveBeenCalledTimes(1);
		// Names are asked for the rows of the loaded page only.
		expect(people.names.mock.lastCall![0]).toHaveLength(20);

		button(/^แสดงเพิ่มอีก 20 รายการ \(เหลือ 25\)$/)!.click();
		await until(() => expect(rowsShown()).toBe(40));
		expect(repo.findTicketHistoryPage).toHaveBeenLastCalledWith(expect.anything(), '20');
		button(/^แสดงเพิ่มอีก 5 รายการ \(เหลือ 5\)$/)!.click();
		await until(() => expect(rowsShown()).toBe(45));
		expect(button(/^แสดงเพิ่ม/)).toBeUndefined();
		expect(repo.findTicketHistoryPage).toHaveBeenCalledTimes(3);
		expect(repo.list).not.toHaveBeenCalled();
		expect(repo.listWithSkipped).not.toHaveBeenCalled();
	});

	it('goes back to the first page without reading again', async () => {
		await openWith(45);
		button(/^แสดงเพิ่ม/)!.click();
		await until(() => expect(rowsShown()).toBe(40));
		button(/^แสดงน้อยลง$/)!.click();
		await until(() => expect(rowsShown()).toBe(20));
		await until(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalled());
		expect(repo.findTicketHistoryPage).toHaveBeenCalledTimes(2);
		expect(button(/^แสดงน้อยลง$/)).toBeUndefined();
		button(/เหลือ 25/)!.click();
		await until(() => expect(rowsShown()).toBe(40));
	});

	it('has no button left when the last page was exactly full', async () => {
		await openWith(20);
		expect(button(/^แสดงเพิ่ม/)).toBeUndefined();
	});

	it('counts a row it could not read as loaded, and still offers the next page', async () => {
		historyOf(40);
		const read = repo.findTicketHistoryPage.getMockImplementation()!;
		repo.findTicketHistoryPage.mockImplementationOnce(async (...args) => {
			const page = await read(...args);
			return { ...page, rows: page.rows.slice(1) };
		});
		mountPanel();
		toggle();
		await until(() => expect(rowsShown()).toBe(19));
		button(/^แสดงเพิ่มอีก 20 รายการ \(เหลือ 20\)$/)!.click();
		await until(() => expect(rowsShown()).toBe(39));
		expect(button(/^แสดงเพิ่ม/)).toBeUndefined();
	});

	it('starts another chip, and the first one again, from page one', async () => {
		await openWith(45);
		button(/^แสดงเพิ่ม/)!.click();
		await until(() => expect(rowsShown()).toBe(40));
		button(/^กรณีพิเศษ 25$/)!.click();
		await until(() => expect(button(/^แสดงเพิ่มอีก 5 รายการ \(เหลือ 5\)$/)).toBeDefined());
		expect(lastQuery().filter).toBe('override');
		expect(rowsShown()).toBe(20);
		button(/^ทั้งหมด 45$/)!.click();
		await until(() => expect(button(/เหลือ 25/)).toBeDefined());
		expect(rowsShown()).toBe(20);
	});

	it('reads the numbers and the loaded pages again after a handout', async () => {
		await openWith(25);
		historyOf(26);
		await client.invalidateQueries({
			queryKey: [...distributionKeys.shelter('SH001'), 'logs']
		});
		await until(() => expect(text()).toContain('แจกแล้ว 26 ครั้ง'));
		await until(() => expect(button(/เหลือ 6/)).toBeDefined());
	});
});

describe('search', () => {
	it('waits for the names, then asks for the reason and the ids of the people named', async () => {
		await openWith(45);
		let found: (page: object) => void = () => {};
		people.searchEvacueesPage.mockReturnValue(new Promise((resolve) => (found = resolve)));
		searchVolunteerIdsByName.mockResolvedValue(['volunteer:v']);
		type(' มาลี ');
		expect(text()).toContain('กำลังโหลดประวัติ');
		await until(() =>
			expect(people.searchEvacueesPage).toHaveBeenCalledExactlyOnceWith('มาลี', { pageSize: 50 })
		);
		expect(searchVolunteerIdsByName).toHaveBeenCalledExactlyOnceWith('มาลี', 'SH001');
		expect(text()).not.toContain('ไม่พบรายการ');
		expect(repo.findTicketHistoryPage).toHaveBeenCalledTimes(1);

		found({
			items: Array.from({ length: 60 }, (_, i) => ({ _id: `evacuee:${100 + i}` })),
			nextCursor: null
		});
		await until(() => expect(repo.findTicketHistoryPage).toHaveBeenCalledTimes(2));
		const { search } = lastQuery();
		expect(search?.text).toBe('มาลี');
		expect(search?.recipientIds.filter((id) => id.startsWith('evacuee:'))).toHaveLength(50);
		expect(search?.recipientIds).toEqual(expect.arrayContaining(['volunteer:v', 'user:desk01']));
	});

	it('offers more without a number, until a page comes back short', async () => {
		await openWith(45);
		type('มาลี');
		await until(() => expect(button(/^แสดงเพิ่ม$/)).toBeDefined());
		button(/^แสดงเพิ่ม$/)!.click();
		await until(() => expect(rowsShown()).toBe(40));
		button(/^แสดงเพิ่ม$/)!.click();
		await until(() => expect(rowsShown()).toBe(45));
		expect(button(/^แสดงเพิ่ม/)).toBeUndefined();
	});

	it('says nothing was found only after the answer', async () => {
		await openWith(45);
		repo.findTicketHistoryPage.mockResolvedValue({ rows: [], rowCount: 0, bookmark: null });
		type('zzz');
		expect(text()).not.toContain('ไม่พบรายการ');
		await until(() => expect(text()).toContain('ไม่พบรายการที่ตรงกับการค้นหา'));
	});

	it.each([
		['evacuee names', () => people.searchEvacueesPage.mockRejectedValue(new Error('down'))],
		['volunteer names', () => searchVolunteerIdsByName.mockRejectedValue(new Error('down'))],
		['staff names', () => listStaff.mockRejectedValue(new Error('down'))]
	])('is an error, not part of the answer, when the %s cannot be read', async (_name, fail) => {
		await openWith(45);
		fail();
		type('มาลี');
		await until(() => expect(text()).toContain('ค้นชื่อผู้รับไม่สำเร็จ'));
		expect(text()).not.toContain('ไม่พบรายการ');
		expect(rowsShown()).toBe(0);
		expect(repo.findTicketHistoryPage).toHaveBeenCalledTimes(1);
		expect(toast.error).toHaveBeenCalled();
	});
});

describe('failures', () => {
	it('is an error, not an empty list, when the page cannot be read; a retry brings it back', async () => {
		historyOf(5);
		repo.findTicketHistoryPage.mockRejectedValueOnce(new Error('no_usable_index'));
		mountPanel();
		toggle();
		await until(() => expect(text()).toContain('โหลดประวัติการแจกไม่สำเร็จ'));
		expect(text()).not.toMatch(/ไม่พบรายการ|ยังไม่มีการแจก/);
		button(/^ลองใหม่$/)!.click();
		await until(() => expect(rowsShown()).toBe(5));
		expect(text()).not.toContain('โหลดประวัติการแจกไม่สำเร็จ');
	});

	it('does not count people as 0 while counting or when it failed', async () => {
		let answer: (n: number) => void = () => {};
		repo.countTicketRecipients.mockReturnValue(new Promise((resolve) => (answer = resolve)));
		await openWith(5);
		expect(text()).toContain('กำลังนับจำนวนคน');
		answer(3);
		await until(() => expect(text()).toContain('5 ครั้ง · 3 คน'));
		repo.countTicketRecipients.mockRejectedValue(new Error('down'));
		void client.invalidateQueries({ queryKey: distributionKeys.shelter('SH001') });
		await until(() => expect(text()).toContain('นับจำนวนคนไม่สำเร็จ'));
	});

	it('keeps the rows and lets staff try again when the next page fails', async () => {
		await openWith(45);
		repo.findTicketHistoryPage.mockRejectedValueOnce(new Error('down'));
		button(/^แสดงเพิ่ม/)!.click();
		await until(() => expect(text()).toContain('โหลดรายการเพิ่มไม่สำเร็จ'));
		expect(rowsShown()).toBe(20);
		button(/^แสดงเพิ่ม/)!.click();
		await until(() => expect(rowsShown()).toBe(40));
		expect(text()).not.toContain('ไม่สำเร็จ');
	});

	it('says there is no handout yet only when the count is 0', async () => {
		historyOf(0);
		mountPanel();
		toggle();
		expect(text()).not.toContain('ยังไม่มีการแจก');
		await until(() => expect(text()).toContain('ยังไม่มีการแจกจากตั๋วนี้'));
	});
});
