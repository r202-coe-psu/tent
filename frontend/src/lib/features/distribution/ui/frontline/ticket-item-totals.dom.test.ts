// @vitest-environment happy-dom
// CR-281 part A: the handed-out totals come from a view, and nothing can be confirmed while they
// are unknown or out of date — staff would hand out more than the ticket allows. Real query client
// and hooks, so the window between a handout and its re-read is the real one.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { QueryClient, QueryClientProvider } from '@tanstack/svelte-query';
import type { RequisitionTicket } from '../../domain/food-supplies';

const repo = vi.hoisted(() => ({ sumTicketItems: vi.fn(), list: vi.fn() }));
const record = vi.hoisted(() => ({ food: vi.fn(), supplies: vi.fn(), household: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));

vi.mock('svelte-sonner', () => ({ toast }));
vi.mock('../common/RecipientSearchPicker.svelte', async () => ({
	default: (await import('./__fixtures__/recipient-picker-stub.svelte')).default
}));
vi.mock('./InFlightTopUpDialog.svelte', () => ({ default: () => {} }));
vi.mock('../../application/food-supplies/auth', () => ({
	canPerformFrontlineDistribution: () => true
}));
vi.mock('../../application/query/shared', async (importOriginal) => ({
	...(await importOriginal<typeof import('../../application/query/shared')>()),
	resolveShelterCode: (code?: string) => code ?? 'SH001',
	resolveAuthenticatedAuthorContext: () => ({ shelterCode: 'SH001', createdBy: 'desk', roles: [] })
}));
vi.mock('../../application/query/repositories', () => ({
	distributionLogRepository: () => repo
}));
vi.mock('../../application/food-supplies/distribution-workflow', () => ({
	recordFoodDistribution: record.food,
	recordSuppliesDistribution: record.supplies
}));
vi.mock('../../application/food-supplies/household-meal-pickup-workflow', () => ({
	recordHouseholdMealPickup: record.household
}));
vi.mock('../../application/food-supplies/lot-expiry', () => ({
	resolveDispatchedLotExpiry: async () => null
}));

const ok = (data: unknown) => ({
	data,
	isPending: false,
	isError: false,
	isFetching: false,
	refetch: vi.fn()
});
/** Set to make the evacuee's allergy require an override reason. */
const medical = vi.hoisted(() => ({ allergies: [] as string[] }));
vi.mock('$lib/features/catalog', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/features/catalog')>()),
	useItemMasters: () => ok([])
}));
vi.mock('$lib/features/master-data', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/features/master-data')>()),
	useMasterData: () => ok({ items: [] })
}));
vi.mock('$lib/features/people', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/features/people')>()),
	useMedicalByEvacuee: () => ok({ allergies: medical.allergies }),
	peopleRepository: () => ({ getMedicalByEvacuee: async () => null }),
	useHousehold: () => ok({ label: 'บางค้างพลู' }),
	useHouseholdMembers: () =>
		ok([
			{
				_id: 'evacuee:01JC8ZQ4V6M2N5R7T9XBDEFGH0',
				first_name: 'สุนิตา',
				last_name: 'บางค้างพลู',
				current_stay: { status: 'active' }
			}
		])
}));

import { invalidateDistributionLogs } from '../../application/queries';
import FoodDistributionCard from './FoodDistributionCard.svelte';
import SuppliesDistributionCard from './SuppliesDistributionCard.svelte';

const ticketOf = (type: 'food' | 'supplies') =>
	({
		_id: `requisition_ticket:01J0000000000000000000000${type === 'food' ? 'A' : 'B'}`,
		type: 'requisition_ticket',
		ticket_no: `TKT-${type}`,
		requisition_type: type,
		meal: type === 'food' ? 'lunch' : undefined,
		destination_location: 'point:a',
		status: 'DISTRIBUTING',
		items: [
			{
				item_id: 'item:rice',
				item_name: 'ข้าวกล่อง',
				type_class: 'CONSUMABLE',
				returnable: false,
				requested_qty: '10',
				allocated_qty: '10'
			}
		]
	}) as unknown as RequisitionTicket;

let app: ReturnType<typeof mount> | undefined;
let client: QueryClient;

const text = () => document.body.textContent ?? '';
const buttonOf = (pattern: RegExp) =>
	[...document.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
		pattern.test((b.textContent ?? '').trim())
	);
const until = (check: () => void) =>
	vi.waitFor(() => {
		flushSync();
		check();
	});
