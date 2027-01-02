// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { page } from '$app/state';
import { langState } from '$lib/states/i18n.svelte';
import { shelterStore } from '$lib/stores/shelter.svelte';
import type { Evacuee, Household } from '$lib/features/people';
import { MODULE_STATUS_ANSWERS } from '$lib/testing/module-status-answers';
import EvacueeProfilePage from './evacuee-profile-page.svelte';

const mockAuth = vi.hoisted(() => ({
	user: null as { name: string; roles: string[] } | null,
	ensureInitialized: async () => {}
}));

vi.mock('$lib/stores/auth.svelte', () => ({ authStore: mockAuth }));
vi.mock('svelte-sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('$app/navigation', () => ({ goto: vi.fn(), replaceState: vi.fn() }));
vi.mock('$app/paths', () => ({
	resolve: (path: string, params?: { id?: string }) =>
		params?.id ? path.replace('[id]', params.id) : path
}));
vi.mock('$app/state', () => ({
	page: { url: new URL('http://localhost/'), params: {}, route: { id: null }, state: {} }
}));

function person(id: string, first: string, over: Partial<Evacuee> = {}): Evacuee {
	return {
		_id: id,
		_rev: '1-abc',
		type: 'evacuee',
		schema_v: 9,
		first_name: first,
		last_name: 'Schmidt',
		gender: 'female',
		age: 40,
		country: 'GERMANY',
		phone: '0891112233',
		vulnerable_groups: [],
		special_needs: [],
		current_stay: { status: 'active', zone: 'A', since: '2026-09-02T10:00:00.000Z' },
		privacy: { search_excluded: false },
		registered_via: 'staff',
		household_id: 'household:hh-1',
		shelter_code: 'SH002',
		created_at: '2026-09-02T10:00:00.000Z',
		created_by: 'staff-1',
		updated_at: '2026-09-02T10:00:00.000Z',
		...over
	} as Evacuee;
}

const me = person('evacuee:me', 'Anna');
const head = person('evacuee:head', 'Hans', { gender: 'male', age: 45, phone: null });
const kid = person('evacuee:kid', 'Max', { age: 9, phone: null });
const namer = person('evacuee:namer', 'Berta', {
	phone: null,
	household_id: null,
	emergency_contact: { name: 'Anna Schmidt', phone: '0891112233', relation: 'sister' }
});
const household = {
	_id: 'household:hh-1',
	type: 'household',
	label: 'HH-0142',
	head_evacuee_id: head._id,
	status: 'checked_in'
} as Household;

const { query, mutation } = vi.hoisted(() => ({
	query: <T>(data: T) => ({ data, isPending: false, isLoading: false, error: null }),
	mutation: () => ({ mutateAsync: vi.fn(async () => ({})), isPending: false })
}));

vi.mock('$lib/features/people/application/queries', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/features/people/application/queries')>()),
	useEvacuee: () => query(me),
	useHousehold: () => query(household),
	useHouseholds: () => query([household]),
	useHouseholdMembers: () => query([head, me, kid]),
	useMedicalByEvacuee: () => query(null),
	useScreeningsByEvacuee: () => query([]),
	useMovementsByEvacuee: () => query([]),
	useEvacueesNamingAsEmergencyContact: () => query([namer]),
	usePatchEvacuee: mutation,
	usePatchHousehold: mutation,
	useChangeEvacueeZone: mutation,
	useCheckInEvacuee: mutation,
	useCheckOutEvacuee: mutation,
	useConfirmRoom: mutation,
	useRevertEvacueeStatus: mutation,
	useRecordMovement: mutation,
	useCreateMedical: mutation,
	usePatchMedical: mutation,
	useDeleteMedical: mutation,
	useCreateScreening: mutation,
	useSetSearchVisibility: mutation
}));
vi.mock('$lib/features/people/application/evacuee-qr-prints', () => ({
	useEvacueeQrPrints: () => query([])
}));
vi.mock('@tanstack/svelte-query', async (importOriginal) => ({
	...(await importOriginal<typeof import('@tanstack/svelte-query')>()),
	useQueryClient: () => ({ invalidateQueries: vi.fn() })
}));
vi.mock('$lib/features/audit-log/application/queries', () => ({
	useAuditLog: () => ({
		data: { pages: [{ items: [], total: 0, capped: false }] },
		isLoading: false,
		isError: false,
		hasNextPage: false,
		isFetchingNextPage: false,
		fetchNextPage: vi.fn()
	})
}));
vi.mock('$lib/features/master-data', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/features/master-data')>()),
	useMasterData: () => query({ items: [] })
}));
vi.mock('$lib/features/shelters', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/features/shelters')>()),
	useShelter: () => query({ name: 'Riverside shelter', zones: [] })
}));
vi.mock('$lib/features/images', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/features/images')>()),
	useSaveImage: mutation
}));

