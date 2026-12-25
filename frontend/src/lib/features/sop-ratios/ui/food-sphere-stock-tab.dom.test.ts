// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { createQuery, QueryClient } from '@tanstack/svelte-query';
import { InvalidRatioQtyError } from '../domain/qty-input';

const state = vi.hoisted(() => ({
	error: null as Error | null,
	people: null as (() => object) | null,
	occupancy: null as (() => object) | null,
	toast: vi.fn(),
	build: vi.fn(() => ({
		groups: [],
		summary: {
			totalItems: 0,
			criticalCount: 0,
			warningCount: 0,
			adequateCount: 0,
			overstockCount: 0,
			unconfiguredCount: 0
		}
	}))
}));
const ok = <T>(data: T) => ({ data, isLoading: false, isError: false, error: null });
vi.mock('$lib/features/catalog', () => ({
	useItemMasters: () => ok([]),
	useUnitsOfMeasure: () => ok([]),
	formatUnit: (v: string) => v
}));
vi.mock('$lib/features/supply', () => ({ useSupplyItems: () => ok([]) }));
vi.mock('$lib/features/operations', () => ({
	useStockBalance: () => ok(new Map()),
	useLedger: () => ok([]),
	useStoragePoints: () => ({ points: [] }),
	lotStorageName: () => null
}));
vi.mock('../application/food-sphere-queries', () => ({
	useFoodSphereStandards: () => ({ ...ok([]), error: state.error, isError: !!state.error })
}));
vi.mock('../application/requirement-group-queries', () => ({ useRequirementGroups: () => ok([]) }));
vi.mock('../application/replenishment-queries', () => ({ useReplenishmentPolicies: () => ok([]) }));
vi.mock('../application/shelter-people-queries', () => ({
	useShelterPeopleCounts: () => state.people?.() ?? ok({ evacuees: 0, staff: 0, volunteers: 0 })
}));
vi.mock('$lib/features/dashboard', () => ({
	useDashboardDemographics: () => ok(null),
	useDashboardOccupancy: () => state.occupancy?.() ?? ok(null)
}));
vi.mock('$lib/stores/shelter.svelte', () => ({ shelterStore: { selectedShelterCode: 'SH001' } }));
vi.mock('$lib/stores/auth.svelte', () => ({ authStore: { user: { roles: [] } } }));
vi.mock('$lib/states/i18n.svelte', () => ({ langState: { current: 'th' } }));
vi.mock('$lib/auth/roles', () => ({
	canEditStockParameters: () => false,
	isSystemAdmin: () => false
}));
vi.mock('svelte-sonner', () => ({ toast: { error: state.toast } }));
vi.mock('../domain/food-sphere-table', () => ({
	buildFoodSphereTable: state.build,
	InvalidStockQtyError: class extends Error {}
}));
vi.mock('./stock-parameters-sheet.svelte', () => import('./stock-test-empty.svelte'));
vi.mock('./requirement-group-edit-sheet.svelte', () => import('./stock-test-empty.svelte'));
vi.mock('./people-total-tooltip.svelte', () => import('./stock-test-empty.svelte'));
import FoodSphereStockTab from './food-sphere-stock-tab.svelte';
let component: ReturnType<typeof mount> | undefined;
afterEach(() => {
	if (component) unmount(component);
	component = undefined;
	document.body.innerHTML = '';
	state.error = null;
	state.people = null;
	state.occupancy = null;
	state.toast.mockClear();
	state.build.mockClear();
});
async function render() {
	component = mount(FoodSphereStockTab, { target: document.body });
	flushSync();
	await tick();
}
it('blocks results on invalid data, identifies the field, and recovers when corrected', async () => {
	state.error = new InvalidRatioQtyError('food_sphere_standard:X', 'daily_demand');
	await render();
	expect(document.querySelector('[role="alert"]')?.textContent).toContain('food_sphere_standard:X');
	expect(document.querySelector('[role="alert"]')?.textContent).toContain('daily_demand');
	expect(document.querySelector('[aria-label="สรุปสถานะเสบียง"]')).toBeNull();
	expect(state.build).not.toHaveBeenCalled();
	unmount(component!);
	component = undefined;
	document.body.innerHTML = '';
	state.error = null;
	await render();
	expect(state.build).toHaveBeenCalled();
	expect(document.querySelector('[role="alert"]')).toBeNull();
	expect(document.querySelector('[aria-label="สรุปสถานะเสบียง"]')).not.toBeNull();
});

