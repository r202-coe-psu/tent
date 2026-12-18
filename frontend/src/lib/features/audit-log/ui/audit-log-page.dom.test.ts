// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount, type Snippet } from 'svelte';
import { QueryClient, QueryClientProvider } from '@tanstack/svelte-query';
import type { AuditEventView, AuditLogPage } from '../domain/audit-query';

const fetchMock = vi.hoisted(() => vi.fn());
const actorsMock = vi.hoisted(() => vi.fn());
const gotoMock = vi.hoisted(() => vi.fn());
vi.mock('../data/audit-log.api', () => ({
	fetchAuditLog: fetchMock,
	fetchAuditActors: actorsMock
}));
vi.mock('$app/state', async () => {
	const { SvelteURL } = await import('svelte/reactivity');
	return { page: { url: new SvelteURL('http://localhost/system-management/audit-log') } };
});
vi.mock('$app/navigation', () => ({ goto: gotoMock }));
vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));

import { page } from '$app/state';
import AuditLogPageView from './audit-log-page.svelte';

type PageProps = Parameters<typeof AuditLogPageView>[1];
const ALL_SHELTERS: PageProps = {
	scope: 'all',
	shelters: [
		{ code: 'SH001', name: 'ศูนย์หนึ่ง' },
		{ code: 'SH002', name: 'ศูนย์สอง' }
	]
};

const event = (n: number, over: Partial<AuditEventView> = {}): AuditEventView => ({
	_id: `audit:${n}`,
	occurred_at: '2026-12-15T18:42:00.000Z',
	actor: { name: 'admin', kind: 'user', display_name: 'ผู้ดูแล' },
	action: 'update',
	event: 'shelter.updated',
	entity: { type: 'shelter', id: `SH00${n}`, label: `ศูนย์ ${n}` },
	shelter_code: `SH00${n}`,
	reason: null,
	source: 'bff',
	...over
});

/** 45 pages of 20; each page holds one event numbered after it. */
const pageOf = (n: number): AuditLogPage => ({
	items: [event(n, n === 1 ? { changes: [{ field: 'capacity', from: 1, to: 2 }] } : {})],
	total: 900,
	capped: false
});

let instance: ReturnType<typeof mount> | null = null;
let client: QueryClient;

const text = () => (document.body.textContent ?? '').replace(/\s+/g, ' ');
const button = (name: string) =>
	[...document.body.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
		b.textContent?.includes(name)
	)!;
const click = (name: string) => {
	button(name).click();
	flushSync();
};

function render(props: PageProps = ALL_SHELTERS) {
	instance = mount(QueryClientProvider, {
		target: document.body,
		props: {
			client,
			children: ((anchor: Comment) =>
				AuditLogPageView(anchor as never, props)) as unknown as Snippet
		}
	});
}

beforeEach(() => {
	client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	page.url.search = '';
	gotoMock.mockReset().mockImplementation(async (to: string) => {
		page.url.search = new URL(to, 'http://localhost').search;
	});
	actorsMock
		.mockReset()
		.mockImplementation(async (code?: string) =>
			code === 'SH002'
				? [{ name: 'two', display_name: 'สองใจ' }]
				: [{ name: 'one', display_name: 'หนึ่งใจ' }]
		);
	fetchMock.mockReset().mockImplementation(async ({ page = 1 }: { page?: number }) => pageOf(page));
});

afterEach(() => {
	if (instance) void unmount(instance);
	instance = null;
	client.clear();
	document.body.innerHTML = '';
});

