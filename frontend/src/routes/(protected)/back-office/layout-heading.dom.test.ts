// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import LayoutWithPages from './__fixtures__/layout-with-pages.svelte';

vi.mock('$app/state', () => ({
	page: { url: new URL('http://localhost/back-office/incidents') }
}));
vi.mock('$lib/features/shelters', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/features/shelters')>()),
	useShelters: () => ({ isLoading: false, data: [{ code: 'SH001', name: 'ศูนย์ทดสอบ' }] })
}));
vi.mock('$lib/components/backoffice-navbar.svelte', () => ({ default: () => {} }));

const BAR_TITLE = 'บันทึกเหตุการณ์ประจำวัน';

let instance: ReturnType<typeof mount<Record<string, never>, { show(next: string[]): void }>>;

beforeEach(() => {
	instance = mount(LayoutWithPages, { target: document.body });
	flushSync();
});
afterEach(async () => {
	await unmount(instance);
	document.body.innerHTML = '';
});

function show(...titles: string[]) {
	instance.show(titles);
	flushSync();
}
const h1s = () => [...document.querySelectorAll('h1')].map((h) => h.textContent?.trim());
const bar = () => document.querySelector('header div > :last-child');

describe('back-office page heading (#1628)', () => {
	it('uses the bar title as the h1 on a page without its own', () => {
		expect(h1s()).toEqual([BAR_TITLE]);
	});

	it('leaves the page title as the only h1, keeping the bar text', () => {
		show('หน้า ก');

		expect(h1s()).toEqual(['หน้า ก']);
		expect(bar()?.tagName).toBe('P');
		expect(bar()?.textContent?.trim()).toBe(BAR_TITLE);
	});

	it('gives the h1 back to the bar when the page goes away', () => {
		show('หน้า ก');
		show();

		expect(h1s()).toEqual([BAR_TITLE]);
	});

	it('keeps one h1 when one page replaces another in the same update', () => {
		show('หน้า ก');
		show('หน้า ข');

		expect(h1s()).toEqual(['หน้า ข']);
	});

	it('keeps the claim when the new page arrives before the old one leaves', () => {
		show('หน้า ก');
		show('หน้า ก', 'หน้า ข');
		show('หน้า ข');

		expect(h1s()).toEqual(['หน้า ข']);
	});

	it('survives several releases and a claim in one update', () => {
		show('หน้า ก', 'หน้า ข');
		show('หน้า ค');
		expect(h1s()).toEqual(['หน้า ค']);

		show();
		expect(h1s()).toEqual([BAR_TITLE]);
	});
});