it('shows and filters the badge for each stock status', async () => {
	const statuses = [
		['CRITICAL', 'เสี่ยงขาดของ'],
		['WARNING_REORDER', 'ควรจัดหาเพิ่ม'],
		['ADEQUATE', 'เพียงพอ'],
		['OVERSTOCK', 'ของเกินจำเป็น'],
		['UNCONFIGURED', 'ยังไม่ตั้งนโยบาย']
	] as const;
	state.build.mockReturnValueOnce({
		groups: [
			{
				id: 'GENERAL',
				name: 'รายการทั่วไป',
				standardUom: 'piece',
				totalGroupDemand: 0,
				items: statuses.map(([status]) => ({
					itemId: status,
					name: status,
					status,
					baseUom: 'piece',
					category: 'food',
					itemDailyDemand: 1,
					physicalStock: 1,
					conversionFactor: 1,
					sharePercent: 100,
					reqGroupId: 'GENERAL',
					docDays: 1,
					reorderLevel: 1
				}))
			}
		],
		summary: {
			totalItems: 5,
			criticalCount: 1,
			warningCount: 1,
			adequateCount: 1,
			overstockCount: 1,
			unconfiguredCount: 1
		}
	} as never);
	await render();
	for (const [status, label] of statuses) {
		const card = [
			...document.querySelectorAll<HTMLButtonElement>(
				'section[aria-label="สรุปสถานะเสบียง"] button'
			)
		].find((button) => button.textContent?.includes(label))!;
		card.click();
		flushSync();
		await tick();
		expect(card.getAttribute('aria-pressed')).toBe('true');
		const badges = document.querySelectorAll(`[data-testid="doc-badge-${status}"]`);
		expect(badges.length).toBeGreaterThan(0);
		for (const badge of badges) expect(badge.textContent).toContain(label);
		for (const [other] of statuses) {
			if (other !== status)
				expect(document.querySelector(`[data-testid="doc-badge-${other}"]`)).toBeNull();
		}
	}
});

describe('when the head count cannot be read (CR-281)', () => {
	const failed = { data: undefined, isLoading: false, isError: true, error: new Error('missing') };
	const pending = { data: undefined, isLoading: true, isError: false, error: null };
	const cards = () => document.querySelector('[aria-label="สรุปสถานะเสบียง"]');

	it('shows an error and a toast instead of a table sized for 0 people', async () => {
		state.people = () => failed;
		state.occupancy = () => failed;
		await render();
		expect(document.querySelector('[role="alert"]')?.textContent).toContain(
			'โหลดจำนวนคนในศูนย์ไม่สำเร็จ'
		);
		expect(cards()).toBeNull();
		expect(state.build).not.toHaveBeenCalled();
		expect(state.toast).toHaveBeenCalledTimes(1);
	});

	it('keeps loading while the number of evacuees is still unknown', async () => {
		state.people = () => failed;
		state.occupancy = () => pending;
		await render();
		expect(document.querySelector('[role="status"]')).not.toBeNull();
		expect(document.querySelector('[role="alert"]')).toBeNull();
		expect(cards()?.textContent).not.toMatch(/\d/);
		expect(document.body.textContent).not.toContain('ฐานคำนวณนี้ต่ำกว่าความเป็นจริง');
		expect(state.toast).not.toHaveBeenCalled();
	});

	it('keeps the table with a warning when the dashboard still knows the evacuees', async () => {
		state.people = () => failed;
		state.occupancy = () => ok({ in_shelter: 210 });
		await render();
		expect(cards()).not.toBeNull();
		expect(document.body.textContent).toContain('ฐานคำนวณนี้ต่ำกว่าความเป็นจริง');
		expect(state.toast).toHaveBeenCalledTimes(1);
	});

	// Real queries: TanStack only reports the fields the tab has read, in whatever order they fail.
	it.each([
		['people', 40, 10],
		['the dashboard', 10, 40]
	])('stops loading when %s fails last', async (_last, peopleMs, occupancyMs) => {
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		const failingAfter = (name: string, ms: number) => () =>
			createQuery(
				() => ({
					queryKey: [name],
					queryFn: async () => {
						await new Promise((done) => setTimeout(done, ms));
						throw new Error('missing');
					}
				}),
				() => client
			);
		state.people = failingAfter('people', peopleMs);
		state.occupancy = failingAfter('occupancy', occupancyMs);
		await render();
		await vi.waitFor(
			() =>
				expect(document.querySelector('[role="alert"]')?.textContent).toContain(
					'โหลดจำนวนคนในศูนย์ไม่สำเร็จ'
				),
			{ timeout: 5000 }
		);
	});
});
