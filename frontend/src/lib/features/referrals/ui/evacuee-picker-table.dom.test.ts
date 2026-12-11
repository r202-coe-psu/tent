// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import EvacueePickerTable from './evacuee-picker-table.svelte';

const state = vi.hoisted(() => ({
	pages: [] as Array<{ items: unknown[]; nextCursor: unknown }>,
	hasNextPage: false,
	blocked: new Set<string>(),
	searchQueries: [] as Array<() => string>,
	lookupIds: [] as Array<() => readonly string[]>,
	qrVerdict: { status: 'valid' } as { status: string },
	checkPersonQr: vi.fn()
}));

const QR_ID = 'evacuee:01JABCDEFGHJKMNPQRSTVWXYZ0';

vi.mock('$lib/features/people', () => ({
	zoneLabel: () => 'A',
	// Only `evacuee:…@hash6` counts as a Person QR here; the real parser has its own tests.
	extractScanPersonQr: (raw: string) => {
		const m = /^(evacuee:[0-9A-Z]{26})@([0-9a-f]{6})$/.exec(raw.trim());
		return m ? { evacuee_id: m[1], hash6: m[2] } : null;
	},
	checkPersonQr: state.checkPersonQr,
	staffPersonQrRejectionMessage: (v: { status: string }) => `QR ${v.status} — ลองค้นหาด้วยชื่อแทน`,
	useEvacueeServerSearch: (q: () => string) => {
		state.searchQueries.push(q);
		return {
			get data() {
				return { pages: state.pages };
			},
			isPending: false,
			isError: false,
			get hasNextPage() {
				return state.hasNextPage;
			},
			isFetchingNextPage: false,
			fetchNextPage: vi.fn(),
			refetch: vi.fn()
		};
	}
}));

vi.mock('$lib/features/shelters', () => ({ useShelter: () => ({ data: { zones: [] } }) }));
vi.mock('$lib/db/shelter', () => ({ getShelterCode: () => 'SH001' }));
vi.mock('../application/queries', () => ({
	useActiveReferralEvacueeIds: (ids: () => readonly string[]) => {
		state.lookupIds.push(ids);
		return { data: state.blocked, isError: false, refetch: vi.fn() };
	}
}));

const ev = (id: string, first: string, status = 'active') => ({
	_id: id,
	first_name: first,
	last_name: 'ทดสอบ',
	phone: null,
	current_stay: { status, zone: 'A' }
});

let instance: ReturnType<typeof mount> | null = null;

afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
	state.pages = [];
	state.hasNextPage = false;
	state.blocked = new Set();
	state.searchQueries.length = 0;
	state.lookupIds.length = 0;
	state.checkPersonQr.mockReset();
	vi.useRealTimers();
});

function mountPicker(props: Record<string, unknown> = {}) {
	instance = mount(EvacueePickerTable, { target: document.body, props });
	flushSync();
}

async function typeQueryAsync(value: string) {
	const input = document.body.querySelector<HTMLInputElement>('input[type="search"]')!;
	input.value = value;
	input.dispatchEvent(new Event('input', { bubbles: true }));
	await vi.advanceTimersByTimeAsync(400);
	flushSync();
}

function typeQuery(value: string) {
	const input = document.body.querySelector<HTMLInputElement>('input[type="search"]')!;
	input.value = value;
	input.dispatchEvent(new Event('input', { bubbles: true }));
	vi.advanceTimersByTime(400);
	flushSync();
}

