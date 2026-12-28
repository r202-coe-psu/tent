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
	// Mirrors CR-067: pre-migration masters get evacuation_center.
	migrate: (m: { site_kind?: string }) => ({ ...m, site_kind: m.site_kind ?? 'evacuation_center' })
}));
vi.mock('$lib/server/fastapi', () => ({
	fastapiBaseUrl: () => 'http://fastapi',
	fastapiServiceError: (status: number) => new Error(`FastAPI ${status}`)
}));
vi.mock('$lib/features/shelters/server', () => ({
	resolveOperationStatus: (m: { operation_status?: string }) => m.operation_status ?? null,
	isExternalShelter: (m: { is_external?: boolean }) => m.is_external === true
}));

import { buildOverviewSites, buildOverviewSummary, clearOverviewViewCache } from './index';

const occupancy = (rows: Record<string, number>) => ({
	status: 200,
	data: { rows: Object.entries(rows).map(([key, value]) => ({ key, value })) }
});

const fetchStats = (async () =>
	new Response(JSON.stringify({ open_registrations: 0, open_members: 0 }), {
		status: 200
	})) as unknown as typeof fetch;

beforeEach(() => {
	clearOverviewViewCache();
	adminRaw.mockReset();
	adminRaw.mockResolvedValue({ status: 200, data: { rows: [] } });
	listShelterMasters.mockReset();
});

describe('reserved stays (CR-283)', () => {
	const filters = { movement_window: 'today', source: 'all', limit: 50, offset: 0 };

	beforeEach(() => {
		listShelterMasters.mockResolvedValue([
			{ code: 'A', name: 'A', site_kind: 'evacuation_center', capacity: 100 },
			{ code: 'B', name: 'B', site_kind: 'evacuation_center', capacity: 100 }
		]);
		adminRaw.mockImplementation(async (path: string) =>
			path.startsWith('/shelter_a/') && path.includes('/occupancy?')
				? occupancy({ pre_registered: 2, reserved: 3, active: 5 })
				: { status: 200, data: { rows: [] } }
		);
	});

	it('counts them apart from pre_registered and inside the forecast', async () => {
		const out = await buildOverviewSummary(
			{ ...filters, stay_bucket: 'all' } as never,
			fetchStats,
			null
		);
		expect(out.reserved_at_sites).toBe(3);
		expect(out.pre_registered_at_sites).toBe(2);
		expect(out.present_total).toBe(5);
		expect(out.forecast_total).toBe(10);
	});

	it('filters sites by the reserved bucket', async () => {
		const out = await buildOverviewSites({ ...filters, stay_bucket: 'reserved' } as never);
		expect(out.sites.map((s) => s.shelter_code)).toEqual(['A']);
	});
});

