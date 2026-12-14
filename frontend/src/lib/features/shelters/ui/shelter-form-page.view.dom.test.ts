// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { QueryClient } from '@tanstack/svelte-query';
import type { ShelterSummary } from '../data/shelters.repository';
import Harness from './__fixtures__/shelter-form-page-harness.svelte';

// The real map needs WebGL; the probe only reports the `disabled` it was given.
vi.mock('./location-map-picker.svelte', () => import('./__fixtures__/map-picker-probe.svelte'));
vi.mock('$lib/features/audit-log', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/features/audit-log')>()),
	EntityHistory: (await import('./__fixtures__/empty-component.svelte')).default
}));
// A system admin: the delete and restore buttons are SA-only.
vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: { needsReauth: false, user: { name: 'sa01', roles: ['system_admin'] } }
}));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock('$app/forms', async (importOriginal) => ({
	...(await importOriginal<typeof import('$app/forms')>()),
	enhance: () => ({ destroy() {} })
}));
vi.mock('$app/navigation', () => ({
	goto: vi.fn(() => Promise.resolve()),
	beforeNavigate: vi.fn(),
	afterNavigate: vi.fn(),
	invalidateAll: vi.fn()
}));

const CODE = 'SH001';
let served: ShelterSummary;
vi.mock('../data/shelters.remote', () => ({
	SHELTER_REGISTRY_DB: 'registry',
	sheltersRepository: () => ({ getShelter: async () => served })
}));
// The view page reads the deleted shelter through the BFF (`include_deleted=1`).
vi.mock('../data/shelters.api', async (importOriginal) => ({
	...(await importOriginal<typeof import('../data/shelters.api')>()),
	getShelter: async () => served
}));

const doc = (over: Partial<ShelterSummary> = {}) =>
	({
		code: CODE,
		_rev: '1-a',
		name: 'ศูนย์เดิม',
		site_kind: 'evacuation_center',
		operation_status: 'standby',
		capacity: 100,
		location: { lat: 7.0, lng: 100.5 },
		common_areas: { sub_storage: [] },
		...over
	}) as unknown as ShelterSummary;

let instance: ReturnType<typeof mount> | null = null;
let client: QueryClient;

async function settle() {
	for (let i = 0; i < 4; i++) {
		await new Promise((r) => setTimeout(r, 0));
		flushSync();
		await tick();
	}
}

async function render(deletedView: boolean, allowSoftDelete = false) {
	client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	instance = mount(Harness, {
		target: document.body,
		props: { client, code: CODE, deletedView, allowSoftDelete }
	});
	await settle();
}

const probes = () => [...document.body.querySelectorAll<HTMLElement>('[data-testid="map-probe"]')];

afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	client.clear();
	document.body.innerHTML = '';
});

describe('ShelterFormPage — maps on the deleted shelter view (CR-277 FR-21)', () => {
	it('locks every map: a fieldset does not stop map clicks or marker drags', async () => {
		served = doc({ deleted_at: '2026-12-14T00:00:00.000Z' } as Partial<ShelterSummary>);
		await render(true);
		expect(probes().length).toBeGreaterThan(0);
		for (const p of probes()) expect(p.dataset.disabled).toBe('true');
	});

	it('leaves the maps editable on the edit page', async () => {
		served = doc();
		await render(false);
		expect(probes().length).toBeGreaterThan(0);
		for (const p of probes()) expect(p.dataset.disabled).toBe('false');
	});
});

describe('ShelterFormPage — delete on a phone (CR-277 FR-22)', () => {
	const mobileDelete = () =>
		document.body.querySelector(
			'[data-testid="shelter-mobile-menu"] [data-testid="soft-delete-shelter-mobile"]'
		);

	it('puts "ลบศูนย์" in the phone menu card, since the header is desktop-only', async () => {
		served = doc();
		await render(false, true);
		expect(mobileDelete()?.textContent).toContain('ลบศูนย์');
	});

	it('has no delete on a page that does not allow it, nor on the deleted view', async () => {
		served = doc();
		await render(false, false);
		expect(mobileDelete()).toBeNull();
		unmount(instance!);
		document.body.innerHTML = '';

		served = doc({ deleted_at: '2026-12-14T00:00:00.000Z' } as Partial<ShelterSummary>);
		await render(true, true);
		expect(mobileDelete()).toBeNull();
	});
});
