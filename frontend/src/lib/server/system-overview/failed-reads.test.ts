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
vi.mock('$lib/features/shelters/server', () => ({
	resolveOperationStatus: () => 'active',
	isExternalShelter: (m: { is_external?: boolean }) => m.is_external === true
}));

import {
	buildOverviewDemographics,
	buildOverviewMovements,
	buildOverviewSites,
	buildOverviewSummary,
	clearOverviewViewCache
} from './index';

const filters = {
	movement_window: 'today',
	stay_bucket: 'all',
	source: 'all',
	limit: 50,
	offset: 0
} as never;

const stats = (async () =>
	new Response(JSON.stringify({ open_registrations: 0, open_members: 0 }))) as typeof fetch;

const VIEWS: Record<string, unknown[]> = {
	occupancy: [{ key: 'active', value: 5 }],
	registrations_by_date_status: [
		{ key: ['2026-01-01', 'checkin'], value: 3 },
		{ key: ['2026-01-01', 'checkout'], value: 2 }
	],
	demographics_by_country_age: [{ key: ['TH', 1990], value: 5 }],
	demographics_by_age: [{ key: 1990, value: 5 }],
	demographics_by_country: [{ key: 'TH', value: 5 }]
};

/** Shelter A answers every view; shelter B answers `status` for the views in `failing`. */
function shelters(failing: string[], status: number, b: Record<string, unknown> = {}) {
	const master = (code: string) => ({
		code,
		name: code,
		site_kind: 'evacuation_center',
		capacity: 10
	});
	listShelterMasters.mockResolvedValue([master('A'), { ...master('B'), ...b }]);
	adminRaw.mockImplementation(async (path: string) => {
		const view = /_view\/(\w+)/.exec(path)?.[1] ?? '';
		return path.includes('/shelter_b/') && failing.includes(view)
			? { status, data: null }
			: { status: 200, data: { rows: VIEWS[view] ?? [] } };
	});
}

const DEMOGRAPHICS = [
	'demographics_by_country_age',
	'demographics_by_age',
	'demographics_by_country'
];
const total = (counts: Record<string, number>) => Object.values(counts).reduce((a, b) => a + b, 0);

beforeEach(() => {
	clearOverviewViewCache();
	adminRaw.mockReset();
	listShelterMasters.mockReset();
});

describe('overview check-ins / check-outs after a failed read (#1780)', () => {
	it.each([404, 500])('are unknown for the unread shelter only (%i)', async (status) => {
		shelters(['registrations_by_date_status'], status);
		const { sites } = await buildOverviewSites(filters);
		expect(sites.map((s) => [s.shelter_code, s.present, s.checkin, s.checkout])).toEqual([
			['A', 5, 3, 2],
			['B', 5, null, null]
		]);
	});

	it('have no fleet total when one shelter is unread', async () => {
		shelters(['registrations_by_date_status'], 500);
		const summary = await buildOverviewSummary(filters, stats, null);
		expect(summary.checkouts_in_window).toBeNull();
		expect(summary.present_total).toBe(10);
		await expect(buildOverviewMovements(filters)).rejects.toThrow('500');
	});

	it('are 0 for an external shelter, which has no views', async () => {
		shelters(['registrations_by_date_status'], 404, { is_external: true });
		const { sites } = await buildOverviewSites(filters);
		expect(sites.find((s) => s.shelter_code === 'B')).toMatchObject({ checkin: 0, checkout: 0 });
		expect(await buildOverviewMovements(filters)).toMatchObject({ checkin: 3, checkout: 2 });
	});
});

describe('overview demographics after a failed read (#1780)', () => {
	it.each([
		['every view', DEMOGRAPHICS],
		['the age view of a stale shelter', DEMOGRAPHICS.slice(0, 2)],
		['the country view of a stale shelter', [DEMOGRAPHICS[0], DEMOGRAPHICS[2]]]
	])('reject when %s fails', async (_label, failing) => {
		shelters(failing, 500);
		await expect(buildOverviewDemographics(filters)).rejects.toThrow('500');
	});

	it('still use the fallback views when only the cross-tab view is missing', async () => {
		shelters([DEMOGRAPHICS[0]], 404);
		const out = await buildOverviewDemographics(filters);
		expect(total(out.age_groups)).toBe(10);
		expect(out.countries).toEqual({ TH: 10 });
	});

	it('count an external shelter, which has no views, as empty', async () => {
		shelters(DEMOGRAPHICS, 404, { is_external: true });
		const out = await buildOverviewDemographics(filters);
		expect(total(out.age_groups)).toBe(5);
		expect(out.countries).toEqual({ TH: 5 });
	});
});
