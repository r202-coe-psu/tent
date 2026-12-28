// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { TransferForbiddenError } from '../domain/operations';
import TransferList from './transfer-list.svelte';

type TransfersState = {
	data?: unknown[];
	error: unknown;
	isError: boolean;
	isLoading: boolean;
	isFetching: boolean;
	refetch: () => void;
	hasNextPage?: boolean;
	isFetchingNextPage?: boolean;
	fetchNextPage?: () => void;
};
const transfers = vi.hoisted(() => ({
	current: {
		data: [],
		error: null,
		isError: false,
		isLoading: false,
		isFetching: false,
		refetch: () => {}
	} as TransfersState
}));
vi.mock('../application/queries', () => {
	const mutation = () => ({ mutateAsync: vi.fn(), isPending: false });
	return {
		// History pages and the pending list read the same fixture rows (#949).
		useTransferHistory: () => ({
			...transfers.current,
			data: transfers.current.data ? { pages: [transfers.current.data] } : undefined
		}),
		usePendingTransfers: () => transfers.current,
		useDispatchTransfer: mutation,
		useReceiveTransfer: mutation,
		useCancelTransfer: mutation,
		useDisputeTransfer: mutation,
		useResumeTransfer: mutation,
		useTransferDestinations: () => ({
			data: [{ code: 'SH002', name: 'ศูนย์พักพิงสำนักงานเทศบาลนครหาดใหญ่' }]
		})
	};
});
vi.mock('$lib/db/shelter', () => ({ getShelterCode: () => 'SH001' }));
// Item names and units (#777) come from catalog and supply queries; none are needed here.
vi.mock('$lib/features/catalog', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/features/catalog')>()),
	useItemMasters: () => ({ data: [] }),
	useUnitsOfMeasure: () => ({ data: [] })
}));
vi.mock('$lib/features/supply', () => ({ useSupplyItems: () => ({ data: [] }) }));
// CR-277 D-4: every registry name, tombstones included — SH009 was hard-deleted.
vi.mock('$lib/features/shelters', () => ({
	useShelterNamesByCode: () => ({ data: { SH002: 'ชื่อจาก registry', SH009: 'ศูนย์ที่ลบถาวร' } })
}));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

let instance: ReturnType<typeof mount> | null = null;

async function render(state: Partial<TransfersState>) {
	transfers.current = {
		data: [],
		error: null,
		isError: false,
		isLoading: false,
		isFetching: false,
		refetch: vi.fn(),
		...state
	};
	instance = mount(TransferList, { target: document.body, props: {} });
	flushSync();
	await tick();
	flushSync();
}

const text = () => document.body.textContent?.replace(/\s+/g, ' ') ?? '';

afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

describe('transfer list states (#571)', () => {
	it('says the account may not read transfers when the API refuses it', async () => {
		await render({ data: undefined, isError: true, error: new TransferForbiddenError() });

		expect(document.body.querySelector('[role="alert"]')?.textContent).toContain(
			'บัญชีนี้ไม่มีสิทธิ์ดูรายการโอนย้ายของศูนย์นี้'
		);
		expect(text()).not.toContain('ยังไม่มีรายการโอนย้าย');
		expect(text()).not.toContain('ไม่มีรายการรอตรวจรับ');
	});

	it('says the list failed to load, with a retry, for any other error', async () => {
		const refetch = vi.fn();
		await render({
			data: undefined,
			isError: true,
			error: new Error('Failed to list transfers'),
			refetch
		});

		expect(text()).toContain('โหลดรายการโอนย้ายไม่สำเร็จ');
		expect(text()).not.toContain('ยังไม่มีรายการโอนย้าย');
		const retry = [...document.body.querySelectorAll('button')].find((b) =>
			b.textContent?.includes('ลองใหม่')
		) as HTMLButtonElement;
		retry.click();
		expect(refetch).toHaveBeenCalled();
	});

	it('keeps a loaded list when only a background refetch fails', async () => {
		await render({ data: [], isError: true, error: new Error('Service Unavailable') });

		expect(document.body.querySelector('[role="alert"]')).toBeNull();
		expect(text()).toContain('ไม่มีรายการรอตรวจรับ');
		expect(text()).toContain('ยังไม่มีรายการโอนย้าย');
	});

	it('still says no permission when a refusal comes after a loaded list', async () => {
		await render({ data: [], isError: true, error: new TransferForbiddenError() });

		expect(document.body.querySelector('[role="alert"]')?.textContent).toContain(
			'บัญชีนี้ไม่มีสิทธิ์ดูรายการโอนย้ายของศูนย์นี้'
		);
	});

	it('disables the retry while it is loading again', async () => {
		await render({
			data: undefined,
			isError: true,
			isFetching: true,
			error: new Error('Failed to list transfers')
		});

		const retry = [...document.body.querySelectorAll('button')].find((b) =>
			b.textContent?.includes('กำลังโหลด…')
		) as HTMLButtonElement | undefined;
		expect(retry?.disabled).toBe(true);
	});

	it('still shows the empty state when the list loaded and is empty', async () => {
		await render({ data: [] });

		expect(text()).toContain('ยังไม่มีรายการโอนย้าย');
		expect(document.body.querySelector('[role="alert"]')).toBeNull();
	});
});

