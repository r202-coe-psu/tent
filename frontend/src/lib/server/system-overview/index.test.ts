import { beforeEach, describe, expect, it, vi } from 'vitest';

const adminRaw = vi.fn();
const listShelterMasters = vi.fn();

vi.mock('$lib/server/couch-admin', () => ({
	adminRaw: (...a: unknown[]) => adminRaw(...a),
	requireShelterScopeOrSA: vi.fn(),
	ServiceError: class extends Error {},
	serviceErrorFromCouch: (action: string, status: number) =>
		new Error(`Could not ${action}: ${status}`)
}));
vi.mock('$lib/server/shelters.admin', () => ({
	listShelterMasters: (...a: unknown[]) => listShelterMasters(...a),
	migrate: (m: unknown) => m
}));
vi.mock('$lib/server/fastapi', () => ({
	fastapiBaseUrl: () => 'http://fastapi',
	fastapiServiceError: (status: number) => new Error(`FastAPI ${status}`)
}));
vi.mock('$lib/features/shelters/server', () => ({
	resolveOperationStatus: (m: { operation_status?: string }) => m.operation_status ?? 'active',
	isExternalShelter: (m: { is_external?: boolean }) => m.is_external === true
}));

import {
	buildBoundEvacueeProfile,
	buildOverviewDemographics,
	buildOverviewMovements,
	buildOverviewOrigin,
	buildOverviewSites,
	buildOverviewSummary,
	buildPreRegistrationsList,
	clearOverviewViewCache
} from './index';

const master = (code: string, capacity: number) => ({
	code,
	name: `Shelter ${code}`,
	site_kind: 'evacuation_center',
	operation_status: 'active',
	capacity
});

const filters = (over: Record<string, unknown> = {}) =>
	({
		movement_window: 'today',
		stay_bucket: 'all',
		source: 'all',
		limit: 50,
		offset: 0,
		...over
	}) as never;

function route(table: Record<string, (path: string, body?: unknown) => unknown>) {
	adminRaw.mockImplementation(async (path: string, _m: string, body?: unknown) => {
		for (const [needle, fn] of Object.entries(table)) {
			if (path.includes(needle)) return { status: 200, data: fn(path, body) };
		}
		if (path.includes('/_view/occupancy')) return { status: 200, data: { rows: [] } };
		return { status: 404, data: null };
	});
}

beforeEach(() => {
	adminRaw.mockReset();
	listShelterMasters.mockReset();
	clearOverviewViewCache();
});

describe('buildOverviewSites paging (#1502)', () => {
	it('reads movements only for the requested page and reports the total', async () => {
		listShelterMasters.mockResolvedValue([master('A', 10), master('B', 10), master('C', 10)]);
		route({
			'/_view/occupancy': (p) => ({
				rows: [
					{ key: 'active', value: p.includes('shelter_a/') ? 9 : p.includes('shelter_b/') ? 5 : 1 }
				]
			}),
			registrations_by_date_status: () => ({ rows: [] })
		});
		const out = await buildOverviewSites(filters({ limit: 2, offset: 0 }));
		expect(out.total).toBe(3);
		expect(out.sites.map((s) => s.shelter_code)).toEqual(['A', 'B']);
		const movementCalls = adminRaw.mock.calls.filter(([p]) =>
			String(p).includes('registrations_by_date_status')
		);
		expect(movementCalls).toHaveLength(2);

		const page2 = await buildOverviewSites(filters({ limit: 2, offset: 2 }));
		expect(page2.sites.map((s) => s.shelter_code)).toEqual(['C']);
		expect(page2.total).toBe(3);
	});
});

describe('buildOverviewSites ordering (#1502 review)', () => {
	it('breaks forecast_pct ties by shelter_code regardless of registry order', async () => {
		route({
			'/_view/occupancy': () => ({ rows: [] }),
			registrations_by_date_status: () => ({ rows: [] })
		});
		for (const order of [
			['C', 'A', 'B'],
			['B', 'C', 'A']
		]) {
			listShelterMasters.mockResolvedValue(order.map((c) => master(c, 10)));
			clearOverviewViewCache();
			const p1 = await buildOverviewSites(filters({ limit: 2, offset: 0 }));
			const p2 = await buildOverviewSites(filters({ limit: 2, offset: 2 }));
			expect([...p1.sites, ...p2.sites].map((s) => s.shelter_code)).toEqual(['A', 'B', 'C']);
		}
	});
});