/** Clicks even a disabled button's handler path: `disabled` alone must not be the only guard. */
function force(button: HTMLButtonElement) {
	button.disabled = false;
	button.click();
	button.disabled = true;
}
function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (error: Error) => void;
	const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)));
	return { promise, resolve, reject };
}

const PATHS = [
	{
		name: 'food card',
		type: 'food' as const,
		Card: FoodDistributionCard,
		pick: 'pick-outside',
		confirm: /^ยืนยันแจก ข้าวกล่อง/,
		write: record.food
	},
	{
		name: 'supplies card',
		type: 'supplies' as const,
		Card: SuppliesDistributionCard,
		pick: 'pick-outside',
		confirm: /ยืนยันบันทึกแจกจ่ายพัสดุ/,
		write: record.supplies
	},
	{
		name: 'household pickup',
		type: 'food' as const,
		Card: FoodDistributionCard,
		pick: 'pick-evacuee',
		confirm: /^ยืนยันแจก ข้าวกล่อง ให้ 1 คน/,
		write: record.household
	}
];

function open({ Card, type, pick }: Pick<(typeof PATHS)[number], 'Card' | 'type' | 'pick'>) {
	client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
	const render = Card as unknown as (anchor: never, props: object) => void;
	app = mount(QueryClientProvider, {
		target: document.body,
		props: {
			client,
			children: ((anchor: never) =>
				render(anchor, { ticket: ticketOf(type), shelterCode: 'SH001' })) as never
		}
	});
	flushSync();
	document.querySelector<HTMLButtonElement>(`[data-testid="${pick}"]`)!.click();
	flushSync();
}

beforeEach(() => {
	medical.allergies = [];
	repo.sumTicketItems.mockReset().mockResolvedValue({ 'item:rice': '4' });
	repo.list.mockReset().mockResolvedValue([]);
	record.food.mockReset().mockResolvedValue({});
	record.supplies.mockReset().mockResolvedValue({});
	record.household
		.mockReset()
		.mockResolvedValue([{ evacuee_id: 'evacuee:01JC8ZQ4V6M2N5R7T9XBDEFGH0', ok: true }]);
	toast.error.mockReset();
});
afterEach(async () => {
	if (app) await unmount(app);
	app = undefined;
	client.clear();
	document.body.innerHTML = '';
});

