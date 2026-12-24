// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import PreRegistrationsPage from './pre-registrations-page.svelte';

const mocks = vi.hoisted(() => ({
	seen: [] as { limit?: number; offset?: number; q?: string }[],
	total: 45,
	placeholder: false,
	failed: false,
	onFilters: undefined as ((next: Record<string, unknown>) => void) | undefined,
	filters: {} as Record<string, unknown>
}));

vi.mock('../application/queries', () => ({
	usePreRegistrations: (get: () => { limit?: number; offset?: number }) => ({
		get data() {
			const f = get();
			mocks.seen.push({ ...f });
			if (mocks.failed) return undefined;
			return { items: [], total: mocks.total, limit: f.limit, offset: f.offset };
		},
		get isError() {
			return mocks.failed;
		},
		isPending: false,
		get isPlaceholderData() {
			return mocks.placeholder;
		}
	})
}));
vi.mock('./overview-filter-bar.svelte', () => ({
	default: (_anchor: unknown, props: { filters: Record<string, unknown>; onChange: never }) => {
		mocks.onFilters = props.onChange;
		Object.defineProperty(mocks, 'filters', { get: () => props.filters, configurable: true });
	}
}));
vi.mock('$lib/features/dashboard', () => ({ AGE_BUCKET_LABELS: {} }));

let instance: ReturnType<typeof mount> | null = null;

beforeEach(() => {
	mocks.seen.length = 0;
	mocks.total = 45;
	mocks.placeholder = false;
	mocks.failed = false;
});
afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

async function render() {
	instance = mount(PreRegistrationsPage, { target: document.body });
	await tick();
	flushSync();
}

describe('pre-registrations-page paging', () => {
	it('requests 20 rows per page and shows the range footer', async () => {
		await render();
		expect(mocks.seen[0]).toMatchObject({ limit: 20, offset: 0 });
		expect(document.body.textContent?.replace(/\s+/g, ' ')).toContain('แสดง 1 - 20 จาก 45 รายการ');
	});

	it('moves the offset by one page when Next is clicked', async () => {
		await render();
		(document.querySelector('[aria-label="ไปหน้าถัดไป"]') as HTMLElement).click();
		await tick();
		flushSync();
		expect(mocks.seen.at(-1)).toMatchObject({ limit: 20, offset: 20 });
		expect(document.body.textContent?.replace(/\s+/g, ' ')).toContain('แสดง 21 - 40 จาก 45 รายการ');
	});

	it('hides the footer when everything fits on one page', async () => {
		mocks.total = 12;
		await render();
		expect(document.querySelector('[aria-label="ไปหน้าถัดไป"]')).toBeNull();
	});

	it('keeps the footer and dims the table while previous rows are shown', async () => {
		mocks.placeholder = true; // keepPreviousData: old page kept while the next one loads
		await render();
		expect(document.querySelector('[aria-label="ไปหน้าถัดไป"]')).not.toBeNull();
		expect(document.querySelector('[aria-busy="true"]')?.className).toContain('opacity-60');
	});

	it('returns to page 1 when a filter changes', async () => {
		await render();
		(document.querySelector('[aria-label="ไปหน้าถัดไป"]') as HTMLElement).click();
		await tick();
		flushSync();
		expect(mocks.seen.at(-1)?.offset).toBe(20);
		mocks.onFilters?.({ ...mocks.filters, q: 'สมชาย' });
		await tick();
		flushSync();
		expect(mocks.seen.at(-1)).toMatchObject({ offset: 0, q: 'สมชาย' });
	});
});

describe('pre-registrations-page empty and failed reads (#1741)', () => {
	it('says no registrants only when the read succeeded', async () => {
		mocks.total = 0;
		await render();
		expect(document.body.textContent).toContain('ไม่พบผู้ลงทะเบียน');
	});

	it('shows the error and not "no registrants" when the read fails', async () => {
		mocks.failed = true;
		await render();
		expect(document.body.textContent).toContain('ไม่สามารถโหลดรายการลงทะเบียนล่วงหน้าได้');
		expect(document.body.textContent).not.toContain('ไม่พบผู้ลงทะเบียน');
	});
});