describe('buildOverviewSummary sites_by_site_kind', () => {
	it('skips closed / cancelled, defaults a missing kind, and sums to sites_total', async () => {
		listShelterMasters.mockResolvedValue([
			{ code: 'A', name: 'A', site_kind: 'evacuation_center', operation_status: 'active' },
			{ code: 'B', name: 'B', site_kind: 'host_house', operation_status: 'closed' },
			{ code: 'C', name: 'C', site_kind: 'host_house', operation_status: 'cancelled' },
			{ code: 'D', name: 'D', operation_status: 'active' }
		]);
		const out = await buildOverviewSummary(
			{
				movement_window: 'today',
				stay_bucket: 'all',
				source: 'all',
				limit: 50,
				offset: 0
			} as never,
			fetchStats,
			null
		);
		expect(out.sites_by_site_kind).toEqual({ evacuation_center: 2 });
		expect(out.sites_external).toBe(0);
		expect(out.sites_total).toBe(2);
		expect(out.sites_closed_or_cancelled).toBe(2);
		// FR-7b: sites_by_status still counts every shelter.
		expect(Object.values(out.sites_by_status).reduce((a, b) => a + b, 0)).toBe(
			out.sites_total + out.sites_closed_or_cancelled
		);
		expect(Object.values(out.sites_by_site_kind).reduce((a, b) => a + b, 0)).toBe(out.sites_total);
	});

	it('counts external shelters only in sites_external, not inside a kind', async () => {
		listShelterMasters.mockResolvedValue([
			{ code: 'A', name: 'A', site_kind: 'evacuation_center' },
			{ code: 'B', name: 'B', site_kind: 'evacuation_center', is_external: true },
			{ code: 'C', name: 'C', site_kind: 'host_house', is_external: true }
		]);
		const out = await buildOverviewSummary(
			{
				movement_window: 'today',
				stay_bucket: 'all',
				source: 'all',
				limit: 50,
				offset: 0
			} as never,
			fetchStats,
			null
		);
		expect(out.sites_by_site_kind).toEqual({ evacuation_center: 1 });
		expect(out.sites_external).toBe(2);
		expect(
			Object.values(out.sites_by_site_kind).reduce((a, b) => a + b, 0) + out.sites_external
		).toBe(out.sites_total);
	});

	it('follows the same filters as sites_total', async () => {
		listShelterMasters.mockResolvedValue([
			{ code: 'A', name: 'A', site_kind: 'evacuation_center', province: 'x' },
			{ code: 'B', name: 'B', site_kind: 'host_house', province: 'y' }
		]);
		const out = await buildOverviewSummary(
			{
				movement_window: 'today',
				stay_bucket: 'all',
				source: 'all',
				limit: 50,
				offset: 0,
				shelter_province: 'y'
			} as never,
			fetchStats,
			null
		);
		expect(out.sites_by_site_kind).toEqual({ host_house: 1 });
		expect(out.sites_total).toBe(1);
	});
});

describe('buildOverviewSites is_external', () => {
	it('flags external shelters on the row', async () => {
		listShelterMasters.mockResolvedValue([
			{ code: 'A', name: 'A', site_kind: 'evacuation_center' },
			{ code: 'B', name: 'B', site_kind: 'evacuation_center', is_external: true }
		]);
		const out = await buildOverviewSites({
			movement_window: 'today',
			stay_bucket: 'all',
			source: 'all',
			limit: 50,
			offset: 0
		} as never);
		expect(Object.fromEntries(out.sites.map((r) => [r.shelter_code, r.is_external]))).toEqual({
			A: false,
			B: true
		});
	});
});

describe('operation_status filter', () => {
	it("matches shelters without a status when filtering by 'unknown'", async () => {
		listShelterMasters.mockResolvedValue([
			{ code: 'A', name: 'A', site_kind: 'evacuation_center', operation_status: 'active' },
			{ code: 'B', name: 'B', site_kind: 'evacuation_center' },
			{ code: 'C', name: 'C', site_kind: 'evacuation_center', operation_status: 'unknown' }
		]);
		const out = await buildOverviewSummary(
			{
				movement_window: 'today',
				stay_bucket: 'all',
				source: 'all',
				limit: 50,
				offset: 0,
				operation_status: 'unknown'
			} as never,
			fetchStats,
			null
		);
		expect(out.sites_total).toBe(2);
	});
});

describe('external filter', () => {
	it("keeps only external shelters when external = 'only'", async () => {
		listShelterMasters.mockResolvedValue([
			{ code: 'A', name: 'A', site_kind: 'evacuation_center' },
			{ code: 'B', name: 'B', site_kind: 'evacuation_center', is_external: true },
			{ code: 'C', name: 'C', site_kind: 'host_house', is_external: true }
		]);
		const out = await buildOverviewSummary(
			{
				movement_window: 'today',
				stay_bucket: 'all',
				source: 'all',
				limit: 50,
				offset: 0,
				external: 'only'
			} as never,
			fetchStats,
			null
		);
		expect(out.sites_total).toBe(2);
		expect(out.sites_external).toBe(2);
	});
});

describe('site_kind filter vs external shelters', () => {
	it('excludes external shelters when a regular kind is chosen', async () => {
		listShelterMasters.mockResolvedValue([
			{ code: 'A', name: 'A', site_kind: 'evacuation_center' },
			{ code: 'B', name: 'B', site_kind: 'evacuation_center', is_external: true }
		]);
		const out = await buildOverviewSummary(
			{
				movement_window: 'today',
				stay_bucket: 'all',
				source: 'all',
				limit: 50,
				offset: 0,
				site_kind: 'evacuation_center'
			} as never,
			fetchStats,
			null
		);
		expect(out.sites_total).toBe(1);
		expect(out.sites_by_site_kind).toEqual({ evacuation_center: 1 });
		expect(out.sites_external).toBe(0);
	});
});

