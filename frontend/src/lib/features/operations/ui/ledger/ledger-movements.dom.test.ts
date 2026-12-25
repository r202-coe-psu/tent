// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { SvelteURL } from 'svelte/reactivity';
import { QueryClient, QueryClientProvider } from '@tanstack/svelte-query';
import type { LedgerFilter, LedgerMovementCounts } from '../../domain/ledger-query';
import type { StockLedger } from '../../domain/operations';

const URL_BASE = 'http://localhost/back-office/supply?tab=movements&range=all';

const env = vi.hoisted(() => ({
	url: null as unknown as URL,
	itemsQuery: { data: [] as unknown[], isLoading: false, isError: false }
}));
const repo = vi.hoisted(() => ({
	findLedgerPage: vi.fn(),
	findLedgerBookmark: vi.fn(),
	countLedgerMovements: vi.fn(),
	listSelfPurchasedItemIds: vi.fn(),
	listLedgerByItems: vi.fn(),
	readAppView: vi.fn(),
	listLedgerRefDocs: vi.fn(),
	listLedger: vi.fn()
}));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
const downloadCsv = vi.hoisted(() => vi.fn());

vi.mock('svelte-sonner', () => ({ toast }));
vi.mock('$lib/utils/download-csv', () => ({ downloadCsv }));
vi.mock('$app/state', () => ({
	page: {
		get url() {
			return env.url;
		}
	}
}));
vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
vi.mock('$app/navigation', () => ({
	goto: (path: string) => {
		env.url.search = new URL(path, 'http://localhost').search;
		return Promise.resolve();
	}
}));
vi.mock('$lib/db/shelter', () => ({
	SHELTER_CODE: 'SH004',
	getShelterCode: () => 'SH004',
	getShelterDb: () => 'shelter_sh004'
}));
vi.mock('$lib/features/supply', () => ({ useSupplyItems: () => env.itemsQuery }));
vi.mock('$lib/features/catalog', () => ({
	useItemMasters: () => ({
		data: [{ _id: 'item_master:rice', name: 'ข้าวสาร' }],
		isLoading: false,
		isError: false
	}),
	useUnitsOfMeasure: () => ({ data: [] }),
	formatUnit: (unit: string) => unit
}));
vi.mock('../../application/use-storage-points.svelte', () => ({
	useStoragePoints: () => ({ points: [], isLoading: false, isError: false })
}));
vi.mock('$lib/features/donations', async () => ({
	...(await import('$lib/features/donations/domain/received-search'))
}));
vi.mock('../../data/operations.remote', () => ({
	operationsRepository: () => repo,
	OperationsRemoteRepository: class {}
}));

const LedgerMovements = (await import('./ledger-movements.svelte')).default;
const { operationsKeys } = await import('../../application/queries');

const row = (n: number): StockLedger =>
	({
		_id: `stock_ledger:${n}`,
		type: 'stock_ledger',
		item_id: 'item_master:rice',
		qty: '1',
		unit: 'kg',
		reason: 'receive',
		ref_id: null,
		occurred_at: '2026-12-25T03:00:00.000Z',
		created_by: `ผู้บันทึก${n}`
	}) as unknown as StockLedger;

function ledgerOf(size: number) {
	repo.findLedgerPage.mockImplementation(
		async (_: LedgerFilter, o: { limit: number; bookmark?: string | null }) => {
			const start = Number(o.bookmark ?? 0);
			const rowCount = Math.max(0, Math.min(o.limit, size - start));
			return {
				entries: Array.from({ length: rowCount }, (_v, i) => row(start + i + 1)),
				rowCount,
				bookmark: rowCount ? String(start + rowCount) : null
			};
		}
	);
	repo.findLedgerBookmark.mockImplementation(async (_: LedgerFilter, skip: number) => {
		const rowCount = Math.min(skip, size);
		return { rowCount, bookmark: rowCount ? String(rowCount) : null };
	});
}
const countsOf = (total: number): LedgerMovementCounts => ({
	groups: { in: total, out: 0, adjust: 0, transfer: 0, self_purchased: 0 },
	adjustReasons: {
		expired: 0,
		damaged: 0,
		count_mismatch: 0,
		lost: 0,
		found: 0,
		merge: 0,
		other: 0
	},
	kitchen: 0,
	writtenOff: 0,
	transferOut: 0,
	transferIn: 0,
	donations: 0
});

let app: ReturnType<typeof mount> | undefined;
let client: QueryClient;
const text = () => document.body.textContent ?? '';
const cards = () => document.querySelector('section[aria-label^="สรุป"]')?.textContent;
const button = (name: string) =>
	[...document.querySelectorAll('button')].find(
		(b) => b.getAttribute('aria-label') === name || b.textContent?.trim() === name
	) as HTMLButtonElement | undefined;
/** happy-dom does not apply a disabled fieldset to the buttons inside it. */
const isOff = (b: HTMLButtonElement | undefined) =>
	!b || b.disabled || b.closest('fieldset')?.hasAttribute('disabled') === true;