describe('transfer route', () => {
	it('names the other shelter and calls the own one "ศูนย์นี้"', async () => {
		await render({
			data: [
				{
					_id: 'stock_transfer:01',
					type: 'stock_transfer',
					schema_v: 2,
					shelter_code: 'SH001',
					created_at: '2026-08-22T05:00:00.000Z',
					updated_at: '2026-08-22T05:00:00.000Z',
					created_by: 'Staff A',
					from_shelter: 'SH001',
					to_shelter: 'SH002',
					items: [{ item_id: 'item:rice', qty: '100', unit: 'kg' }],
					status: 'requested',
					timeline: { requested: { at: '2026-08-22T05:00:00.000Z', by: 'Staff A' } }
				}
			]
		});

		const row = document.body.querySelector('tbody tr');
		expect(row?.textContent).toContain('ศูนย์นี้ → ศูนย์พักพิงสำนักงานเทศบาลนครหาดใหญ่');
		expect(row?.textContent).toContain('SH001 → SH002');
	});

	it('names a hard-deleted shelter from its tombstone (CR-277 FR-15, D-4)', async () => {
		await render({
			data: [
				{
					_id: 'stock_transfer:02',
					type: 'stock_transfer',
					schema_v: 2,
					shelter_code: 'SH001',
					created_at: '2026-08-22T05:00:00.000Z',
					updated_at: '2026-08-22T05:00:00.000Z',
					created_by: 'Staff A',
					from_shelter: 'SH009',
					to_shelter: 'SH001',
					items: [{ item_id: 'item:rice', qty: '100', unit: 'kg' }],
					status: 'requested',
					timeline: { requested: { at: '2026-08-22T05:00:00.000Z', by: 'Staff A' } }
				}
			]
		});

		const row = document.body.querySelector('tbody tr');
		expect(row?.textContent).toContain('ศูนย์ที่ลบถาวร → ศูนย์นี้');
	});
});

describe('transfer history paging (#949)', () => {
	const loadMore = () =>
		[...document.body.querySelectorAll('button')].find((b) =>
			b.textContent?.includes('โหลดเพิ่ม')
		) as HTMLButtonElement | undefined;
	const row = {
		_id: 'stock_transfer:01',
		type: 'stock_transfer',
		from_shelter: 'SH001',
		to_shelter: 'SH002',
		items: [],
		status: 'received'
	};

	it('offers โหลดเพิ่ม while older transfers remain, and fetches the next page', async () => {
		const fetchNextPage = vi.fn();
		await render({ data: [row], hasNextPage: true, fetchNextPage });

		loadMore()?.click();

		expect(fetchNextPage).toHaveBeenCalled();
	});

	it('hides โหลดเพิ่ม once the last page is loaded', async () => {
		await render({ data: [row], hasNextPage: false });

		expect(loadMore()).toBeUndefined();
	});

	it('shows a row once when a new transfer pushed it onto the next page too', async () => {
		// Neither end is this shelter, so the mocked pending cards (same fixture) stay empty.
		const first = { ...row, from_shelter: 'SH002', to_shelter: 'SH003' };
		const second = { ...first, _id: 'stock_transfer:02' };
		await render({ data: [first, second, second] });

		expect(document.body.querySelectorAll('tbody tr')).toHaveLength(2);
	});
});
