import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ViewQuery } from '$lib/db/couch-view';

type QueryOptions = { queryKey: readonly unknown[]; enabled: boolean; queryFn: () => unknown };
const captured: { options?: () => QueryOptions } = {};
vi.mock('@tanstack/svelte-query', async (importOriginal) => ({
	...(await importOriginal<typeof import('@tanstack/svelte-query')>()),
	createQuery: (options: () => QueryOptions) => {
		captured.options = options;
		return {};
	}
}));

const data = vi.hoisted(() => ({
	docs: [] as Record<string, unknown>[],
	volunteers: [] as Record<string, unknown>[],
	staff: [] as { name: string }[]
}));
const queryView = vi.hoisted(() => vi.fn());
vi.mock('$lib/db/couch-view', () => ({ queryView }));
vi.mock('$lib/features/volunteers', () => ({
	volunteerRepositoryFor: () => ({ list: async () => data.volunteers })
}));
vi.mock('$lib/features/users', () => ({ listShelterStaff: async () => data.staff }));

import { countShelterPeople, totalShelterPeople } from '$lib/features/shared';
import { SHELTER_DASHBOARD_VIEWS } from '$lib/features/shelters/domain/views';
import {
	shelterPeopleKeys,
	useInShelterEvacueeIds,
	useShelterPeopleCounts
} from './shelter-people-queries';

/** The real `occupancy` map over `data.docs`, answered the way CouchDB does. */
function occupancy(query: ViewQuery) {
	const rows: { id: string; key: string; value: number }[] = [];
	for (const doc of data.docs) {
		new Function('doc', 'emit', `(${SHELTER_DASHBOARD_VIEWS.views.occupancy.map})(doc);`)(
			doc,
			(key: string, value: number) => rows.push({ id: doc._id as string, key, value })
		);
	}
	if (query.reduce === false) return rows.filter((row) => query.keys?.includes(row.key));
	const counts = new Map<string, number>();
	for (const { key } of rows) counts.set(key, (counts.get(key) ?? 0) + 1);
	return Array.from(counts, ([key, value]) => ({ key, value }));
}

const evacuee = (id: string, status: string) => ({
	_id: `evacuee:${id}`,
	type: 'evacuee',
	current_stay: { status }
});

beforeEach(() => {
	queryView.mockReset();
	queryView.mockImplementation(async (_db: string, _view: string, query: ViewQuery) =>
		occupancy(query)
	);
	data.docs = [
		evacuee('1', 'active'),
		evacuee('2', 'room_confirmed'),
		evacuee('3', 'room_confirmed'),
		evacuee('4', 'checked_out'),
		evacuee('5', 'temporary_leave'),
		evacuee('6', 'arriving')
	];
	data.volunteers = [
		{ _id: 'volunteer:1', checked_in: true, current_shelter_code: 'SH001', user_name: 'linked' },
		{ _id: 'volunteer:2', checked_in: false, current_shelter_code: 'SH001', user_name: 'away' },
		{ _id: 'volunteer:3', checked_in: true, current_shelter_code: 'SH002', user_name: null }
	];
	data.staff = [{ name: 'linked' }, { name: 'away' }, { name: 'nurse' }];
});

async function readCounts() {
	useShelterPeopleCounts(() => 'SH001');
	return (await captured.options!().queryFn()) as Record<string, unknown>;
}

describe('useShelterPeopleCounts', () => {
	it('counts the same people as countShelterPeople on the same data (CR-223)', async () => {
		const expected = countShelterPeople(
			'SH001',
			data.docs as never,
			data.volunteers as never,
			data.staff
		);
		expect(expected).toEqual({ evacuees: 3, volunteers: 1, staff: 1 });
		expect(await readCounts()).toEqual({
			...expected,
			total: totalShelterPeople(expected),
			volunteersHere: [{ id: 'volunteer:1', userName: 'linked' }],
			staffNames: ['nurse']
		});
	});

	it('asks the view for counts only, so the Food Sphere tab never receives evacuee ids', async () => {
		await readCounts();
		expect(queryView.mock.calls.map(([, view, query]) => [view, query])).toEqual([
			['occupancy', { group: true }]
		]);
	});

	it('fails when the view cannot be read instead of counting nobody', async () => {
		queryView.mockRejectedValueOnce(new Error('missing'));
		await expect(readCounts()).rejects.toThrow('missing');
	});
});

describe('useInShelterEvacueeIds', () => {
	it('lists the people the head count includes, under its own key', async () => {
		useInShelterEvacueeIds(() => 'SH001');
		const options = captured.options!();
		expect(await options.queryFn()).toEqual(['evacuee:1', 'evacuee:2', 'evacuee:3']);
		expect(options.queryKey).toEqual(shelterPeopleKeys.evacueeIds('SH001'));
		expect(options.queryKey).not.toEqual(shelterPeopleKeys.counts('SH001'));
	});
});
