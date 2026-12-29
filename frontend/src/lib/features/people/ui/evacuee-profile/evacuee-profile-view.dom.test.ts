// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRawSnippet, flushSync, mount, tick, unmount } from 'svelte';
import { toast } from 'svelte-sonner';
import { goto } from '$app/navigation';
import { page } from '$app/state';
import { langState } from '$lib/states/i18n.svelte';
import { shelterStore } from '$lib/stores/shelter.svelte';
import { getTranslation } from '$lib/utils/i18n';
import type { Evacuee } from '../../domain/people';
import { EVACUEE_PROFILE_I18N } from '../_constants/evacuee-profile.i18n';
import EvacueeProfileView from './evacuee-profile-view.svelte';

const mockAuth = vi.hoisted(() => ({
	user: null as { name: string; roles: string[] } | null,
	ensureInitialized: async () => {}
}));

vi.mock('$lib/stores/auth.svelte', () => ({ authStore: mockAuth }));
vi.mock('svelte-sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('$app/navigation', () => ({
	goto: vi.fn(),
	replaceState: vi.fn(),
	beforeNavigate: vi.fn(),
	invalidateAll: vi.fn()
}));
vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
vi.mock('$app/state', () => ({
	page: { url: new URL('http://localhost/'), params: {}, route: { id: null } }
}));

const evacuee = {
	_id: 'evacuee:test-123',
	_rev: '1-abc',
	type: 'evacuee',
	schema_v: 9,
	first_name: 'Anna',
	last_name: 'Schmidt',
	gender: 'female',
	age: 40,
	country: 'GERMANY',
	phone: null,
	vulnerable_groups: [],
	special_needs: [],
	current_stay: { status: 'active', zone: 'A', since: '2026-09-02T10:00:00.000Z' },
	privacy: { search_excluded: false },
	registered_via: 'staff',
	household_id: null,
	shelter_code: 'SH002',
	created_at: '2026-09-02T10:00:00.000Z',
	created_by: 'staff-1',
	updated_at: '2026-09-02T10:00:00.000Z'
} as Evacuee;

// The view builds a dozen TanStack hooks on mount and needs no QueryClient here — serve fixed results.
const { query, mutation, family } = vi.hoisted(() => ({
	family: { household: null as unknown, members: { data: [], isError: false } as object },
	query: <T>(data: T) => ({ data, isPending: false, isLoading: false, error: null }),
	mutation: () => ({ mutateAsync: vi.fn(async () => ({})), isPending: false })
}));

