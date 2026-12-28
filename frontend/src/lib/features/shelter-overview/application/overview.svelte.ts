import { formatUnit } from '$lib/features/catalog';
import { buildStockStatusRows, projectStock } from '$lib/features/operations';
import { donationSlip, incomingDonations, type NamedPoint } from '../domain/donations';
import { incidentOverview } from '../domain/incidents';
import { mealCard } from '../domain/meal-card';
import { occupancyCard } from '../domain/occupancy-card';
import { shiftStaffing, volunteerCard } from '../domain/shift-staffing';
import { incomingByItem, stockStatusGroups } from '../domain/stock-status';
import {
	donationTodo,
	kitchenTodo,
	peopleTodo,
	shiftTodo,
	ticketTodo,
	type TodoArea,
	type TodoAreaKey
} from '../domain/todo';
import { listDonationPoints } from '$lib/features/shelters';
import { donationActionRef, type PendingDonationRow } from '$lib/features/donations';
import { bangkokDay } from '../domain/thresholds';
import { useOverviewQueries } from './queries';

/** One section of the page. It fails or loads on its own, never as a 0 (FR-MCR-72). */
export type SectionState<T> =
	{ status: 'loading' } | { status: 'error'; retry: () => void } | { status: 'ready'; data: T };

interface QueryLike<T> {
	data: T | undefined;
	isError: boolean;
	refetch: () => unknown;
}

/**
 * Combine the queries one section needs. Data already on screen stays when a later refresh fails;
 * `refreshFailed` then warns that it may be old.
 */
function section<Q extends Record<string, QueryLike<unknown>>, T>(
	queries: Q,
	derive: (data: { [K in keyof Q]: NonNullable<Q[K]['data']> | Extract<Q[K]['data'], null> }) => T
): SectionState<T> {
	// Read `data` and `isError` of every query now: svelte-query only notifies for props it saw read.
	const states = Object.entries(queries).map(([key, query]) => ({
		key,
		query,
		data: query.data,
		failed: query.isError && query.data === undefined
	}));
	const failed = states.filter((state) => state.failed);
	if (failed.length > 0) {
		return { status: 'error', retry: () => failed.forEach(({ query }) => void query.refetch()) };
	}
	if (states.some((state) => state.data === undefined)) return { status: 'loading' };
	return {
		status: 'ready',
		data: derive(Object.fromEntries(states.map(({ key, data }) => [key, data])) as never)
	};
}

const CLOCK_MS = 60_000;

