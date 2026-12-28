// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount, type Snippet } from 'svelte';
import { QueryClient, QueryClientProvider } from '@tanstack/svelte-query';
import type { AuditEventView } from '../domain/audit-query';

const fetchMock = vi.hoisted(() => vi.fn());
vi.mock('../data/audit-log.api', () => ({ fetchAuditLog: fetchMock, fetchAuditActors: vi.fn() }));

import EntityHistory from './entity-history.svelte';

const event = (id: string, shelter_code: string): AuditEventView => ({
	_id: id,
	occurred_at: '2026-12-15T18:42:00.000Z',
	actor: { name: 'admin', kind: 'user', display_name: 'ผู้ดูแล' },
	action: 'update',
	event: 'user.updated',
	entity: { type: 'user', id: 'one', label: 'หนึ่ง' },
	shelter_code,
	reason: null,
	source: 'bff'
});
const text = () => document.body.textContent ?? '';
const click = (name: string) => {
	[...document.body.querySelectorAll('button')].find((b) => b.textContent?.includes(name))!.click();
	flushSync();
};

let instance: ReturnType<typeof mount> | null = null;
function render() {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	instance = mount(QueryClientProvider, {
		target: document.body,
		props: {
			client,
			children: ((anchor: Comment) =>
				EntityHistory(anchor as never, {
					entityType: 'user',
					entityId: 'one'
				})) as unknown as Snippet
		}
	});
}

afterEach(() => {
	if (instance) void unmount(instance);
	document.body.innerHTML = '';
});

it('keeps the loaded entries when the next page fails, and loads it on another try', async () => {
	fetchMock.mockReset();
	fetchMock.mockResolvedValueOnce({ items: [event('a', 'SH001')], total: 11, capped: false });
	fetchMock.mockRejectedValueOnce(new Error('offline'));
	fetchMock.mockResolvedValueOnce({ items: [event('a', 'SH002')], total: 11, capped: false });
	render();
	await vi.waitFor(() => expect(text()).toContain('SH001'));
	click('โหลดเพิ่ม');
	await vi.waitFor(() => expect(text()).toContain('โหลดประวัติเพิ่มไม่สำเร็จ'));
	expect(text()).toContain('SH001');
	click('โหลดเพิ่ม');
	// The same _id in another database is another entry.
	await vi.waitFor(() => expect(text()).toContain('SH002'));
	expect(text()).toContain('SH001');
});

it('offers a retry when the first page fails', async () => {
	fetchMock.mockReset().mockRejectedValueOnce(new Error('offline'));
	fetchMock.mockResolvedValue({ items: [event('a', 'SH001')], total: 1, capped: false });
	render();
	await vi.waitFor(() => expect(text()).toContain('โหลดประวัติไม่สำเร็จ'));
	click('ลองใหม่');
	await vi.waitFor(() => expect(text()).toContain('SH001'));
});