describe('in-shelter totals skip closed, cancelled and external shelters', () => {
	it('counts present / forecast / capacity only for open, non-external shelters', async () => {
		listShelterMasters.mockResolvedValue([
			{
				code: 'A',
				name: 'A',
				site_kind: 'evacuation_center',
				operation_status: 'active',
				capacity: 100
			},
			{
				code: 'B',
				name: 'B',
				site_kind: 'evacuation_center',
				operation_status: 'closed',
				capacity: 100
			},
			{
				code: 'C',
				name: 'C',
				site_kind: 'evacuation_center',
				operation_status: 'cancelled',
				capacity: 100
			},
			{
				code: 'D',
				name: 'D',
				site_kind: 'evacuation_center',
				operation_status: 'active',
				capacity: 100,
				is_external: true
			}
		]);
		adminRaw.mockImplementation(async (path: string) =>
			path.includes('/_view/occupancy')
				? occupancy({ active: 10, pre_registered: 5 })
				: { status: 200, data: { rows: [] } }
		);
		const out = await buildOverviewSummary(
			{
				movement_window: 'today',
				stay_bucket: 'all',
				source: 'all',
				limit: 50,
				offset: 0
			} as never,
			fetchStats,
			null
		);
		expect(out.present_total).toBe(10);
		expect(out.forecast_total).toBe(15);
		expect(out.avg_present_pct).toBe(10);
		expect(out.avg_forecast_pct).toBe(15);
		expect(out.sites_total).toBe(2);
		expect(out.sites_closed_or_cancelled).toBe(2);
	});
});

describe('CR-266 FR-4 / FR-9 edge cases', () => {
	it('lets external=only win over site_kind (FR-9, AC-6b)', async () => {
		listShelterMasters.mockResolvedValue([
			{ code: 'A', name: 'A', site_kind: 'evacuation_center' },
			{ code: 'B', name: 'B', site_kind: 'evacuation_center', is_external: true }
		]);
		const out = await buildOverviewSummary(
			{
				movement_window: 'today',
				stay_bucket: 'all',
				source: 'all',
				limit: 50,
				offset: 0,
				site_kind: 'evacuation_center',
				external: 'only'
			} as never,
			fetchStats,
			null
		);
		expect(out.sites_total).toBe(1);
		expect(out.sites_external).toBe(1);
	});

	it('shows 0 kind cards but counts closed shelters when the status filter is closed (AC-5a)', async () => {
		listShelterMasters.mockResolvedValue([
			{ code: 'A', name: 'A', site_kind: 'evacuation_center', operation_status: 'active' },
			{ code: 'B', name: 'B', site_kind: 'evacuation_center', operation_status: 'closed' },
			{ code: 'C', name: 'C', site_kind: 'host_house', operation_status: 'cancelled' }
		]);
		const out = await buildOverviewSummary(
			{
				movement_window: 'today',
				stay_bucket: 'all',
				source: 'all',
				limit: 50,
				offset: 0,
				operation_status: 'closed'
			} as never,
			fetchStats,
			null
		);
		expect(out.sites_total).toBe(0);
		expect(out.sites_by_site_kind).toEqual({});
		expect(out.sites_closed_or_cancelled).toBe(1);
	});

	it('reports null percentages when only external shelters are selected (AC-6a)', async () => {
		listShelterMasters.mockResolvedValue([
			{ code: 'B', name: 'B', site_kind: 'evacuation_center', is_external: true, capacity: 500 }
		]);
		const out = await buildOverviewSummary(
			{
				movement_window: 'today',
				stay_bucket: 'all',
				source: 'all',
				limit: 50,
				offset: 0,
				external: 'only'
			} as never,
			fetchStats,
			null
		);
		expect(out.present_total).toBe(0);
		expect(out.avg_present_pct).toBeNull();
		expect(out.avg_forecast_pct).toBeNull();
	});
});