describe('failed reads are not memoised and offsets are clamped (#1502 review)', () => {
	it('retries a failed occupancy read instead of caching the failure', async () => {
		listShelterMasters.mockResolvedValue([master('A', 10)]);
		let calls = 0;
		adminRaw.mockImplementation(async (path: string) => {
			if (path.includes('/_view/occupancy')) {
				calls += 1;
				return calls === 1
					? { status: 503, data: null }
					: { status: 200, data: { rows: [{ key: 'active', value: 4 }] } };
			}
			return { status: 200, data: { rows: [] } };
		});
		const first = await buildOverviewSites(filters());
		expect(first.sites[0].present).toBeNull();
		const second = await buildOverviewSites(filters());
		expect(second.sites[0].present).toBe(4);
	});

	it('snaps an out-of-range offset to the last page', async () => {
		listShelterMasters.mockResolvedValue([master('A', 10), master('B', 10), master('C', 10)]);
		route({
			'/_view/occupancy': () => ({ rows: [{ key: 'active', value: 1 }] }),
			registrations_by_date_status: () => ({ rows: [] })
		});
		const out = await buildOverviewSites(filters({ limit: 2, offset: 40 }));
		expect(out.offset).toBe(2);
		expect(out.sites).toHaveLength(1);
	});
});

describe('buildOverviewOrigin (#1502)', () => {
	it('fetches households in one batched call, not one GET per evacuee', async () => {
		listShelterMasters.mockResolvedValue([master('A', 10)]);
		route({
			'/_view/occupancy': () => ({ rows: [] }),
			'/_find': () => ({
				docs: [
					{ _id: 'evacuee:1', type: 'evacuee', household_id: 'household:1' },
					{ _id: 'evacuee:2', type: 'evacuee', household_id: 'household:1' },
					{ _id: 'evacuee:3', type: 'evacuee', household_id: 'household:2' }
				]
			}),
			'/_all_docs': () => ({
				rows: [
					{ doc: { _id: 'household:1', province: 'สงขลา' } },
					{ doc: { _id: 'household:2', province: 'ยะลา' } }
				]
			})
		});
		const out = await buildOverviewOrigin(filters({ source: 'bound' }), fetch, null);
		expect(out.buckets.find((b) => b.province === 'สงขลา')?.count).toBe(2);
		expect(out.buckets.find((b) => b.province === 'ยะลา')?.count).toBe(1);
		const allDocs = adminRaw.mock.calls.filter(([p]) => String(p).includes('/_all_docs'));
		expect(allDocs).toHaveLength(1);
		expect(allDocs[0][2]).toEqual({ keys: ['household:1', 'household:2'] });
		expect(adminRaw.mock.calls.some(([p]) => String(p).includes('/household%3A'))).toBe(false);
	});
});

