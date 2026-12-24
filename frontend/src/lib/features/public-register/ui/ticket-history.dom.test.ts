// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { langState } from '$lib/states/i18n.svelte';
import { formatDisplayDateTime, formatThaiDateTime } from '$lib/utils/date';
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
	booked_at: new Date().toISOString(),
	member_count: 3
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
		expect(document.body.textContent).toContain('T-1');
		expect(document.body.textContent).toContain('T-2');

		await click(byText('ลบใบลงทะเบียนทั้งหมด'));
		expect(document.body.textContent).toContain('ลบใบลงทะเบียนทั้งหมดออกจากเครื่องนี้?');

		await click(byText('ยกเลิก'));
		expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')).toHaveLength(2);
		expect(document.body.textContent).toContain('T-1');
		expect(onTicketsChange).not.toHaveBeenCalled();

		await click(byText('ลบใบลงทะเบียนทั้งหมด'));
		await click(byText('ลบทั้งหมด'));

		expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
		expect(document.body.textContent).not.toContain('T-1');
		expect(document.body.textContent).not.toContain('T-2');
		expect(onTicketsChange).toHaveBeenCalledTimes(1);
	});

	it('tells the slips apart by shelter, booking time and members, never by name (C-FR-4, C-FR-6)', () => {
		const text = document.body.textContent ?? '';
		expect(text).not.toContain('สมชาย');
		expect(text).not.toContain('ใจดี');
		expect(text).toContain('ศูนย์พักพิงทดสอบ');
		expect(text).toContain('3 คน');
		const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
		expect(stored[0]).not.toHaveProperty('first_name');
	});

	it('opens the ticket from the View QR button', async () => {
		await click(byText('ดู QR'));
		expect(document.body.textContent).toContain('กลับไปยังรายการใบลงทะเบียนทั้งหมด');
		expect(document.body.textContent).not.toContain('ลบใบลงทะเบียนทั้งหมด');
	});

	it.each(['Enter', ' '])('leaves %j on a button in the card to that button', async (key) => {
		const press = async (el: Element | null | undefined) => {
			expect(el).toBeTruthy();
			const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
			el!.dispatchEvent(event);
			flushSync();
			await tick();
			return event;
		};

		const onButton = await press(byText('ยืนยันแล้ว'));
		expect(onButton.defaultPrevented).toBe(false);
		expect(document.body.textContent).not.toContain('กลับไปยังรายการใบลงทะเบียนทั้งหมด');

		await press(document.querySelector('[role="button"][tabindex="0"]'));
		expect(document.body.textContent).toContain('กลับไปยังรายการใบลงทะเบียนทั้งหมด');
	});

	it('shows the booking time in the UI language, with no Thai month in English', async () => {
		// booked now: a fixed date would expire after 30 days and the list would turn empty
		const bookedAt = new Date().toISOString();
		localStorage.setItem(
			STORAGE_KEY,
			JSON.stringify([{ ...ticket('T-3', 'x'), booked_at: bookedAt }])
		);
		unmount(component!);
		document.body.innerHTML = '';
		langState.current = 'en';
		component = mount(TicketHistory, { target: document.body, props: { onTicketsChange } });
		flushSync();
		await tick();
		const text = document.body.textContent ?? '';
		expect(text).toContain(formatDisplayDateTime(bookedAt, 'en'));
		expect(text).not.toContain(formatThaiDateTime(bookedAt));
	});
});