describe('audit log page', () => {
	it('lists events in a table with the date and the time in their own columns', async () => {
		render();
		await vi.waitFor(() => expect(text()).toContain('ศูนย์ 1'));
		const heads = [...document.body.querySelectorAll('th')].map((th) => th.textContent?.trim());
		expect(heads).toEqual([
			'วันที่',
			'เวลา',
			'การดำเนินการ',
			'ฝ่าย',
			'ข้อมูลที่เกี่ยวข้อง',
			'ผู้ดำเนินการ',
			'ศูนย์',
			'รายละเอียด'
		]);
		const cells = [...document.body.querySelectorAll('tbody td')].map((td) =>
			td.textContent?.replace(/\s+/g, ' ').trim()
		);
		expect(cells.slice(0, 4)).toEqual(['16 ธ.ค. 2569', '01:42', 'แก้ไขข้อมูลศูนย์', '']);

		click('ดูรายละเอียด');
		const rows = [...document.body.querySelectorAll('[role=dialog] tbody tr')].map((row) =>
			[...row.children].map((cell) => cell.textContent?.trim())
		);
		expect(rows).toEqual([['ความจุสูงสุด', '1', '2']]);
	});

	it('marks an unknown actor, a central entry and an entry without details', async () => {
		fetchMock.mockResolvedValue({
			items: [
				event(1, {
					actor: { name: 'unknown', kind: 'unknown', display_name: 'unknown' },
					shelter_code: null
				})
			],
			total: 1,
			capped: false
		});
		render();
		await vi.waitFor(() => expect(document.body.querySelector('tbody td')).not.toBeNull());
		const cells = [...document.body.querySelectorAll('tbody td')].map((td) =>
			td.textContent?.replace(/\s+/g, ' ').trim()
		);
		expect(cells.slice(5)).toEqual(['ไม่ทราบผู้ดำเนินการ', 'ส่วนกลาง', '— ไม่มีรายละเอียด']);
	});

	it('names the department of an entry in a badge of its colour, and leaves older entries empty', async () => {
		fetchMock.mockResolvedValue({
			items: [
				event(1, { module: 'kitchen' }),
				event(2, { module: 'system' }),
				event(3, { module: undefined })
			],
			total: 3,
			capped: false
		});
		render();
		await vi.waitFor(() => expect(document.body.querySelector('tbody td')).not.toBeNull());
		const cells = [...document.body.querySelectorAll('tbody tr')].map(
			(row) => row.children[3] as HTMLElement
		);
		expect(cells.map((cell) => cell.textContent?.trim())).toEqual(['ครัว', 'ระบบ', '']);
		expect(cells[0].querySelector('span')?.className).toContain('bg-domain-kitchen-subtle');
		expect(cells[1].querySelector('span')?.className).toContain('bg-slate-100');
		expect(cells[2].querySelector('span')).toBeNull();
	});

	it('shows no value for a masked change, in words', async () => {
		fetchMock.mockResolvedValue({
			items: [
				event(1, {
					entity: { type: 'user', id: 'u1', label: 'สมชาย' },
					changes: [{ field: 'password', masked: true }, { field: 'contact' }]
				})
			],
			total: 1,
			capped: false
		});
		render();
		await vi.waitFor(() => expect(text()).toContain('สมชาย'));
		click('ดูรายละเอียด');
		const rows = [...document.body.querySelectorAll('[role=dialog] tbody tr')].map((row) =>
			[...row.children].slice(1).map((cell) => cell.textContent?.trim())
		);
		expect(rows).toEqual([
			['ไม่แสดงค่าเพื่อความปลอดภัย', 'ไม่แสดงค่าเพื่อความปลอดภัย'],
			['-', '-']
		]);
	});

	const pager = (label: string) =>
		document.body.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
	const pageNumbers = () =>
		[...document.body.querySelectorAll<HTMLButtonElement>('[data-pagination-page]')].map((b) =>
			b.textContent?.trim()
		);
	const currentPage = () =>
		document.body.querySelector('[data-pagination-page][data-selected]')?.textContent?.trim();
	const press = (target: HTMLButtonElement) => {
		target.click();
		flushSync();
	};

	it('numbers every page and opens the last one directly', async () => {
		render();
		await vi.waitFor(() => expect(text()).toContain('ศูนย์ 1'));
		expect(text()).toContain('ทั้งหมด 900 รายการ');
		expect(pageNumbers().at(-1)).toBe('45');
		expect(currentPage()).toBe('1');
		expect(pager('ไปหน้าก่อนหน้า').disabled).toBe(true);

		press([...document.body.querySelectorAll<HTMLButtonElement>('[data-pagination-page]')].at(-1)!);
		await vi.waitFor(() => expect(text()).toContain('ศูนย์ 45'));
		expect(currentPage()).toBe('45');
		expect(pager('ไปหน้าถัดไป').disabled).toBe(true);
		expect(fetchMock.mock.calls.map(([filters]) => filters.page)).toEqual([1, 45]);
		expect(gotoMock).toHaveBeenCalledExactlyOnceWith(
			'/system-management/audit-log?page=45',
			expect.objectContaining({ replaceState: false })
		);
	});

	it('opens the page in the address with its filters, and follows Back', async () => {
		page.url.search = '?action=update&page=3';
		render();
		await vi.waitFor(() => expect(text()).toContain('ศูนย์ 3'));
		expect(fetchMock.mock.calls[0][0]).toMatchObject({ action: 'update', page: 3 });
		press(pager('ไปหน้าถัดไป'));
		expect(gotoMock.mock.calls[0][0]).toBe('/system-management/audit-log?action=update&page=4');
		await vi.waitFor(() => expect(text()).toContain('ศูนย์ 4'));

		page.url.search = '?action=update&page=3';
		flushSync();
		await vi.waitFor(() => expect(currentPage()).toBe('3'));
	});

	it('opens the last page when the address names one past it', async () => {
		page.url.search = '?page=99';
		fetchMock.mockImplementation(async ({ page: n }: { page: number }) =>
			n > 45 ? { ...pageOf(n), items: [] } : pageOf(n)
		);
		render();
		await vi.waitFor(() => expect(text()).toContain('ศูนย์ 45'));
		expect(gotoMock).toHaveBeenCalledExactlyOnceWith(
			'/system-management/audit-log?page=45',
			expect.objectContaining({ replaceState: true })
		);
	});

	it('keeps a filter picked but not applied when a page is turned, then searches from page 1', async () => {
		render();
		await vi.waitFor(() => expect(field('audit-actor').disabled).toBe(false));
		await choose('audit-actor', 'หนึ่งใจ (one)');
		press(pager('ไปหน้าถัดไป'));
		await vi.waitFor(() => expect(text()).toContain('ศูนย์ 2'));
		expect(field('audit-actor').textContent).toContain('หนึ่งใจ');
		click('ค้นหา');
		expect(gotoMock.mock.lastCall?.[0]).toBe('/system-management/audit-log?actor=one');
	});

	it('returns to page 1 without the person when another shelter is selected', async () => {
		// The layout remounts the page for each shelter.
		page.url.search = '?action=update&actor=one&page=3';
		render({ scope: 'shelter', shelterCode: 'SH001' });
		await vi.waitFor(() => expect(currentPage()).toBe('3'));
		await unmount(instance!);
		render({ scope: 'shelter', shelterCode: 'SH002' });
		await vi.waitFor(() =>
			expect(gotoMock.mock.lastCall?.[0]).toBe('/back-office/audit-log?action=update')
		);
		await vi.waitFor(() =>
			expect(fetchMock.mock.lastCall?.[0]).toMatchObject({ shelter_code: 'SH002', page: 1 })
		);
	});

	it('reads again when the same search is repeated', async () => {
		render();
		await vi.waitFor(() => expect(text()).toContain('ศูนย์ 1'));
		fetchMock.mockResolvedValue({ items: [event(7)], total: 1, capped: false });
		click('ค้นหา');
		await vi.waitFor(() => expect(text()).toContain('ศูนย์ 7'));
		expect(gotoMock).not.toHaveBeenCalled();
	});

	it('shows filters from the address that are missing from the lists', async () => {
		page.url.search = '?entity_type=donation&shelter_code=SH999';
		render();
		await vi.waitFor(() => expect(text()).toContain('ศูนย์ 1'));
		expect(field('audit-shelter').textContent).toContain('SH999');
		expect(field('audit-entity-type').textContent).not.toContain('ทั้งหมด');
	});

	it('says so when older entries are left out', async () => {
		fetchMock.mockResolvedValue({ ...pageOf(1), total: 10_000, capped: true });
		render();
		await vi.waitFor(() => expect(text()).toContain('10,000 รายการล่าสุด'));
	});

	it('offers a retry when a page cannot be read', async () => {
		render();
		await vi.waitFor(() => expect(text()).toContain('ศูนย์ 1'));
		fetchMock.mockRejectedValueOnce(new Error('down'));
		press(pager('ไปหน้าถัดไป'));
		await vi.waitFor(() => expect(text()).toContain('โหลดประวัติการแก้ไขข้อมูลไม่สำเร็จ'));
		click('ลองใหม่');
		await vi.waitFor(() => expect(text()).toContain('ศูนย์ 2'));
		expect(currentPage()).toBe('2');
	});

	const field = (id: string) => document.getElementById(id) as HTMLButtonElement;
	const choose = async (id: string, option: string) => {
		press(field(id));
		await vi.waitFor(() => expect(button(option)).toBeTruthy());
		click(option);
	};

	it('picks a shelter first, then one of its users', async () => {
		render();
		await vi.waitFor(() => expect(field('audit-actor').disabled).toBe(false));
		expect(actorsMock).toHaveBeenLastCalledWith(undefined);
		await choose('audit-actor', 'หนึ่งใจ (one)');
		expect(field('audit-actor').textContent).toContain('หนึ่งใจ');

		await choose('audit-shelter', 'SH002 — ศูนย์สอง');
		expect(field('audit-actor').textContent).not.toContain('หนึ่งใจ');
		await vi.waitFor(() => expect(actorsMock).toHaveBeenLastCalledWith('SH002'));
		await vi.waitFor(() => expect(field('audit-actor').disabled).toBe(false));
		await choose('audit-actor', 'สองใจ (two)');
		click('ค้นหา');
		expect(gotoMock.mock.calls[0][0]).toBe(
			'/system-management/audit-log?actor=two&shelter_code=SH002'
		);
	});

	it('filters by department with its Thai name, and keeps it in the address', async () => {
		render();
		await vi.waitFor(() => expect(text()).toContain('ศูนย์ 1'));
		field('audit-module').dispatchEvent(
			new PointerEvent('pointerdown', { bubbles: true, button: 0 })
		);
		field('audit-module').click();
		const kitchen = () =>
			[...document.body.querySelectorAll<HTMLElement>('[role=option]')].find(
				(o) => o.textContent?.trim() === 'ครัว'
			);
		await vi.waitFor(() => expect(kitchen()).toBeTruthy());
		kitchen()!.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 }));
		kitchen()!.click();
		flushSync();
		click('ค้นหา');
		expect(gotoMock.mock.calls[0][0]).toBe('/system-management/audit-log?module=kitchen');
		await vi.waitFor(() =>
			expect(fetchMock.mock.lastCall?.[0]).toMatchObject({ module: 'kitchen', page: 1 })
		);
		expect(field('audit-module').textContent).toContain('ครัว');
	});

	it('offers the central log next to the shelters', async () => {
		render();
		await vi.waitFor(() => expect(field('audit-actor').disabled).toBe(false));
		await choose('audit-shelter', 'ส่วนกลาง');
		await vi.waitFor(() => expect(actorsMock).toHaveBeenLastCalledWith('_central'));
	});

	it('stays inside the selected shelter on the back-office page', async () => {
		render({ scope: 'shelter', shelterCode: 'SH001' });
		await vi.waitFor(() => expect(text()).toContain('ศูนย์ 1'));
		expect(field('audit-shelter')).toBeNull();
		expect(fetchMock.mock.calls[0][0]).toMatchObject({ shelter_code: 'SH001' });
		expect(actorsMock).toHaveBeenCalledWith('SH001');
		await choose('audit-actor', 'หนึ่งใจ (one)');
		click('ค้นหา');
		expect(gotoMock.mock.calls[0][0]).toBe('/back-office/audit-log?actor=one');
	});

	it('asks for a shelter when none is selected', () => {
		render({ scope: 'shelter', shelterCode: null });
		expect(text()).toContain('เลือกศูนย์พักพิงที่คุณเป็นผู้จัดการก่อน');
		expect(fetchMock).not.toHaveBeenCalled();
		expect(actorsMock).not.toHaveBeenCalled();
	});
});
