// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { langState } from '$lib/states/i18n.svelte';
import PreRegisterPage from './+page.svelte';

vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/pre-register') } }));
vi.mock('$lib/features/public-register', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/features/public-register')>()),
	BookingForm: (await import('./__fixtures__/booking-form-stub.svelte')).default
}));
vi.mock('$lib/features/public-portal', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/features/public-portal')>()),
	listPublicShelters: vi.fn().mockResolvedValue({ shelters: [] })
}));

const STORAGE_KEY = 'smartshelter_public_booking_tickets';

const stored = (code: string) => ({
	code,
	shelter_code: 'SH001',
	shelter_name: 'ศูนย์พักพิงทดสอบ',
	status: 'pre_registered',
	booked_at: new Date().toISOString(),
	member_count: 1
});

const button = (text: string) =>
	[...document.body.querySelectorAll('button')].find((b) => b.textContent?.includes(text));

async function settle() {
	for (let i = 0; i < 4; i++) {
		flushSync();
		await tick();
		await Promise.resolve();
	}
}

async function click(text: string) {
	const el = button(text);
	expect(el, text).toBeTruthy();
	el!.click();
	await settle();
}

describe('pre-register page: a removed ticket leaves the first tab (#1516)', () => {
	let component: ReturnType<typeof mount> | undefined;
	let previousLang: typeof langState.current;

	beforeEach(async () => {
		previousLang = langState.current;
		langState.current = 'th';
		localStorage.clear();
		// The list asks the server for ticket statuses; answer "nothing changed".
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}')));
		component = mount(PreRegisterPage, { target: document.body, props: { data: {} } });
		await settle();
	});

	afterEach(() => {
		if (component) unmount(component);
		component = undefined;
		document.body.innerHTML = '';
		localStorage.clear();
		vi.unstubAllGlobals();
		langState.current = previousLang;
	});

	it('drops the booked ticket, with its name, after "remove all"', async () => {
		localStorage.setItem(STORAGE_KEY, JSON.stringify([stored('T-NEW')]));
		await click('stub-book');
		expect(document.body.textContent).toContain('สมชาย');

		await click('ใบลงทะเบียนของฉัน');
		await click('ลบใบลงทะเบียนทั้งหมด');
		await click('ลบทั้งหมด');
		await click('ลงทะเบียนใหม่');

		expect(document.body.textContent).not.toContain('สมชาย');
		expect(button('stub-book')).toBeTruthy();
	});

	it('keeps on screen a ticket that was never saved, when another one is removed', async () => {
		localStorage.setItem(STORAGE_KEY, JSON.stringify([stored('T-OLD')]));
		await click('stub-book');

		await click('ใบลงทะเบียนของฉัน');
		await click('ลบใบลงทะเบียนทั้งหมด');
		await click('ลบทั้งหมด');
		await click('ใบลงทะเบียน');

		expect(document.body.textContent).toContain('สมชาย');
	});
});