export function useShelterOverview(input: {
	shelterCode: () => string;
	withIncomingStock: () => boolean;
}) {
	let now = $state(Date.now());
	$effect(() => {
		const timer = setInterval(() => (now = Date.now()), CLOCK_MS);
		return () => clearInterval(timer);
	});
	const today = $derived(bangkokDay(now));

	const q = useOverviewQueries({ ...input, now: () => now });

	const people = $derived(
		section({ occupancy: q.occupancy, shelter: q.shelter }, ({ occupancy, shelter }) =>
			occupancyCard(occupancy, shelter?.capacity)
		)
	);

	const kitchenDocs = $derived(
		section(
			{
				sessions: q.mealSessions,
				plans: q.mealPlans,
				services: q.mealServices,
				receipts: q.mealReceipts
			},
			(docs) => docs
		)
	);
	const meal = $derived(mapReady(kitchenDocs, (docs) => mealCard({ ...docs, today })));

	const staffing = $derived(
		section({ jobs: q.jobs, assignments: q.assignments }, ({ jobs, assignments }) =>
			shiftStaffing(jobs, assignments)
		)
	);
	const volunteers = $derived(mapReady(staffing, (shifts) => volunteerCard(shifts, today, now)));

	// Without the people count the reorder threshold cannot be worked out. Expired and empty items
	// are still right, so the section stays and says what may be missing.
	const peopleCount = $derived(q.occupancy.data?.in_shelter);
	const peopleCountFailed = $derived(q.occupancy.isError && peopleCount === undefined);
	// Apart from the clock: replaying a long ledger is slow, and only a new ledger changes it.
	const projection = $derived(q.ledger.data && projectStock(q.ledger.data));
	const stock = $derived.by(() => {
		const state = section(
			{
				stock: { data: projection, isError: q.ledger.isError, refetch: () => q.ledger.refetch() },
				supplyItems: q.supplyItems,
				itemMasters: q.itemMasters,
				categories: q.itemCategories,
				overrides: q.thresholdOverrides
			},
			({ categories, ...docs }) =>
				stockStatusGroups(
					buildStockStatusRows({ ...docs, occupancy: peopleCount ?? 0, now }),
					categories
				)
		);
		const waiting = state.status === 'ready' && peopleCount === undefined && !peopleCountFailed;
		return waiting ? ({ status: 'loading' } as const) : state;
	});

	const points = $derived<NamedPoint[]>(
		listDonationPoints(q.shelter.data).map((point) => ({ id: point.id, name: point.name.trim() }))
	);
	const donations = $derived(
		section({ rows: q.donations, shelter: q.shelter }, ({ rows }) =>
			incomingDonations(rows, { shelterCode: input.shelterCode(), points, now })
		)
	);

	const itemName = (id: string) => q.itemMasters.data?.find((item) => item._id === id)?.name;

	const todo = $derived<{ key: TodoAreaKey; name: string; state: SectionState<TodoArea> }[]>([
		{
			key: 'donations',
			name: 'ของบริจาค',
			state: section({ rows: q.donations }, ({ rows }) =>
				donationTodo(rows, { shelterCode: input.shelterCode(), now, itemName })
			)
		},
		{
			key: 'tickets',
			name: 'คลัง / ตั๋วเบิก',
			state: section({ tickets: q.tickets }, ({ tickets }) =>
				ticketTodo(tickets, now, q.mealPlans.data)
			)
		},
		{
			key: 'people',
			name: 'ผู้พักพิง',
			state: section(
				{ referrals: q.referrals, occupancy: q.occupancy },
				({ referrals, occupancy }) =>
					peopleTodo(referrals, occupancy, {
						shelterCode: input.shelterCode(),
						now,
						// Only a label: until the names load, or if they cannot, the code stands in.
						shelterNames: q.shelterNames.data
					})
			)
		},
		{ key: 'shifts', name: 'กะงาน', state: mapReady(staffing, (s) => shiftTodo(s, now)) },
		{ key: 'kitchen', name: 'ครัว', state: mapReady(kitchenDocs, (d) => kitchenTodo(d, now)) }
	]);

	const incidents = $derived(
		section({ incidents: q.incidents }, ({ incidents }) =>
			incidentOverview(incidents, q.shelterStaff.data)
		)
	);

	/** Incoming quantity by item, for the stock popup. */
	const incomingStock = $derived(
		section({ incoming: q.incomingStock }, ({ incoming }) => incomingByItem(incoming))
	);

	/** Something on screen is old: a query that had loaded failed to refresh (FR-MCR-73). */
	const refreshFailed = $derived(
		Object.values(q).some((query) => query.isError && query.data !== undefined)
	);

	return {
		get now() {
			return now;
		},
		get today() {
			return today;
		},
		get refreshFailed() {
			return refreshFailed;
		},
		get people() {
			return people;
		},
		get meal() {
			return meal;
		},
		get volunteers() {
			return volunteers;
		},
		get stock() {
			return stock;
		},
		get peopleCountFailed() {
			return peopleCountFailed;
		},
		get donations() {
			return donations;
		},
		get incidents() {
			return incidents;
		},
		get todo() {
			return todo;
		},
		get incomingStock() {
			return incomingStock;
		},
		slip: (row: PendingDonationRow) => donationSlip(row, { points, now, itemName }),
		/** The booking behind a donation task of "ต้องจัดการ". */
		donationOfTask: (taskId: string): PendingDonationRow | undefined =>
			q.donations.data?.find((row) => donationActionRef(row) === taskId),
		unitLabel: (unit: string) => formatUnit(unit, q.units.data ?? [], 'th')
	};
}

function mapReady<A, B>(state: SectionState<A>, map: (data: A) => B): SectionState<B> {
	return state.status === 'ready' ? { status: 'ready', data: map(state.data) } : state;
}

export type ShelterOverview = ReturnType<typeof useShelterOverview>;