describe.each(PATHS)('$name', (path) => {
	const { confirm, write } = path;

	it('shows the totals of the view and confirms, without listing the logs of the ticket', async () => {
		open(path);
		await until(() => expect(buttonOf(confirm)!.disabled).toBe(false));
		expect(text()).toContain('เหลือ 6');
		expect(text()).toMatch(/แล้ว:\s*4/);
		expect(repo.sumTicketItems).toHaveBeenCalledExactlyOnceWith(ticketOf(path.type)._id);
		expect(repo.list.mock.calls.filter(([filter]) => filter?.ticket_id)).toEqual([]);
		buttonOf(confirm)!.click();
		await until(() => expect(write).toHaveBeenCalledTimes(1));
	});

	it('reads an item without a row as nothing handed out', async () => {
		repo.sumTicketItems.mockResolvedValue({});
		open(path);
		await until(() => expect(text()).toContain('เหลือ 10'));
		await until(() => expect(buttonOf(confirm)!.disabled).toBe(false));
	});

	it('cannot confirm while the totals load, and does not show them as 0', async () => {
		const read = deferred<object>();
		repo.sumTicketItems.mockReturnValue(read.promise);
		open(path);
		await until(() => expect(buttonOf(confirm)).toBeDefined());
		// Long enough for every other check of the card to settle.
		await new Promise((done) => setTimeout(done, 50));
		flushSync();
		expect(text()).toContain('กำลังโหลดยอด');
		expect(text()).not.toMatch(/เหลือ \d|แล้ว:\s*\d|เกินยอดคงเหลือ/);
		expect(buttonOf(confirm)!.disabled).toBe(true);
		force(buttonOf(confirm)!);
		await new Promise((done) => setTimeout(done, 20));
		expect(write).not.toHaveBeenCalled();
		read.resolve({ 'item:rice': '4' });
		await until(() => expect(buttonOf(confirm)!.disabled).toBe(false));
	});

	it('cannot confirm when the totals failed; a retry brings them back', async () => {
		repo.sumTicketItems.mockRejectedValueOnce(new Error('missing_named_view'));
		open(path);
		await until(() => expect(text()).toContain('โหลดยอดแจกของตั๋วไม่สำเร็จ'));
		await new Promise((done) => setTimeout(done, 50));
		flushSync();
		expect(toast.error).toHaveBeenCalled();
		expect(text()).toContain('ไม่ทราบยอด');
		expect(text()).not.toMatch(/เหลือ \d|แล้ว:\s*\d|เกินยอดคงเหลือ/);
		expect(buttonOf(confirm)!.disabled).toBe(true);
		force(buttonOf(confirm)!);
		await new Promise((done) => setTimeout(done, 20));
		expect(write).not.toHaveBeenCalled();
		buttonOf(/^ลองใหม่/)!.click();
		await until(() => expect(buttonOf(confirm)!.disabled).toBe(false));
		expect(text()).toContain('เหลือ 6');
	});

	it('waits for the totals to be read again after a handout before another one', async () => {
		open(path);
		await until(() => expect(buttonOf(confirm)!.disabled).toBe(false));
		const reread = deferred<object>();
		repo.sumTicketItems.mockReturnValue(reread.promise);
		buttonOf(confirm)!.click();
		await until(() => expect(repo.sumTicketItems).toHaveBeenCalledTimes(2));
		await until(() => expect(toast.success).toHaveBeenCalled());
		await until(() => expect(buttonOf(/กำลังบันทึก/)).toBeUndefined());
		expect(text()).toContain('เหลือ 6');
		expect(buttonOf(confirm)!.disabled).toBe(true);
		force(buttonOf(confirm)!);
		await new Promise((done) => setTimeout(done, 20));
		expect(write).toHaveBeenCalledTimes(1);
		reread.resolve({ 'item:rice': '5' });
		await until(() => expect(text()).toContain('เหลือ 5'));
		await until(() => expect(buttonOf(confirm)!.disabled).toBe(false));
	});

	it('cannot confirm on the old totals when reading them again failed', async () => {
		open(path);
		await until(() => expect(buttonOf(confirm)!.disabled).toBe(false));
		repo.sumTicketItems.mockRejectedValue(new Error('down'));
		invalidateDistributionLogs(client, 'SH001');
		await until(() => expect(text()).toContain('โหลดยอดแจกของตั๋วไม่สำเร็จ'));
		expect(text()).not.toMatch(/เหลือ \d/);
		expect(buttonOf(confirm)!.disabled).toBe(true);
		force(buttonOf(confirm)!);
		await new Promise((done) => setTimeout(done, 20));
		expect(write).not.toHaveBeenCalled();
	});

	it('cannot confirm once the ticket has nothing left', async () => {
		repo.sumTicketItems.mockResolvedValue({ 'item:rice': '10' });
		open(path);
		await until(() => expect(text()).toContain('หมดแล้ว'));
		expect(buttonOf(confirm)!.disabled).toBe(true);
	});
});

describe('override dialog', () => {
	it('does not confirm on totals that are being read again, and keeps the reason', async () => {
		medical.allergies = ['ถั่ว'];
		open({ ...PATHS[0], pick: 'pick-solo-evacuee' });
		await until(() => expect(buttonOf(PATHS[0].confirm)!.disabled).toBe(false));
		buttonOf(PATHS[0].confirm)!.click();
		await until(() => expect(document.querySelector('textarea')).not.toBeNull());
		const reason = document.querySelector('textarea')!;
		reason.value = 'แพทย์อนุญาต';
		reason.dispatchEvent(new Event('input', { bubbles: true }));
		document.querySelector<HTMLElement>('[role="alertdialog"] [role="checkbox"]')!.click();
		flushSync();

		const reread = deferred<object>();
		repo.sumTicketItems.mockReturnValue(reread.promise);
		invalidateDistributionLogs(client, 'SH001');
		const submit = () =>
			[...document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')].at(-1)!;
		submit().click();
		await until(() => expect(toast.error).toHaveBeenCalled());
		expect(record.food).not.toHaveBeenCalled();
		expect(document.querySelector('textarea')?.value).toBe('แพทย์อนุญาต');

		reread.resolve({ 'item:rice': '5' });
		await until(() => expect(text()).toContain('เหลือ 5'));
		submit().click();
		await until(() => expect(record.food).toHaveBeenCalledTimes(1));
		expect(record.food.mock.calls[0][1]).toMatchObject({
			is_override: true,
			override_reason: 'แพทย์อนุญาต'
		});
	});
});