describe('buildOverviewDemographics (#1502)', () => {
	it('cross-tabs from the reduced view with no _find', async () => {
		listShelterMasters.mockResolvedValue([master('A', 10)]);
		route({
			'/_view/occupancy': () => ({ rows: [] }),
			demographics_by_country_age: () => ({
				rows: [
					{ key: ['TH', 1990], value: 3 },
					{ key: ['MM', null], value: 2 }
				]
			})
		});
		const out = await buildOverviewDemographics(filters());
		expect(out.countries).toEqual({ TH: 3, MM: 2 });
		expect(adminRaw.mock.calls.some(([p]) => String(p).includes('/_find'))).toBe(false);
	});

	it('falls back to the per-axis views when the shelter is on a stale manifest', async () => {
		listShelterMasters.mockResolvedValue([master('A', 10)]);
		// demographics_by_country_age is absent (404) -> legacy views are used.
		const ok = (rows: unknown[]) => ({ status: 200, data: { rows } });
		adminRaw.mockImplementation(async (path: string) => {
			if (path.includes('demographics_by_country_age')) return { status: 404, data: null };
			if (path.includes('demographics_by_age'))
				return ok([
					{ key: 1990, value: 3 },
					{ key: null, value: 2 }
				]);
			if (path.includes('demographics_by_country'))
				return ok([
					{ key: 'TH', value: 3 },
					{ key: 'MM', value: 2 }
				]);
			return ok([]);
		});
		const out = await buildOverviewDemographics(filters());
		expect(out.countries).toEqual({ TH: 3, MM: 2 });
		expect(Object.values(out.age_groups).reduce((a, b) => a + b, 0)).toBe(5);
		expect(out.age_by_country).toEqual({});
	});

	/** A answers; every demographics view of B whose name contains `view` answers `status`. */
	function demographicsOfB(view: string, status: number, b: Record<string, unknown> = {}) {
		listShelterMasters.mockResolvedValue([master('A', 10), { ...master('B', 10), ...b }]);
		adminRaw.mockImplementation(async (path: string) => {
			const crossTab = path.includes('demographics_by_country_age');
			if (path.includes('/shelter_b/') && path.includes('demographics')) {
				if (path.includes(view)) return { status, data: null };
				if (crossTab) return { status: 404, data: null };
			}
			const rows = crossTab ? [{ key: ['TH', 1990], value: 3 }] : [];
			return { status: 200, data: { rows } };
		});
	}

	it.each([
		['the cross-tab view fails', 'demographics_by_country_age', 500],
		['every view is missing', 'demographics', 404],
		['the fallback age view fails', 'demographics_by_age', 500],
		['the fallback country view fails', 'demographics_by_country?', 500]
	])('rejects instead of leaving a shelter out when %s (#1741)', async (_label, view, status) => {
		demographicsOfB(view, status);
		await expect(buildOverviewDemographics(filters())).rejects.toThrow(String(status));
	});

	it('counts an external shelter without the views as empty', async () => {
		demographicsOfB('demographics', 404, { is_external: true });
		const out = await buildOverviewDemographics(filters());
		expect(out.countries).toEqual({ TH: 3 });
	});
});

describe('buildPreRegistrationsList paging (#1502)', () => {
	const unassignedFetch = (async () =>
		new Response(
			JSON.stringify({ items: [], total: 0, open_member_count: 0, limit: 200, offset: 0 }),
			{
				status: 200
			}
		)) as unknown as typeof fetch;

	it('pages at the DB via prereg_by_created and merges across shelters', async () => {
		listShelterMasters.mockResolvedValue([master('A', 10), master('B', 10)]);
		const doc = (id: string, at: string) => ({
			_id: id,
			type: 'evacuee',
			first_name: id,
			created_at: at,
			current_stay: { status: 'pre_registered' }
		});
		route({
			'prereg_by_created?reduce=false': (p) => ({
				rows: p.includes('shelter_a/')
					? [{ doc: doc('a2', '2026-01-04') }, { doc: doc('a1', '2026-01-01') }]
					: [{ doc: doc('b1', '2026-01-03') }]
			}),
			'/_view/prereg_by_created': (p) => ({ rows: [{ value: p.includes('shelter_a/') ? 40 : 25 }] })
		});
		const out = await buildPreRegistrationsList(filters({ limit: 2 }), unassignedFetch, null);
		expect(out.total).toBe(65);
		expect(out.items.map((i) => i.evacuee_id)).toEqual(['a2', 'b1']);
		const pageCalls = adminRaw.mock.calls.filter(([p]) => String(p).includes('reduce=false'));
		expect(pageCalls.every(([p]) => String(p).includes('limit=2'))).toBe(true);
		expect(adminRaw.mock.calls.some(([p]) => String(p).includes('/_find'))).toBe(false);
	});

	it('snaps an out-of-range offset to the last page (fast path)', async () => {
		listShelterMasters.mockResolvedValue([master('A', 10)]);
		const doc = (id: string, at: string) => ({
			_id: id,
			type: 'evacuee',
			created_at: at,
			current_stay: { status: 'pre_registered' }
		});
		route({
			'prereg_by_created?reduce=false': () => ({
				rows: [
					{ doc: doc('e3', '2026-01-03') },
					{ doc: doc('e2', '2026-01-02') },
					{ doc: doc('e1', '2026-01-01') }
				]
			}),
			'/_view/prereg_by_created': () => ({ rows: [{ value: 3 }] })
		});
		const out = await buildPreRegistrationsList(
			filters({ limit: 2, offset: 40 }),
			unassignedFetch,
			null
		);
		expect(out.total).toBe(3);
		expect(out.offset).toBe(2);
		expect(out.items.map((i) => i.evacuee_id)).toEqual(['e1']);
	});

	it('falls back to the full scan when a shelter lacks the view', async () => {
		listShelterMasters.mockResolvedValue([master('A', 10)]);
		route({
			'/_find': (_p, body) =>
				(body as { selector: { type: string } }).selector.type === 'household'
					? { docs: [] }
					: {
							docs: [
								{
									_id: 'e1',
									type: 'evacuee',
									created_at: '2026-01-01',
									current_stay: { status: 'pre_registered' }
								}
							]
						}
		});
		const out = await buildPreRegistrationsList(filters(), unassignedFetch, null);
		expect(out.total).toBe(1);
		expect(out.items[0].evacuee_id).toBe('e1');
	});
});

