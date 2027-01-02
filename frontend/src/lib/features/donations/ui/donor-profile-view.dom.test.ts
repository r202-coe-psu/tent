// @vitest-environment happy-dom
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DonorProfile, DonorSlip } from '../domain/donor-profile';
import DonorProfileView from './donor-profile-view.svelte';

const query = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
vi.mock('../application/queries', () => ({ useDonorProfile: () => query.value }));
vi.mock('$lib/features/catalog', () => ({
	useUnitsOfMeasure: () => ({ data: [] }),
	formatUnit: (unit: string) => unit
}));

const slip = (n: number, over: Partial<DonorSlip> = {}): DonorSlip => ({
	donation_id: `donation:${n}`,
	booking_ref: `DN-${n}`,
	shelter_code: 'SH001',
	shelter_name: 'ศูนย์กีฬา',
	status: 'verifying',
	donor_name: 'สมชาย ใจดี',
	declared_at: `2026-12-${String(n).padStart(2, '0')}T03:00:00.000Z`,
	slot: { date: `2099-01-${String(n).padStart(2, '0')}`, from: '09:00', to: '10:00' },
	lines: [{ name: 'ข้าวสาร', qty: '5', unit: 'กก.', outcome: 'waiting' }],
	...over
});

let mounted: ReturnType<typeof mount> | undefined;
const render = () => {
	mounted = mount(DonorProfileView, { target: document.body, props: { ref: 'DN-1' } });
	flushSync();
};
const show = (slips: DonorSlip[]) => {
	const profile: DonorProfile = { phone: '0812345678', email: null, slips };
	query.value = { isPending: false, isError: false, data: profile };
	render();
};
afterEach(async () => {
	if (mounted) await unmount(mounted);
	mounted = undefined;
	document.body.innerHTML = '';
});

const page = () => document.body.textContent?.replace(/\s+/g, ' ') ?? '';
const press = (selector: string, text: string) => {
	const target = [...document.querySelectorAll<HTMLElement>(selector)].find((el) =>
		el.textContent?.trim().startsWith(text)
	);
	if (!target) throw new Error(`no ${selector} "${text}"`);
	target.click();
	flushSync();
};
const table = () => document.querySelector('table')?.textContent ?? '';

describe('DonorProfileView (#1749)', () => {
	it('titles the page with the number and never shows a shelter code', () => {
		show([slip(1), slip(2, { donor_name: 'ร้านใจดี' })]);
		expect(document.querySelector('h1')?.textContent).toContain('081-234-5678');
		expect(page()).toContain('ชื่ออื่นที่ใช้เบอร์นี้');
		expect(page()).not.toContain('SH001');
	});

	it('of 10 arriving slips shows one in full, two in short, and counts the rest', () => {
		show(Array.from({ length: 10 }, (_, i) => slip(i + 1)));
		expect(page()).toContain('มาถึงก่อน DN-1 ');
		expect(document.querySelectorAll('[aria-label^="ดูข้อมูลเพิ่มเติมของใบ"]')).toHaveLength(2);
		expect(page()).toContain('และอีก 7 ใบ');
	});

	it('lists only what is still to come on an arriving slip', () => {
		const lines: DonorSlip['lines'] = [
			{ name: 'ข้าวสาร', qty: '10', unit: 'กก.', outcome: 'waiting' },
			{ name: 'สบู่', qty: '5', unit: 'ก้อน', outcome: 'received' }
		];
		show([slip(1, { lines }), slip(2, { lines })]);
		expect(page()).toContain('ข้าวสาร 10 กก.');
		expect(page()).not.toContain('สบู่');
	});

	it('"ดูทั้งหมด" opens the history on the waiting slips', () => {
		show([slip(1), slip(2), slip(3, { status: 'received' })]);
		press('button', 'ดูทั้งหมด');
		expect(document.querySelector('[role=tab][aria-selected=true]')?.textContent).toContain(
			'ประวัติการบริจาค'
		);
		expect(table()).toContain('DN-1');
		expect(table()).not.toContain('DN-3');
	});

	it('searches the history only when "ค้นหา" is pressed', () => {
		show([slip(1), slip(2)]);
		press('[role=tab]', 'ประวัติการบริจาค');
		const input = document.querySelector<HTMLInputElement>('form input')!;
		input.value = 'DN-2';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		flushSync();
		expect(table()).toContain('DN-1');
		press('button[type=submit]', 'ค้นหา');
		expect(table()).not.toContain('DN-1');
		expect(table()).toContain('DN-2');
	});

	it('switches the item totals between items and shelters', () => {
		show([slip(1), slip(2, { shelter_code: 'SH002', shelter_name: 'ศูนย์เทศบาล' })]);
		press('[role=tab]', 'สรุปสิ่งของ');
		expect(document.querySelectorAll('tbody tr')).toHaveLength(1);
		expect(table()).toContain('10 กก.');
		press('button', 'แยกตามศูนย์');
		expect(document.querySelectorAll('tbody tr')).toHaveLength(2);
	});

	it('says why a profile cannot be shown', () => {
		query.value = { isPending: false, isError: true, error: new Error('ไม่มีสิทธิ์') };
		render();
		expect(document.querySelector('[role=alert]')?.textContent).toContain('ไม่มีสิทธิ์');
	});
});