describe('EvacueePickerTable (#555)', () => {
	it('fetches nothing until the user types', () => {
		mountPicker();
		expect(document.body.textContent).toContain('ค้นหาหรือสแกน QR เพื่อเลือกผู้เข้าพัก');
		expect(state.searchQueries[0]()).toBe('');
	});

	it('offers a camera scan button next to the search box', () => {
		mountPicker();
		const buttons = [...document.body.querySelectorAll('button')].map((b) => b.textContent?.trim());
		expect(buttons).toContain('สแกน QR');
	});

	it('marks a person with an active referral, disables them, and select-all skips them', () => {
		vi.useFakeTimers();
		state.pages = [
			{
				items: [
					ev('evacuee:A', 'อาทิตย์'),
					ev('evacuee:B', 'บุญ'),
					ev('evacuee:C', 'ซ้าย', 'checked_out')
				],
				nextCursor: { first_name: 'bm' }
			}
		];
		state.hasNextPage = true;
		state.blocked = new Set(['evacuee:B']);
		mountPicker();
		typeQuery('อ');

		expect(state.searchQueries[0]()).toBe('อ');
		// Only the rows on screen are looked up, and checked-out people are not shown.
		expect(state.lookupIds[0]()).toEqual(['evacuee:A', 'evacuee:B']);
		expect(document.body.textContent).not.toContain('ซ้าย');
		expect(document.body.textContent).toContain('มีคำร้องส่งต่อค้างอยู่');
		expect(document.body.textContent).toContain('โหลดเพิ่ม');

		const busy = document.body.querySelector<HTMLButtonElement>('[aria-label="เลือก บุญ ทดสอบ"]')!;
		expect(busy.disabled).toBe(true);

		document.body
			.querySelector<HTMLButtonElement>('[aria-label="เลือกทั้งหมดที่แสดงอยู่"]')!
			.click();
		flushSync();
		expect(document.body.textContent).toMatch(/เลือกแล้ว\s*1\s*คน/);
	});

	describe('typed or pasted Person QR (CR-233 FR-EQR-27/30)', () => {
		it('refuses a pasted expired code and never searches it', async () => {
			vi.useFakeTimers();
			state.checkPersonQr.mockResolvedValue({ status: 'expired' });
			mountPicker();
			await typeQueryAsync(`${QR_ID}@000000`);

			expect(state.checkPersonQr).toHaveBeenCalledWith({ evacuee_id: QR_ID, hash6: '000000' });
			expect(state.searchQueries[0]()).toBe('');
			expect(document.body.querySelector('[role="alert"]')?.textContent).toContain('QR expired');
		});

		it('searches the evacuee id once a pasted code passes the rule', async () => {
			vi.useFakeTimers();
			state.checkPersonQr.mockResolvedValue({ status: 'valid' });
			mountPicker();
			await typeQueryAsync(`${QR_ID}@a1b2c3`);

			expect(state.searchQueries[0]()).toBe(QR_ID);
			expect(document.body.querySelector('[role="alert"]')).toBeNull();
		});

		it("shows the scanned person's name in the search box, not the code or id", async () => {
			vi.useFakeTimers();
			state.checkPersonQr.mockResolvedValue({ status: 'valid' });
			state.pages = [{ items: [ev(QR_ID, 'สมชาย')], nextCursor: null }];
			mountPicker();
			await typeQueryAsync(`${QR_ID}@a1b2c3`);

			const input = document.body.querySelector<HTMLInputElement>('input[type="search"]')!;
			expect(input.value).toBe('สมชาย ทดสอบ');
			expect(input.value).not.toContain('evacuee:');
		});

		it('says the scanned person was not found without echoing the id', async () => {
			vi.useFakeTimers();
			state.checkPersonQr.mockResolvedValue({ status: 'valid' });
			mountPicker();
			await typeQueryAsync(`${QR_ID}@a1b2c3`);

			const input = document.body.querySelector<HTMLInputElement>('input[type="search"]')!;
			expect(input.value).toBe('');
			expect(document.body.textContent).toContain('ไม่พบผู้เข้าพักจาก QR ที่สแกน');
			expect(document.body.textContent).not.toContain(QR_ID);
		});

		it('returns to plain typing once the shown name is edited', async () => {
			vi.useFakeTimers();
			state.checkPersonQr.mockResolvedValue({ status: 'valid' });
			state.pages = [{ items: [ev(QR_ID, 'สมชาย')], nextCursor: null }];
			mountPicker();
			await typeQueryAsync(`${QR_ID}@a1b2c3`);
			typeQuery('สมหญิง');

			expect(state.searchQueries[0]()).toBe('สมหญิง');
			expect(document.body.querySelector<HTMLInputElement>('input[type="search"]')!.value).toBe(
				'สมหญิง'
			);
		});

		it('shows an error instead of searching when the check fails', async () => {
			vi.useFakeTimers();
			state.checkPersonQr.mockRejectedValue(new Error('offline'));
			mountPicker();
			await typeQueryAsync(`${QR_ID}@a1b2c3`);

			expect(state.searchQueries[0]()).toBe('');
			expect(document.body.textContent).toContain('ตรวจสอบ QR ไม่สำเร็จ');
		});

		it('searches plain text as typed without a QR check', () => {
			vi.useFakeTimers();
			mountPicker();
			typeQuery('สมชาย');

			expect(state.searchQueries[0]()).toBe('สมชาย');
			expect(state.checkPersonQr).not.toHaveBeenCalled();
		});
	});
});