describe('unassigned registrations past the first FastAPI page (#1705)', () => {
	// FastAPI caps `limit` at 200; 250 households with one open member each need two pages.
	const TOTAL = 250;
	const household = (n: number) => ({
		id: `reg-${n}`,
		reserved_household_id: `household:${n}`,
		registered_via: 'web',
		status: 'open',
		created_at: '2026-12-01T00:00:00.000Z',
		household: { province: 'สงขลา', district: 'หาดใหญ่', subdistrict: 'คอหงส์' },
		open_members: [
			{
				reserved_evacuee_id: `evacuee:${n}`,
				first_name: `ชื่อ${n}`,
				last_name: 'ทดสอบ',
				country: 'TH'
			}
		],
		open_member_count: 1
	});
	const pagedFetch = vi.fn(async (input: RequestInfo | URL) => {
		const url = new URL(String(input));
		const limit = Number(url.searchParams.get('limit'));
		const offset = Number(url.searchParams.get('offset') ?? 0);
		const end = Math.min(offset + limit, TOTAL);
		const items = Array.from({ length: Math.max(end - offset, 0) }, (_, i) =>
			household(offset + i)
		);
		return new Response(
			JSON.stringify({ items, total: TOTAL, open_member_count: TOTAL, limit, offset }),
			{ status: 200 }
		);
	});

	beforeEach(() => {
		pagedFetch.mockClear();
	});

	it('counts every household in the origin table', async () => {
		const out = await buildOverviewOrigin(
			filters({ source: 'unassigned' }),
			pagedFetch as unknown as typeof fetch,
			null
		);
		expect(out.buckets).toHaveLength(1);
		expect(out.buckets[0].count).toBe(TOTAL);
		const offsets = pagedFetch.mock.calls.map(([u]) =>
			new URL(String(u)).searchParams.get('offset')
		);
		expect(offsets).toEqual(['0', '200']);
	});

	it('lists every unassigned member in the pre-registrations list', async () => {
		listShelterMasters.mockResolvedValue([]);
		const out = await buildPreRegistrationsList(
			filters({ source: 'unassigned', limit: 50 }),
			pagedFetch as unknown as typeof fetch,
			null
		);
		expect(out.total).toBe(TOTAL);
	});

	it('fails instead of counting a partial queue when a later page cannot be read', async () => {
		const secondPageDown = (async (input: RequestInfo | URL) =>
			new URL(String(input)).searchParams.get('offset') === '0'
				? pagedFetch(input)
				: new Response('{}', { status: 503 })) as unknown as typeof fetch;

		await expect(
			buildOverviewOrigin(filters({ source: 'unassigned' }), secondPageDown, null)
		).rejects.toThrow();
	});

	it('stops after the last page instead of asking again', async () => {
		await buildOverviewOrigin(
			filters({ source: 'unassigned' }),
			pagedFetch as unknown as typeof fetch,
			null
		);
		expect(pagedFetch).toHaveBeenCalledTimes(2);
	});
});