const deployment = vi.hoisted(() => ({ status: undefined as unknown }));
vi.mock('$lib/features/deploy-modules', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/features/deploy-modules')>()),
	useModuleStatus: () => query(deployment.status)
}));
vi.mock('$lib/features/referrals', async () => ({
	EvacueeReferralsPanel: (await import('./__fixtures__/referrals-panel-stub.svelte')).default
}));

let instance: ReturnType<typeof mount> | null = null;

async function settle() {
	flushSync();
	await tick();
	flushSync();
}

async function openTab(tab: string) {
	langState.current = 'en';
	mockAuth.user = { name: 'staff-1', roles: ['shelter:SH002', 'SH002:shelter_manager'] };
	shelterStore.selectedShelterCode = 'SH002';
	page.url = new URL(`http://localhost/?tab=${tab}`) as unknown as typeof page.url;
	instance = mount(EvacueeProfilePage, { target: document.body, props: { evacueeId: me._id } });
	await settle();
	return document.body.querySelector('[role="tabpanel"]')!;
}
const openFamilyTab = () => openTab('family');

afterEach(async () => {
	if (instance) unmount(instance);
	instance = null;
	await new Promise((resolve) => setTimeout(resolve, 50));
	document.body.innerHTML = '';
	mockAuth.user = null;
	shelterStore.selectedShelterCode = undefined;
	langState.current = 'th';
	page.url = new URL('http://localhost/') as unknown as typeof page.url;
	vi.clearAllMocks();
});

describe('EvacueeProfilePage general tab', () => {
	it.each(['central', 'edge'] as const)('shows referrals on central only (%s)', async (profile) => {
		deployment.status = MODULE_STATUS_ANSWERS[profile];
		const panel = await openTab('general');
		expect(panel.textContent).toContain('Anna');
		expect(!!panel.querySelector('[data-testid="referrals-panel"]')).toBe(profile === 'central');
	});
});

describe('EvacueeProfilePage family tab', () => {
	it('lists who named this person as an emergency contact, with a profile link', async () => {
		const panel = await openFamilyTab();
		expect(panel.textContent).toContain('People who named this person as emergency contact');
		expect(panel.textContent).toContain('Matched on phone 089-111-2233 · 1 person');
		const link = [...panel.querySelectorAll('a')].find((a) => a.textContent?.includes('Berta'));
		expect(link?.getAttribute('href')).toBe(
			'/back-office/evacuee-management/edit/evacuee/evacuee:namer'
		);
	});

	it('shows the household members beside the household card, in design order', async () => {
		const panel = await openFamilyTab();
		const text = panel.textContent ?? '';
		const order = [
			'Household / family',
			'Household members HH-0142',
			'Emergency contact',
			'People who named this person'
		].map((heading) => text.indexOf(heading));
		expect(order.every((i) => i >= 0)).toBe(true);
		expect([...order].sort((a, b) => a - b)).toEqual(order);
		// The member list lives only in the members section now.
		expect(text.match(/Max Schmidt/g)).toHaveLength(1);
	});
});