// Mock at the hooks module: the barrel re-exports it, and the privacy card imports it directly.
vi.mock('../../application/queries', async (importOriginal) => ({
	...(await importOriginal<typeof import('../../application/queries')>()),
	useEvacuee: () => query(family.household ? { ...evacuee, household_id: 'household:1' } : evacuee),
	useHousehold: () => query(family.household),
	useHouseholds: () => query([]),
	useHouseholdMembers: () => ({ ...query([]), ...family.members }),
	useMedicalByEvacuee: () => query(null),
	useScreeningsByEvacuee: () => query([]),
	useMovementsByEvacuee: () => query([]),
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
vi.mock('../../application/evacuee-qr-prints', () => ({ useEvacueeQrPrints: () => query([]) }));
// The QR modal (always mounted for writers) grabs the client only to invalidate after a print.
vi.mock('@tanstack/svelte-query', async (importOriginal) => ({
	...(await importOriginal<typeof import('@tanstack/svelte-query')>()),
	useQueryClient: () => ({ invalidateQueries: vi.fn() })
}));
// The health card's master-data queries need a QueryClient; serve empty results instead.
// Managers see the CR-260 edit-history panel; give it an empty history instead of a QueryClient.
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

const OVERRIDE_STATUSES = [
	'pre_registered',
	'kiosk_registered',
	'arriving',
	'active',
	'room_confirmed',
	'temporary_leave',
	'transferred',
	'checked_out',
	'deceased',
	'cancelled'
] as const;

let instance: ReturnType<typeof mount> | null = null;

async function settle() {
	flushSync();
	await tick();
	flushSync();
}

const labelOf = (status: (typeof OVERRIDE_STATUSES)[number]) =>
	getTranslation(EVACUEE_PROFILE_I18N, 'en').view.status[status].label;

/** Mount the real profile view as `roles` working in SH002, open "change status", return the radio labels. */
async function openStatusModalAs(roles: string[]): Promise<string[]> {
	langState.current = 'en';
	mockAuth.user = { name: 'staff-1', roles };
	shelterStore.selectedShelterCode = 'SH002';
	instance = mount(EvacueeProfileView, {
		target: document.body,
		props: { evacueeId: evacuee._id, readonly: false }
	});
	await settle();
	const buttonWith = (text: string) =>
		[...document.body.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
			b.textContent?.includes(text)
		);
	buttonWith('Actions')!.click();
	await settle();
	const changeStatus = buttonWith('Change status');
	expect(changeStatus, 'the "Change status" button is rendered').toBeDefined();
	changeStatus!.click();
	await settle();
	return [...document.body.querySelectorAll<HTMLElement>('[role="radio"]')].map(
		(el) => el.textContent?.trim() ?? ''
	);
}

afterEach(async () => {
	if (instance) unmount(instance);
	instance = null;
	// bits-ui body-scroll-lock cleans up on a 24ms timer; let it run before the env tears down
	await new Promise((resolve) => setTimeout(resolve, 50));
	document.body.innerHTML = '';
	mockAuth.user = null;
	shelterStore.selectedShelterCode = undefined;
	langState.current = 'th';
	vi.clearAllMocks();
});

describe('EvacueeProfileView change-status modal (canRevertStatus)', () => {
	it('opens for a shelter manager of the current shelter and offers the full override set', async () => {
		// Several shelters means compound capability roles (a flat `shelter_manager` only counts with one scope).
		const labels = await openStatusModalAs([
			'shelter:SH001',
			'shelter:SH002',
			'SH001:shelter_manager',
			'SH002:shelter_manager'
		]);
		for (const status of OVERRIDE_STATUSES) {
			expect(
				labels.some((l) => l.includes(labelOf(status))),
				status
			).toBe(true);
		}
		expect(labels).toHaveLength(OVERRIDE_STATUSES.length);
	});

	it('opens for registration staff without offering revert targets', async () => {
		const labels = await openStatusModalAs([
			'shelter:SH001',
			'shelter:SH002',
			'SH002:registration_staff'
		]);
		const offered = (status: (typeof OVERRIDE_STATUSES)[number]) =>
			labels.some((l) => l.includes(labelOf(status)));
		expect(labels.length).toBeGreaterThan(0);
		expect(offered('temporary_leave')).toBe(true);
		expect(offered('checked_out')).toBe(true);
		expect(offered('arriving')).toBe(false);
		expect(offered('pre_registered')).toBe(false);
	});

	it('offers the full override set to a system admin', async () => {
		const labels = await openStatusModalAs(['system_admin']);
		expect(labels).toHaveLength(OVERRIDE_STATUSES.length);
	});
});

const MANAGER_ROLES = ['shelter:SH002', 'SH002:shelter_manager'];
const REGISTRATION_ROLES = ['shelter:SH002', 'SH002:registration_staff'];

/** Mount the real profile view in English as `roles`; `props` injects feature panels. */
async function mountView(roles: string[], props: Record<string, unknown> = {}) {
	langState.current = 'en';
	mockAuth.user = { name: 'staff-1', roles };
	shelterStore.selectedShelterCode = 'SH002';
	instance = mount(EvacueeProfileView, {
		target: document.body,
		props: { evacueeId: evacuee._id, readonly: false, ...props }
	});
	await settle();
}

const tabLabels = () =>
	[...document.body.querySelectorAll<HTMLElement>('[role="tab"]')].map((el) =>
		el.getAttribute('aria-label')
	);
const selectedTab = () =>
	document.body
		.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
		?.getAttribute('aria-label');
const panelText = () => document.body.querySelector('[role="tabpanel"]')?.textContent ?? '';
const clickTab = async (label: string) => {
	[...document.body.querySelectorAll<HTMLElement>('[role="tab"]')]
		.find((el) => el.getAttribute('aria-label') === label)!
		.click();
	await settle();
};

describe('EvacueeProfileView folder tabs', () => {
	afterEach(() => {
		page.url = new URL('http://localhost/') as unknown as typeof page.url;
	});

	it('shows the top header with QR and actions instead of a left identity rail', async () => {
		await mountView(MANAGER_ROLES);
		const headerButtons = [...document.body.querySelectorAll('header button')].map((b) =>
			b.textContent?.trim()
		);

		expect(headerButtons).toContain('Evacuee QR');
		expect(headerButtons).toContain('Actions');
		expect(document.body.querySelector('aside')).toBeNull();
		expect(document.body.querySelector('header h1')?.textContent).toContain('Anna');
	});

	it('opens on the general tab with the personal card and change history', async () => {
		await mountView(MANAGER_ROLES);

		expect(selectedTab()).toBe('General');
		expect(panelText()).toContain('Personal information');
		expect(panelText()).toContain('ประวัติการแก้ไข');
		expect(panelText()).not.toContain('Blood group');
	});

	it('switches panel and mirrors the tab into the URL without navigating', async () => {
		await mountView(MANAGER_ROLES);

		await clickTab('Health');

		expect(selectedTab()).toBe('Health');
		expect(panelText()).toContain('Blood group');
		expect(goto).toHaveBeenCalledWith('/?tab=health', {
			replaceState: true,
			keepFocus: true,
			noScroll: true
		});
	});

	it('opens the tab named by ?tab= on load', async () => {
		page.url = new URL('http://localhost/?tab=family') as unknown as typeof page.url;
		await mountView(MANAGER_ROLES);

		expect(selectedTab()).toBe('Family and contacts');
		expect(panelText()).toContain('Emergency contact');
	});

	it('hides the incidents tab from staff without incident access', async () => {
		await mountView(REGISTRATION_ROLES);

		expect(tabLabels()).not.toContain('Incident log');
		expect(tabLabels()).toHaveLength(5);
	});

	it('shows the incidents tab to a shelter manager', async () => {
		await mountView(MANAGER_ROLES);

		expect(tabLabels()).toContain('Incident log');
	});

	it('hides the incidents tab from a manager of another shelter than the one being viewed', async () => {
		// Viewing in SH002 (mountView selects it) while only managing SH001.
		await mountView([
			'shelter:SH001',
			'shelter:SH002',
			'SH001:shelter_manager',
			'SH002:registration_staff'
		]);

		expect(tabLabels()).not.toContain('Incident log');
	});

	it('hides the incidents tab from a security officer of another shelter', async () => {
		await mountView([
			'shelter:SH001',
			'shelter:SH002',
			'SH001:security_officer',
			'SH002:registration_staff'
		]);

		expect(tabLabels()).not.toContain('Incident log');
	});

	it('shows the incidents tab to the manager of the viewed shelter among several', async () => {
		await mountView([
			'shelter:SH001',
			'shelter:SH002',
			'SH001:registration_staff',
			'SH002:shelter_manager'
		]);

		expect(tabLabels()).toContain('Incident log');
	});

	it('shows an empty state on the food tab until a panel is injected', async () => {
		await mountView(MANAGER_ROLES);

		await clickTab('Meals');

		expect(panelText()).toContain('No data yet');
	});

	it('renders an injected food panel with the loaded evacuee', async () => {
		const foodPanel = createRawSnippet<[{ evacuee: Evacuee }]>((slot) => ({
			render: () => `<p>meals of ${slot().evacuee.first_name}</p>`
		}));
		await mountView(MANAGER_ROLES, { foodPanel });

		await clickTab('Meals');

		expect(panelText()).toContain('meals of Anna');
		expect(panelText()).not.toContain('No data yet');
	});
});

describe('EvacueeProfileView household members (#1780)', () => {
	afterEach(() => {
		family.household = null;
		family.members = { data: [], isError: false };
	});

	async function openFamilyTab(members: object) {
		family.household = { _id: 'household:1', label: 'HH-1', head_evacuee_id: evacuee._id };
		family.members = members;
		langState.current = 'en';
		mockAuth.user = { name: 'staff-1', roles: ['shelter_manager', 'shelter:SH002'] };
		shelterStore.selectedShelterCode = 'SH002';
		instance = mount(EvacueeProfileView, {
			target: document.body,
			props: { evacueeId: evacuee._id, readonly: false }
		});
		await settle();
		[...document.body.querySelectorAll<HTMLElement>('[role="tab"]')]
			.find((tab) => tab.textContent?.includes('Famil'))!
			.click();
		await settle();
		return document.body.textContent ?? '';
	}

	it('says the members could not be loaded when the read failed', async () => {
		const text = await openFamilyTab({ data: undefined, isError: true });
		expect(text).toContain('Could not load the member list');
		expect(text).not.toContain('0 members');
	});

	const retryButton = () =>
		[...document.body.querySelectorAll<HTMLButtonElement>('[role="alert"] button')].find((b) =>
			b.textContent?.includes('Retry')
		);

	it('loads the members again when Retry is pressed', async () => {
		const refetch = vi.fn();
		await openFamilyTab({ data: undefined, isError: true, isFetched: true, refetch });
		expect(retryButton()?.disabled).toBe(false);
		retryButton()!.click();
		expect(refetch).toHaveBeenCalledOnce();
	});

	it('keeps the page and the error box while a failed first load is retried', async () => {
		// TanStack puts a query with no data back to pending on refetch, so isError is false here.
		const text = await openFamilyTab({
			data: undefined,
			isError: false,
			isPending: true,
			isLoading: true,
			isFetching: true,
			isFetched: true
		});
		expect(text).toContain('Could not load the member list');
		expect(text).not.toContain('0 members');
		expect(retryButton()?.disabled).toBe(true);
	});

	it('keeps the members already loaded when only a refresh failed', async () => {
		const text = await openFamilyTab({ data: [evacuee], isError: true });
		expect(text).toContain('1 members');
		expect(text).not.toContain('Could not load the member list');
	});
});

describe('EvacueeProfileView saving an edit modal', () => {
	const dialog = () => document.body.querySelector('[role="dialog"]');
	/** The desktop footer's save button, whatever its label is while saving. */
	const saveButton = () => [...dialog()!.querySelectorAll<HTMLButtonElement>('button')].at(-1)!;

	async function savePersonal() {
		await mountView(MANAGER_ROLES);
		document.body
			.querySelector<HTMLButtonElement>('button[aria-label="Edit personal information"]')!
			.click();
		await settle();
		saveButton().click();
		await vi.waitFor(() => expect(toast.success).toHaveBeenCalled());
	}

	it('closes the modal once saved', async () => {
		await savePersonal();

		await vi.waitFor(() => expect(dialog()).toBeNull());
	});
});