describe('buildOverviewSites — hidden shelters (#1515)', () => {
	const seed = () => {
		const all: (ReturnType<typeof master> & { feature_flags?: { public_visible: boolean } })[] = [
			master('A', 10),
			{ ...master('B', 10), feature_flags: { public_visible: false } },
			{ ...master('C', 10), feature_flags: { public_visible: true } }
		];
		// Stands in for the CouchDB-side filter in listShelterMasters.
		listShelterMasters.mockImplementation(
			async (opts: { publicVisibility?: 'visible' | 'hidden' } = {}) =>
				all.filter((m) => {
					const hidden = m.feature_flags?.public_visible === false;
					if (opts.publicVisibility === 'hidden') return hidden;
					if (opts.publicVisibility === 'visible') return !hidden;
					return true;
				})
		);
		route({
			'/_view/occupancy': () => ({ rows: [] }),
			registrations_by_date_status: () => ({ rows: [] })
		});
	};

	it('flags a shelter whose public_visible flag is false, and treats a missing flag as visible', async () => {
		seed();
		const out = await buildOverviewSites(filters());
		const visibility = Object.fromEntries(out.sites.map((s) => [s.shelter_code, s.public_visible]));
		expect(visibility).toEqual({ A: true, B: false, C: true });
		expect(out.hidden_total).toBe(1);
	});

	it('counts hidden shelters across all pages, not just the one returned', async () => {
		seed();
		const out = await buildOverviewSites(filters({ limit: 1, offset: 0 }));
		expect(out.sites).toHaveLength(1);
		expect(out.total).toBe(3);
		expect(out.hidden_total).toBe(1);
	});

	it('keeps only the hidden shelters when asked for them', async () => {
		seed();
		const out = await buildOverviewSites(filters({ public_visibility: 'hidden' }));
		expect(listShelterMasters).toHaveBeenCalledWith({ publicVisibility: 'hidden' });
		expect(out.sites.map((s) => s.shelter_code)).toEqual(['B']);
	});

	it('keeps only the shelters shown on public when asked for them', async () => {
		seed();
		const out = await buildOverviewSites(filters({ public_visibility: 'visible' }));
		expect(listShelterMasters).toHaveBeenCalledWith({ publicVisibility: 'visible' });
		expect(out.sites.map((s) => s.shelter_code).sort()).toEqual(['A', 'C']);
		expect(out.hidden_total).toBe(0);
	});
});