const until = (check: () => void) =>
	vi.waitFor(() => {
		flushSync();
		check();
	});

function open(query = '') {
	env.url = new SvelteURL(URL_BASE + query);
	client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
	app = mount(QueryClientProvider, {
		target: document.body,
		// A compiled snippet is a function of its anchor, and so is a component.
		props: { client, children: ((anchor: never) => LedgerMovements(anchor, {})) as never }
	});
	flushSync();
}

beforeEach(() => {
	for (const fn of [...Object.values(repo), toast.error, toast.success, downloadCsv]) {
		fn.mockReset();
	}
	env.itemsQuery = { data: [], isLoading: false, isError: false };
	repo.countLedgerMovements.mockResolvedValue(countsOf(120));
	repo.readAppView.mockResolvedValue([]);
	repo.listLedgerRefDocs.mockResolvedValue([]);
	ledgerOf(120);
});
afterEach(async () => {
	if (app) await unmount(app);
	app = undefined;
	client.clear();
	document.body.innerHTML = '';
});

describe('stock movements tab (CR-281 part C)', () => {
	it('shows one page and the total, without reading the whole ledger', async () => {
		open();
		expect(text()).toContain('กำลังโหลดข้อมูล…');
		expect(text()).not.toContain('ไม่พบรายการ');
		await until(() => expect(text()).toContain('แสดง 1–50 จาก 120 รายการ'));
		expect(repo.findLedgerPage).toHaveBeenCalledTimes(1);
		expect(repo.listLedger).not.toHaveBeenCalled();
		expect(repo.listSelfPurchasedItemIds).not.toHaveBeenCalled();
	});

	it('goes to the next page from the bookmark, and turns the pager off meanwhile', async () => {
		open();
		await until(() => expect(text()).toContain('แสดง 1–50'));
		const read = repo.findLedgerPage.getMockImplementation()!;
		let release = () => {};
		const held = new Promise<void>((resolve) => (release = resolve));
		repo.findLedgerPage.mockImplementationOnce(async (...args) => {
			await held;
			return read(...args);
		});
		button('ไปหน้าถัดไป')!.click();
		await until(() => expect(isOff(button('ไปหน้าถัดไป'))).toBe(true));
		expect(text()).toContain('กำลังโหลดข้อมูล…');
		release();
		await until(() => expect(text()).toContain('แสดง 51–100 จาก 120 รายการ'));
		expect(repo.findLedgerBookmark).not.toHaveBeenCalled();
		expect(isOff(button('ไปหน้าถัดไป'))).toBe(false);
	});

	it('looks the bookmark up again after a ledger change, so no row is stepped over', async () => {
		open();
		await until(() => expect(text()).toContain('แสดง 1–50'));
		button('ไปหน้าถัดไป')!.click();
		await until(() => expect(text()).toContain('แสดง 51–100'));
		expect(repo.findLedgerBookmark).not.toHaveBeenCalled();
		await client.invalidateQueries({ queryKey: operationsKeys.ledger() });
		expect(repo.findLedgerBookmark).toHaveBeenCalledExactlyOnceWith(expect.anything(), 50);
	});

	it('shows the last page for a page number past the end', async () => {
		open('&lpage=99');
		await until(() => expect(text()).toContain('แสดง 101–120 จาก 120 รายการ'));
	});

	it('has no total and no page numbers while searching', async () => {
		open('&lq=ข้าว');
		await until(() => expect(text()).toContain('แสดง 1–50'));
		expect(text()).not.toContain('จาก 120');
		expect(isOff(button('ไปหน้าก่อนหน้า'))).toBe(true);
		button('ไปหน้าถัดไป')!.click();
		await until(() => expect(text()).toContain('แสดง 51–100'));
		const { search } = repo.findLedgerPage.mock.lastCall![0] as LedgerFilter;
		expect(search?.itemIds).toEqual(['item_master:rice']);
	});

	it('stays on the page and stops when the next one is empty', async () => {
		ledgerOf(50);
		open('&lq=ข้าว');
		await until(() => expect(text()).toContain('แสดง 1–50'));
		button('ไปหน้าถัดไป')!.click();
		await until(() => expect(isOff(button('ไปหน้าถัดไป'))).toBe(true));
		await until(() => expect(text()).toContain('แสดง 1–50'));
		expect(text()).not.toContain('ไม่พบรายการ');
	});

	it('waits for the donor names before saying anything about results', async () => {
		let answer: (rows: unknown[]) => void = () => {};
		repo.readAppView.mockReturnValue(new Promise((resolve) => (answer = resolve)));
		ledgerOf(0);
		repo.findLedgerBookmark.mockResolvedValue({ rowCount: 1, bookmark: 'b' });
		open('&lq=ป้าแดง');
		await until(() => expect(text()).toContain('กำลังค้นชื่อผู้บริจาค…'));
		expect(text()).not.toContain('ไม่พบรายการ');
		expect(repo.findLedgerPage).not.toHaveBeenCalled();
		answer([{ id: 'donation:old', key: ['ป้าแดง', '2025-01-01'], value: null }]);
		await until(() => expect(text()).toContain('ไม่พบรายการตามตัวกรองที่เลือก'));
		const { search } = repo.findLedgerPage.mock.lastCall![0] as LedgerFilter;
		expect(search?.donationIds).toEqual(['donation:old']);
	});

	it('is an error, not results without the donor, when the name read fails', async () => {
		repo.readAppView.mockRejectedValue(new Error('down'));
		open('&lq=ป้าแดง');
		await until(() => expect(text()).toContain('ค้นชื่อผู้บริจาคไม่สำเร็จ'));
		expect(text()).toContain('โหลดรายการเคลื่อนไหวคลังไม่สำเร็จ');
		expect(repo.findLedgerPage).not.toHaveBeenCalled();
		expect(isOff(button('ส่งออก CSV'))).toBe(true);
		expect(toast.error).toHaveBeenCalled();
	});

	it('is an error when the item names a search needs could not be read', async () => {
		env.itemsQuery = { data: [], isLoading: false, isError: true };
		open('&lq=ข้าว');
		await until(() => expect(text()).toContain('โหลดรายการเคลื่อนไหวคลังไม่สำเร็จ'));
		expect(repo.findLedgerPage).not.toHaveBeenCalled();
	});

	it('says so when more than 2,000 donations match the name', async () => {
		const rows = Array.from({ length: 2001 }, (_, i) => ({ id: `donation:${i}`, key: ['ก', i] }));
		repo.readAppView
			.mockResolvedValueOnce(rows.slice(0, 1000))
			.mockResolvedValueOnce(rows.slice(1000, 2000))
			.mockResolvedValueOnce(rows.slice(2000));
		open('&lq=ก');
		await until(() => expect(text()).toContain('2,000 ใบล่าสุดที่ตรง'));
		await until(() => expect(text()).toContain('แสดง 1–50'));
	});

	it('keeps the list and shows "—" when the summary view is not ready', async () => {
		repo.countLedgerMovements.mockResolvedValue(null);
		open();
		await until(() => expect(text()).toContain('แสดง 1–50'));
		await until(() => expect(cards()?.match(/—/g)).toHaveLength(5));
		expect(text()).not.toMatch(/จาก \d/);
		expect(isOff(button('ไปหน้าถัดไป'))).toBe(false);
		expect(toast.error).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('ยังไม่พร้อม'));
	});

	it('keeps the cards when only the list fails', async () => {
		repo.findLedgerPage.mockRejectedValue(new Error('no_usable_index'));
		open();
		await until(() => expect(text()).toContain('โหลดรายการเคลื่อนไหวคลังไม่สำเร็จ'));
		expect(cards()).toContain('120');
		expect(text()).not.toContain('ไม่พบรายการ');
	});

	it('tells "nothing yet" from "nothing matches"', async () => {
		ledgerOf(0);
		repo.countLedgerMovements.mockResolvedValue(countsOf(0));
		open();
		await until(() => expect(text()).toContain('ยังไม่มีรายการเคลื่อนไหวคลังในระบบ'));
	});

	it('reads the self-purchased summary only when it is opened, and never shows a failure as empty', async () => {
		repo.listSelfPurchasedItemIds.mockResolvedValue(['item_master:rice']);
		repo.listLedgerByItems.mockRejectedValue(new Error('down'));
		open();
		await until(() => expect(text()).toContain('แสดง 1–50'));
		expect(repo.listSelfPurchasedItemIds).not.toHaveBeenCalled();
		(document.querySelector('[data-accordion-trigger]') as HTMLButtonElement).click();
		await until(() => expect(text()).toContain('โหลดสรุปยอดซื้อเองไม่สำเร็จ'));
		expect(repo.listLedgerByItems).toHaveBeenCalledWith(['item_master:rice']);
	});

	it('exports every row of the filter, not just the page', async () => {
		open();
		await until(() => expect(isOff(button('ส่งออก CSV'))).toBe(false));
		button('ส่งออก CSV')!.click();
		await until(() => expect(downloadCsv).toHaveBeenCalledTimes(1));
		const [filename, csv] = downloadCsv.mock.calls[0];
		expect(filename).toBe('stock-movements-all.csv');
		expect(csv.split('\r\n')).toHaveLength(121);
	});

	it('downloads nothing when the export fails on the way', async () => {
		open();
		await until(() => expect(isOff(button('ส่งออก CSV'))).toBe(false));
		repo.findLedgerPage.mockRejectedValue(new Error('down'));
		button('ส่งออก CSV')!.click();
		await until(() => expect(toast.error).toHaveBeenCalled());
		expect(downloadCsv).not.toHaveBeenCalled();
		await until(() => expect(isOff(button('ส่งออก CSV'))).toBe(false));
	});
});
