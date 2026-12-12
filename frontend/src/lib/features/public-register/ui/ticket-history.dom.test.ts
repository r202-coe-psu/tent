// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { langState } from '$lib/states/i18n.svelte';
import TicketHistory from './ticket-history.svelte';

vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('../application/ticket-sync', () => ({
	syncStoredTicketStatuses: vi.fn().mockResolvedValue({ verified: [] })
}));

const STORAGE_KEY = 'smartshelter_public_booking_tickets';

const ticket = (code: string, first: string) => ({
	code,
	shelter_code: 'SH001',
	shelter_name: 'ศูนย์พักพิงทดสอบ',
	first_name: first,
	last_name: 'ใจดี',
	status: 'pre_registered',
	booked_at: new Date().toISOString()
});

const byText = (text: string) =>
	[...document.body.querySelectorAll('button')].find((b) => b.textContent?.includes(text));

async function click(el: Element | undefined) {
	expect(el).toBeTruthy();
	(el as HTMLElement).click();
	flushSync();
	await tick();
	await tick();
}

describe('TicketHistory clear this device (#1516)', () => {
	let component: ReturnType<typeof mount> | undefined;
	let previousLang: typeof langState.current;
	const onTicketsChange = vi.fn();

	beforeEach(() => {
		previousLang = langState.current;
		langState.current = 'th';
		localStorage.setItem(
			STORAGE_KEY,
			JSON.stringify([ticket('T-1', 'สมชาย'), ticket('T-2', 'สมหญิง')])
		);
		onTicketsChange.mockClear();
		component = mount(TicketHistory, { target: document.body, props: { onTicketsChange } });
		flushSync();
	});

	afterEach(() => {
		if (component) unmount(component);
		component = undefined;
		document.body.innerHTML = '';
		localStorage.clear();
		langState.current = previousLang;
	});

	it('keeps the tickets when the confirm dialog is cancelled, and clears them on confirm', async () => {
		expect(document.body.textContent).toContain('สมชาย');
		expect(document.body.textContent).toContain('สมหญิง');

		await click(byText('ล้างข้อมูลในเครื่องนี้'));
		expect(document.body.textContent).toContain('ลบใบลงทะเบียนทั้งหมดออกจากเครื่องนี้?');

		await click(byText('ยกเลิก'));
		expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')).toHaveLength(2);
		expect(document.body.textContent).toContain('สมชาย');
		expect(onTicketsChange).not.toHaveBeenCalled();

		await click(byText('ล้างข้อมูลในเครื่องนี้'));
		await click(byText('ลบทั้งหมด'));

		expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
		expect(document.body.textContent).not.toContain('สมชาย');
		expect(document.body.textContent).not.toContain('สมหญิง');
		expect(onTicketsChange).toHaveBeenCalledTimes(1);
	});
});