describe('buildOverviewOrigin — source shelter (#1515)', () => {
	const unassignedFetch = (items: unknown[]) =>
		vi.fn(async () => ({
			ok: true,
			status: 200,
			json: async () => ({ items })
		})) as unknown as typeof fetch;

	it('names the shelter each bound row comes from and keeps the grand total', async () => {
		listShelterMasters.mockResolvedValue([master('A', 10), master('B', 10)]);
		route({
			'/_view/occupancy': () => ({ rows: [] }),
			'/_find': () => ({
				docs: [
					{ _id: 'evacuee:1', type: 'evacuee', household_id: 'household:1' },
					{ _id: 'evacuee:2', type: 'evacuee', household_id: 'household:1' }
				]
			}),
			'/_all_docs': () => ({ rows: [{ doc: { _id: 'household:1', province: 'ปัตตานี' } }] })
		});
		const { buckets } = await buildOverviewOrigin(filters({ source: 'bound' }), fetch, null);
		expect(buckets.map((b) => b.shelter_code).sort()).toEqual(['A', 'B']);
		expect(buckets.every((b) => b.count === 2)).toBe(true);
	});

	it('lists registrants that have not chosen a shelter with no shelter code', async () => {
		const fetchFn = unassignedFetch([
			{
				household: { province: 'ยะลา', district: 'เมือง', subdistrict: 'สะเตง' },
				open_member_count: 3
			}
		]);
		const { buckets } = await buildOverviewOrigin(filters({ source: 'unassigned' }), fetchFn, null);
		expect(buckets).toEqual([
			{ province: 'ยะลา', district: 'เมือง', subdistrict: 'สะเตง', shelter_code: null, count: 3 }
		]);
	});

	it('leaves the unassigned queue out when filtering by public visibility', async () => {
		const fetchFn = unassignedFetch([{ household: { province: 'ยะลา' }, open_member_count: 3 }]);
		const { buckets } = await buildOverviewOrigin(
			filters({ source: 'unassigned', public_visibility: 'hidden' }),
			fetchFn,
			null
		);
		expect(buckets).toEqual([]);
		expect(fetchFn).not.toHaveBeenCalled();
	});

	it('returns one page of rows and the total across all pages', async () => {
		const fetchFn = unassignedFetch(
			['ก', 'ข', 'ค'].map((province, i) => ({ household: { province }, open_member_count: i + 1 }))
		);
		const out = await buildOverviewOrigin(
			filters({ source: 'unassigned', limit: 2, offset: 2 }),
			fetchFn,
			null
		);
		expect(out.total).toBe(3);
		expect(out.offset).toBe(2);
		// Largest count first: ค(3), ข(2), ก(1) — page 2 holds the last one.
		expect(out.buckets.map((b) => b.province)).toEqual(['ก']);
	});
});

describe('pre-registration reads are complete or fail (#1741)', () => {
	type Doc = { _id: string } & Record<string, unknown>;

	/** One shelter in memory; `_find` honours `limit` and `bookmark` as CouchDB does. */
	function shelterWith(
		evacuees: Doc[],
		households: Doc[],
		failing: 'evacuee' | 'household' | null = null
	) {
		listShelterMasters.mockResolvedValue([master('A', 10)]);
		const failure = { status: 500, data: { error: 'internal_server_error' } };
		adminRaw.mockImplementation(async (path: string, _m: string, body?: unknown) => {
			if (path.includes('/_find')) {
				const { selector, limit, bookmark } = body as {
					selector: { type: 'evacuee' | 'household' };
					limit: number;
					bookmark?: string;
				};
				if (selector.type === failing) return failure;
				const all = selector.type === 'evacuee' ? evacuees : households;
				const start = Number(bookmark ?? 0);
				const docs = all.slice(start, start + limit);
				return { status: 200, data: { docs, bookmark: String(start + docs.length) } };
			}
			if (path.includes('/_all_docs')) {
				if (failing === 'household') return failure;
				const keys = new Set((body as { keys: string[] }).keys);
				return {
					status: 200,
					data: { rows: households.filter((h) => keys.has(h._id)).map((doc) => ({ doc })) }
				};
			}
			if (path.includes('/_view/occupancy')) return { status: 200, data: { rows: [] } };
			const evacuee = evacuees.find((e) => path.endsWith(`/${encodeURIComponent(e._id)}`));
			return evacuee ? { status: 200, data: evacuee } : { status: 404, data: null };
		});
	}

	const people = (count: number): Doc[] =>
		Array.from({ length: count }, (_, i) => ({
			_id: `evacuee:${i}`,
			type: 'evacuee',
			first_name: `P${i}`,
			household_id: `household:${i}`,
			current_stay: { status: 'pre_registered' }
		}));
	const homes = (count: number): Doc[] =>
		Array.from({ length: count }, (_, i) => ({
			_id: `household:${i}`,
			type: 'household',
			province: 'สงขลา'
		}));

	const bound = (over: Record<string, unknown> = {}) => filters({ source: 'bound', ...over });
	const songkhla = { residence_province: 'สงขลา' };

	it('counts every registrant of a shelter with more than 10,000', async () => {
		shelterWith(people(10_050), homes(10_050));
		const origin = await buildOverviewOrigin(bound(songkhla), fetch, null);
		expect(origin.buckets.map((b) => b.count)).toEqual([10_050]);
		const list = await buildPreRegistrationsList(bound(songkhla), fetch, null);
		expect(list.total).toBe(10_050);
	});

	it('counts a shelter whose registrants exactly fill a page', async () => {
		shelterWith(people(1000), homes(1000));
		const origin = await buildOverviewOrigin(bound(), fetch, null);
		expect(origin.buckets.map((b) => b.count)).toEqual([1000]);
	});

	it.each(['evacuee', 'household'] as const)(
		'rejects instead of reporting 0 when the %s read fails',
		async (failing) => {
			shelterWith(people(2), homes(2), failing);
			await expect(buildOverviewOrigin(bound(songkhla), fetch, null)).rejects.toThrow('500');
			await expect(buildPreRegistrationsList(bound(songkhla), fetch, null)).rejects.toThrow('500');
		}
	);

	it('still opens a profile, without the residence, when the household read fails', async () => {
		shelterWith(people(1), homes(1), 'household');
		const profile = await buildBoundEvacueeProfile('A', 'evacuee:0');
		expect(profile.display_name).toBe('P0');
		expect(profile.residence).toBeNull();
	});
});

