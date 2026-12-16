// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount, type Snippet } from 'svelte';
import { QueryClient, QueryClientProvider } from '@tanstack/svelte-query';
import type { AuditEventView, AuditLogPage } from '../domain/audit-query';

const fetchMock = vi.hoisted(() => vi.fn());
vi.mock('../data/audit-log.api', () => ({ fetchAuditLog: fetchMock }));
vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/back-office/audit-log') } }));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));

import AuditLogPageView from './audit-log-page.svelte';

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

const pages: Record<string, AuditLogPage> = {
	first: {
		items: [event(1, { changes: [{ field: 'capacity', from: 1, to: 2 }] })],
		next_cursor: 'c2'
	},
	c2: { items: [event(2)], next_cursor: null }
};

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

function render() {
	instance = mount(QueryClientProvider, {
		target: document.body,
		props: {
			client,
			children: ((anchor: Comment) =>
				AuditLogPageView(anchor as never, {
					isSystemAdmin: true,
					shelterCode: null
				})) as unknown as Snippet
		}
	});
}

beforeEach(() => {
	client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	fetchMock
		.mockReset()
		.mockImplementation(async ({ cursor }: { cursor?: string }) => pages[cursor ?? 'first']);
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
		expect(heads).toEqual(['วันที่', 'เวลา', 'รายการ', 'ข้อมูล', 'ผู้ทำ', 'ศูนย์', 'รายละเอียด']);
		const cells = [...document.body.querySelectorAll('tbody td')].map((td) =>
			td.textContent?.trim()
		);
		expect(cells.slice(0, 3)).toEqual(['16 ธ.ค. 2569', '01:42', 'แก้ไขข้อมูลศูนย์']);

		click('ดู');
		expect(text()).toContain('ความจุสูงสุด: 1 → 2');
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

	it('numbers the pages known so far and reads each page once', async () => {
		render();
		await vi.waitFor(() => expect(text()).toContain('ศูนย์ 1'));
		expect(pageNumbers()).toEqual(['1', '2']);
		expect(currentPage()).toBe('1');
		expect(pager('ไปหน้าก่อนหน้า').disabled).toBe(true);

		press(pager('ไปหน้าถัดไป'));
		await vi.waitFor(() => expect(text()).toContain('ศูนย์ 2'));
		expect(text()).not.toContain('ศูนย์ 1');
		expect(currentPage()).toBe('2');
		expect(pageNumbers()).toEqual(['1', '2']);
		expect(pager('ไปหน้าถัดไป').disabled).toBe(true);

		press(document.body.querySelector<HTMLButtonElement>('[data-pagination-page]')!);
		expect(text()).toContain('ศูนย์ 1');
		expect(currentPage()).toBe('1');
		press(pager('ไปหน้าถัดไป'));
		expect(text()).toContain('ศูนย์ 2');
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it('stays on the page when the next one cannot be read', async () => {
		render();
		await vi.waitFor(() => expect(text()).toContain('ศูนย์ 1'));
		fetchMock.mockRejectedValueOnce(new Error('down'));
		press(pager('ไปหน้าถัดไป'));
		await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
		await vi.waitFor(() => expect(text()).not.toContain('กำลังโหลด'));
		expect(currentPage()).toBe('1');
		expect(text()).toContain('ศูนย์ 1');

		press(pager('ไปหน้าถัดไป'));
		await vi.waitFor(() => expect(text()).toContain('ศูนย์ 2'));
	});
});
