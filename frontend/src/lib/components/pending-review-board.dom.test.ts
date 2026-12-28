// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import PendingReviewBoard from './pending-review-board.svelte';
import type { PendingDonationRow } from '$lib/features/donations';

vi.mock('$lib/features/catalog', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/features/catalog')>()),
	useUnitsOfMeasure: () => ({ data: [] })
}));
// Catalog names for lines that carry only an item_id.
vi.mock('$lib/features/operations', () => ({
	useStockFormItems: () => ({ items: [{ _id: 'item_master:rice', name: 'ข้าวสาร' }] })
}));
vi.mock('$lib/db/shelter', () => ({ resolveShelterCode: () => 'SH001' }));

let instance: ReturnType<typeof mount> | null = null;

async function render(
	requests: PendingDonationRow[] = [],
	variant?: 'donation' | 'm6',
	extra: { unreadableShelters?: string[]; filter?: 'all' | 'received' } = {}
) {
	instance = mount(PendingReviewBoard, {
		target: document.body,
		props: { requests, onViewDetails: vi.fn(), variant, ...extra }
	});
	flushSync();
	await tick();
	flushSync();
}

afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
	vi.clearAllMocks();
});

const text = (el: Element) => el.textContent?.replace(/\s+/g, ' ').trim() ?? '';

describe('donation list filters (#1058)', () => {
	it.each([
		['ที่มา', 'ทั้งหมด'],
		['เรียง', 'ใหม่สุดก่อน']
	])(
		'puts the "%s" label above its select and only the value in the button',
		async (label, value) => {
			await render();
			const labelEl = [...document.body.querySelectorAll('label')].find((l) => text(l) === label)!;
			expect(labelEl).toBeDefined();
			const trigger = document.getElementById(labelEl.htmlFor)!;
			expect(trigger.tagName).toBe('BUTTON');
			expect(text(trigger)).toBe(value);
			// Named by the label and its own text, so the selected value is announced too.
			expect(trigger.getAttribute('aria-labelledby')).toBe(`${labelEl.id} ${trigger.id}`);
		}
	);
});

describe('shelters that could not be read (CR-267 FR-MCR-72)', () => {
	const alert = () => document.body.querySelector('[role="alert"]');

	it('names them above the list it could load', async () => {
		await render([], undefined, { unreadableShelters: ['SH002', 'SH005'] });
		expect(text(alert()!)).toContain('SH002, SH005');
	});

	it('says nothing when every shelter was read', async () => {
		await render();
		expect(alert()).toBeNull();
	});

	it('says nothing on the received list, which is read separately', async () => {
		await render([], undefined, { unreadableShelters: ['SH002'], filter: 'received' });
		expect(alert()).toBeNull();
	});
});

describe('items column', () => {
	const booking = {
		booking_ref: 'DN-1',
		donation_id: 'donation:1',
		shelter_code: 'SH001',
		status: 'pending_review',
		channel: 'public',
		donor_name: 'สมชาย',
		item_count: 2,
		items: [
			{ item_id: 'item_master:rice', qty: '50', unit: 'kg' },
			{ free_text: 'ชุดนักเรียน', qty: '3', unit: 'set' }
		],
		declared_at: '2026-12-01T00:00:00.000Z',
		is_unsolicited: false,
		photos: [],
		point_receipts: []
	} as unknown as PendingDonationRow;

	it('names a catalog line from the item master instead of its raw id', async () => {
		await render([booking]);
		expect(document.body.textContent).toContain('ข้าวสาร 50');
		expect(document.body.textContent).toContain('ชุดนักเรียน 3');
		expect(document.body.textContent).not.toContain('item_master:rice');
	});
});

describe('m6 variant (CR-274 FR-8: central-warehouse deliveries, not donations)', () => {
	const buttonLabels = () => [...document.body.querySelectorAll('button')].map((b) => text(b));

	it('names the central warehouse instead of donations', async () => {
		await render([], 'm6');
		const body = text(document.body);
		expect(body).toContain('รายการสิ่งของจากคลังกลาง');
		expect(body).toContain('คลังต้นทางและเลขคำขอ');
		expect(body).toContain('ไม่มีรายการสิ่งของจากคลังกลางในสถานะนี้');
		expect(body).not.toContain('บริจาค');
	});

	it('drops the review filter and the source select — M6 deliveries are never reviewed', async () => {
		await render([], 'm6');
		expect(buttonLabels().some((l) => l.startsWith('รอประเมิน'))).toBe(false);
		expect(buttonLabels().some((l) => l.startsWith('รอมาส่ง'))).toBe(true);
		const labels = [...document.body.querySelectorAll('label')].map((l) => text(l));
		expect(labels).not.toContain('ที่มา');
		expect(labels).toContain('เรียง');
	});

	it('keeps the donation wording and filters by default', async () => {
		await render();
		expect(text(document.body)).toContain('รายการของบริจาค');
		expect(buttonLabels().some((l) => l.startsWith('รอประเมิน'))).toBe(true);
	});

	it('shows the donation empty text verbatim, not a template placeholder', async () => {
		await render();
		expect(text(document.body)).toContain('ไม่มีรายการของบริจาคในสถานะนี้');
		expect(text(document.body)).not.toContain('{copy.empty}');
	});
});