describe('overview counts never turn a failed read into 0 (#1741)', () => {
	const stats = (async () =>
		new Response(JSON.stringify({ open_registrations: 2, open_members: 3 }))) as typeof fetch;

	/** Shelter A answers; shelter B's occupancy view answers `status`. */
	function occupancyOfB(status: number, b: Record<string, unknown> = {}) {
		listShelterMasters.mockResolvedValue([master('A', 10), { ...master('B', 10), ...b }]);
		adminRaw.mockImplementation(async (path: string) =>
			path.includes('/shelter_b/') && path.includes('/_view/occupancy')
				? { status, data: null }
				: { status: 200, data: { rows: [{ key: 'pre_registered', value: 4 }] } }
		);
	}

	const unreadB = [{ code: 'B', name: 'Shelter B' }];

	it.each([404, 500])('names the unread shelter when occupancy answers %i', async (status) => {
		occupancyOfB(status);
		const summary = await buildOverviewSummary(filters(), stats, null);
		expect(summary).toMatchObject({
			unread_shelters: unreadB,
			pre_registered_at_sites: null,
			present_total: null,
			forecast_total: null,
			avg_present_pct: null,
			avg_forecast_pct: null,
			sites_open_with_present: null,
			checkouts_in_window: null,
			// From the registry, so still known.
			sites_total: 2,
			sites_by_site_kind: { evacuation_center: 2 },
			sites_by_status: { active: 2 },
			unassigned_members: 3
		});
	});

	it('keeps the rows of the shelters it could read', async () => {
		occupancyOfB(500);
		const out = await buildOverviewSites(filters());
		expect(out.unread_shelters).toEqual(unreadB);
		expect(out.total).toBe(2);
		expect(out.sites).toMatchObject([
			{ shelter_code: 'A', forecast: 4, checkin: 0 },
			{ shelter_code: 'B', present: null, forecast: null, checkin: null, checkout: null }
		]);
	});

	it('keeps an unread shelter listed under a stay filter it may match', async () => {
		occupancyOfB(500);
		const out = await buildOverviewSites(filters({ stay_bucket: 'present' }));
		expect(out.sites.map((s) => s.shelter_code)).toEqual(['B']);
	});

	it('names a shelter whose read never got an answer', async () => {
		occupancyOfB(200);
		const answer = adminRaw.getMockImplementation()!;
		adminRaw.mockImplementation(async (path: string) => {
			if (path.includes('/shelter_b/')) throw new TypeError('fetch failed');
			return answer(path);
		});
		const out = await buildOverviewSummary(filters(), stats, null);
		expect(out.unread_shelters).toEqual(unreadB);
	});

	it('shows the totals again as soon as the shelter answers', async () => {
		occupancyOfB(500);
		await buildOverviewSummary(filters(), stats, null);
		occupancyOfB(200);
		const out = await buildOverviewSummary(filters(), stats, null);
		expect(out.unread_shelters).toEqual([]);
		expect(out.pre_registered_at_sites).toBe(4);
	});

	/** Occupancy answers everywhere; shelter B's movements view answers `status`. */
	function movementsOfB(status: number, b: Record<string, unknown> = {}) {
		listShelterMasters.mockResolvedValue([master('A', 10), { ...master('B', 10), ...b }]);
		adminRaw.mockImplementation(async (path: string) => {
			if (!path.includes('registrations_by_date_status')) {
				return { status: 200, data: { rows: [{ key: 'active', value: 5 }] } };
			}
			if (path.includes('/shelter_b/')) return { status, data: null };
			return { status: 200, data: { rows: [{ key: ['2026-12-01', 'checkout'], value: 2 }] } };
		});
	}

	it('marks only the movements as unknown when just that read fails', async () => {
		movementsOfB(500);
		const { sites, unread_shelters } = await buildOverviewSites(filters());
		expect(unread_shelters).toEqual([]);
		expect(sites).toMatchObject([
			{ shelter_code: 'A', present: 5, checkin: 0, checkout: 2 },
			{ shelter_code: 'B', present: 5, checkin: null, checkout: null }
		]);
		const summary = await buildOverviewSummary(filters(), stats, null);
		expect(summary.checkouts_in_window).toBeNull();
		expect(summary.present_total).toBe(10);
		await expect(buildOverviewMovements(filters())).rejects.toThrow('500');
	});

	it('counts the movements of an external shelter without the view as 0', async () => {
		movementsOfB(404, { is_external: true });
		const { sites } = await buildOverviewSites(filters());
		expect(sites[1]).toMatchObject({ shelter_code: 'B', checkin: 0, checkout: 0 });
	});

	it('still rejects the breakdowns that cannot mark a missing shelter', async () => {
		occupancyOfB(500);
		await expect(buildOverviewDemographics(filters())).rejects.toThrow('500');
		await expect(buildOverviewMovements(filters())).rejects.toThrow('500');
	});

	it('does not drop the unread shelter from the origin table under a stay filter', async () => {
		occupancyOfB(500);
		await expect(
			buildOverviewOrigin(filters({ source: 'bound', stay_bucket: 'pre_registered' }), stats, null)
		).rejects.toThrow('500');
	});

	it('counts an external shelter without the view as empty', async () => {
		occupancyOfB(404, { is_external: true });
		const out = await buildOverviewSummary(filters(), stats, null);
		expect(out.pre_registered_at_sites).toBe(4);
		expect(out.sites_external).toBe(1);
	});

	it('keeps the in-shelter totals when only an external shelter is unread', async () => {
		occupancyOfB(500, { is_external: true });
		const out = await buildOverviewSummary(filters(), stats, null);
		expect(out.unread_shelters).toEqual(unreadB);
		// External shelters are never in these totals (CR-266 FR-7), but they are in this one.
		expect(out.forecast_total).toBe(4);
		expect(out.pre_registered_at_sites).toBeNull();
	});

	it.each([
		['is unreachable', () => Promise.reject(new TypeError('fetch failed'))],
		['answers 500', () => Promise.resolve(new Response('{}', { status: 500 }))],
		['answers 200 without JSON', () => Promise.resolve(new Response('<html>'))]
	])('reports unassigned registrants as unknown when FastAPI %s', async (_label, answer) => {
		const fetchFn = vi.fn(answer) as unknown as typeof fetch;
		occupancyOfB(200);
		const unassigned = filters({ source: 'unassigned' });
		await expect(buildOverviewOrigin(unassigned, fetchFn, null)).rejects.toThrow();
		await expect(buildPreRegistrationsList(unassigned, fetchFn, null)).rejects.toThrow();

		const summary = await buildOverviewSummary(filters(), fetchFn, null);
		expect(summary.unassigned_members).toBeNull();
		expect(summary.unassigned_registrations).toBeNull();
		expect(summary.pre_registered_at_sites).toBe(4);
	});
});
