// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';

const ok = <T>(data: T) => ({
	data,
	isSuccess: true,
	isPending: false,
	isLoading: false,
	isError: false
});

const pending = {
	data: undefined,
	isSuccess: false,
	isPending: true,
	isLoading: true,
	isError: false
};
/** Waiting for another query: never runs, so it is pending but not loading. */
const waiting = { ...pending, isLoading: false };
const failed = { ...pending, isPending: false, isLoading: false, isError: true };

const oneTime = (_id: string, name: string, shelter_code?: string) => ({
	_id,
	name,
	base_unit: 'piece',
	distribution_type: 'one_time',
	qty_per_person: 1,
	...(shelter_code ? { shelter_code } : {})
});

const central = oneTime('item_master:net', 'มุ้งกลาง');
const local = oneTime('item_master:local-tent', 'เต็นท์ของศูนย์', 'SH001');

const useItemMasters = vi.fn((shelterCode: () => string | null = () => null) =>
	ok(shelterCode() === 'SH001' ? [central, local] : [central])
);

vi.mock('$lib/features/catalog', () => ({
	useItemMasters: (...args: Parameters<typeof useItemMasters>) => useItemMasters(...args),
	useItemCategories: () => ok([]),
	useUnitsOfMeasure: () => ok([]),
	formatUnit: (unit: string) => unit
}));
const peopleHere = {
	evacuees: 10,
	staff: 1,
	volunteers: 1,
	total: 12,
	volunteersHere: [{ id: 'volunteer:v', userName: 'linked' }],
	staffNames: ['nurse']
};
const queries = {
	ledger: ok([]) as unknown,
	handedOut: ok(new Map()) as unknown,
	recipients: ok([]) as unknown,
	people: ok(peopleHere) as unknown,
	evacueeIds: ok(['evacuee:a', 'evacuee:b']) as unknown
};
const allReady = { ...queries };
const useItemRecipientsAmong = vi.fn();
const toastError = vi.fn();

vi.mock('$lib/features/operations', () => ({
	useLedgerByItems: () => queries.ledger,
	useLotReservationClaims: () => ok([]),
	projectStockLotBalances: () => []
}));
vi.mock('$lib/features/distribution', () => ({
	useItemDistributionTotals: () => queries.handedOut,
	useItemRecipientsAmong: (...args: unknown[]) => {
		useItemRecipientsAmong(...args);
		return queries.recipients;
	}
}));
vi.mock('../application/shelter-people-queries', () => ({
	useShelterPeopleCounts: () => queries.people,
	useInShelterEvacueeIds: () => queries.evacueeIds
}));
vi.mock('svelte-sonner', () => ({ toast: { error: (...args: unknown[]) => toastError(...args) } }));
vi.mock('$lib/states/i18n.svelte', () => ({ langState: { current: 'th' } }));
vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));

import OneTimeDemandTab from './one-time-demand-tab.svelte';

let component: ReturnType<typeof mount> | undefined;

afterEach(() => {
	if (component) unmount(component);
	component = undefined;
	document.body.innerHTML = '';
	useItemMasters.mockClear();
	useItemRecipientsAmong.mockClear();
	toastError.mockClear();
	Object.assign(queries, allReady);
});

async function render(shelterCode: string) {
	const target = document.createElement('div');
	document.body.appendChild(target);
	component = mount(OneTimeDemandTab, { target, props: { shelterCode } });
	flushSync();
	await tick();
	return target.textContent ?? '';
}

describe('OneTimeDemandTab item scope', () => {
	it("lists the shelter's own one-time items next to the central ones", async () => {
		const text = await render('SH001');
		expect(text).toContain('มุ้งกลาง');
		expect(text).toContain('เต็นท์ของศูนย์');
		expect(useItemMasters.mock.calls.every(([getter]) => getter?.() === 'SH001')).toBe(true);
	});
});

const ALERT = 'โหลดข้อมูลของแจกครั้งเดียวไม่สำเร็จ';
const peopleCard = () =>
	document.querySelector('[aria-label="สรุปความพร้อมแจกจ่าย"] > div')?.textContent ?? '';

describe('OneTimeDemandTab numbers', () => {
	it('asks only for people who are in the shelter, with the staff id of a volunteer', async () => {
		await render('SH001');
		const [items, people, enabled] = useItemRecipientsAmong.mock.calls[0];
		expect(items()).toEqual(['item_master:net', 'item_master:local-tent']);
		expect(people()).toEqual([
			'evacuee:a',
			'evacuee:b',
			'volunteer:v',
			'user:linked',
			'user:nurse'
		]);
		expect(enabled()).toBe(true);
	});

	it('takes the handed-out total off what was sent to the counter, and counts one person once', async () => {
		queries.ledger = ok([
			{
				item_id: 'item_master:net',
				reason: 'distribute',
				qty: '-10',
				ref_id: 'requisition_ticket:1'
			}
		]);
		queries.handedOut = ok(new Map([['item_master:net', '2.5']]));
		queries.recipients = ok(
			['evacuee:a', 'volunteer:v', 'user:linked'].map((recipient_id) => ({
				item_id: 'item_master:net',
				recipient_id
			}))
		);
		await render('SH001');
		const row = [...document.querySelectorAll('tbody tr')].find((tr) =>
			tr.textContent?.includes('มุ้งกลาง')
		)!;
		const cells = [...row.querySelectorAll('td')].map((td) =>
			td.textContent?.replace(/\s+/g, ' ').trim()
		);
		expect(cells[1]).toMatch(/^2\b/);
		expect(cells[2]).toBe('10 piece');
		expect(cells[3]).toContain('+7.5 piece อยู่ที่จุดแจก');
	});
});

describe('OneTimeDemandTab while loading and after a failure', () => {
	it('shows loading, not 0 people, while the people are being counted', async () => {
		queries.people = pending;
		queries.recipients = waiting;
		const text = await render('SH001');
		expect(text).toContain('กำลังโหลดข้อมูล');
		expect(peopleCard()).toContain('กำลังโหลดจำนวนคน');
		expect(peopleCard()).not.toMatch(/\d/);
		expect(useItemRecipientsAmong.mock.calls[0][2]()).toBe(false);
	});

	it.each(['handedOut', 'recipients', 'evacueeIds', 'people'] as const)(
		'shows the error, not 0 or endless loading, when reading %s fails',
		async (name) => {
			if (name !== 'handedOut') queries.recipients = waiting;
			queries[name] = failed;
			const text = await render('SH001');
			expect(document.querySelector('[role="alert"]')?.textContent).toContain(ALERT);
			expect(text).not.toContain('กำลังโหลดข้อมูล');
			expect(document.querySelector('table')).toBeNull();
			expect(toastError).toHaveBeenCalledTimes(1);
			expect(toastError.mock.calls[0][0]).toContain(ALERT);
			if (name === 'people') {
				expect(peopleCard()).toContain('โหลดจำนวนคนไม่สำเร็จ');
				expect(peopleCard()).not.toMatch(/\d/);
			}
		}
	);
});
