// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, unmount } from 'svelte';
import { createQuery } from '@tanstack/svelte-query';

/**
 * The tab against a real QueryClient. TanStack only reports the result fields a component has read,
 * so a field the tab skips on the first render can stay at its old value for good; mocked query
 * results cannot show that.
 */
const NET = 'item_master:net';
const answers = {
	items: [
		{ _id: NET, name: 'มุ้ง', base_unit: 'ผืน', distribution_type: 'one_time', qty_per_person: 1 }
	],
	ledger: [{ item_id: NET, reason: 'distribute', qty: '-10', ref_id: 'requisition_ticket:1' }],
	reservations: [],
	handedOut: new Map([[NET, '4']]),
	people: {
		evacuees: 2,
		staff: 0,
		volunteers: 0,
		total: 2,
		volunteersHere: [],
		staffNames: []
	},
	evacueeIds: ['evacuee:a', 'evacuee:b'],
	recipients: [{ item_id: NET, recipient_id: 'evacuee:a' }]
};
type Name = keyof typeof answers;
let slowest: Name | null = null;
let failing: Name | null = null;

/** Answers after 20 ms, or after 60 ms when it is the slowest one. */
const useAnswer = (name: Name, enabled: () => boolean = () => true) =>
	createQuery(() => ({
		queryKey: [name],
		enabled: enabled(),
		queryFn: async () => {
			await new Promise((done) => setTimeout(done, name === slowest ? 60 : 20));
			if (name === failing) throw new Error(name);
			return answers[name] as never;
		}
	}));

vi.mock('$lib/features/catalog', () => ({
	useItemMasters: () => useAnswer('items'),
	useItemCategories: () => ({ data: [] }),
	useUnitsOfMeasure: () => ({ data: [] }),
	formatUnit: (unit: string) => unit
}));
vi.mock('$lib/features/operations', () => ({
	useLedgerByItems: (_ids: unknown, enabled: () => boolean) => useAnswer('ledger', enabled),
	useLotReservationClaims: () => useAnswer('reservations'),
	projectStockLotBalances: () => []
}));
vi.mock('$lib/features/distribution', () => ({
	useItemDistributionTotals: (_ids: unknown, enabled: () => boolean) =>
		useAnswer('handedOut', enabled),
	useItemRecipientsAmong: (_ids: unknown, _people: unknown, enabled: () => boolean) =>
		useAnswer('recipients', enabled)
}));
vi.mock('../application/shelter-people-queries', () => ({
	useShelterPeopleCounts: () => useAnswer('people'),
	useInShelterEvacueeIds: () => useAnswer('evacueeIds')
}));
vi.mock('$lib/states/i18n.svelte', () => ({ langState: { current: 'th' } }));
vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
vi.mock('svelte-sonner', () => ({ toast: { error: vi.fn() } }));

import QueryHost from '$lib/testing/query-host.svelte';
import OneTimeDemandTab from './one-time-demand-tab.svelte';

let component: ReturnType<typeof mount> | undefined;
afterEach(() => {
	if (component) unmount(component);
	component = undefined;
	document.body.innerHTML = '';
	slowest = null;
	failing = null;
});

function render() {
	component = mount(QueryHost, {
		target: document.body,
		props: { component: OneTimeDemandTab, props: { shelterCode: 'SH001' } }
	});
}
/** Generous: the first mount is slow on a busy machine. */
const PATIENT = { timeout: 5000 };
const names = Object.keys(answers) as Name[];

describe('OneTimeDemandTab with answers arriving in any order', () => {
	it.each(names)('shows the numbers when %s answers last', async (name) => {
		slowest = name;
		render();
		await vi.waitFor(() => expect(document.querySelector('tbody tr')).not.toBeNull(), PATIENT);
		const cells = [...document.querySelectorAll('tbody td')].map((td) =>
			td.textContent?.replace(/\s+/g, ' ').trim()
		);
		expect(cells[1]).toMatch(/^1\b/);
		expect(cells[3]).toContain('+6 ผืน อยู่ที่จุดแจก');
	});

	it.each(names)('shows the error, not endless loading, when %s fails', async (name) => {
		failing = name;
		render();
		await vi.waitFor(
			() => expect(document.querySelector('[role="alert"]')).not.toBeNull(),
			PATIENT
		);
		expect(document.querySelector('[role="status"]')).toBeNull();
		expect(document.querySelector('tbody')).toBeNull();
	});
});
