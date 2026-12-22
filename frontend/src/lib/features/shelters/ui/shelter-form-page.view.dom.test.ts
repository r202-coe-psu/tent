// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { QueryClient } from '@tanstack/svelte-query';
import type { ShelterSummary } from '../data/shelters.repository';
import Harness from './__fixtures__/shelter-form-page-harness.svelte';
import { toast } from 'svelte-sonner';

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
const previewMock = vi.hoisted(() => vi.fn());
vi.mock('../data/shelters.api', async (importOriginal) => ({
	...(await importOriginal<typeof import('../data/shelters.api')>()),
	getShelter: async () => served,
	getShelterClosePreview: previewMock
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

describe('ShelterFormPage — nothing on the deleted shelter view edits (CR-277 FR-21)', () => {
	const CONTROLS =
		'input, select, textarea, button, [contenteditable="true"], [role="switch"], [role="checkbox"], [role="combobox"], [role="radio"]';
	const isEnabled = (el: Element) =>
		!(el as HTMLButtonElement).disabled &&
		!el.closest('fieldset:disabled') &&
		el.getAttribute('aria-disabled') !== 'true' &&
		!el.hasAttribute('data-disabled');
	const enabledControls = () => [...document.body.querySelectorAll(CONTROLS)].filter(isEnabled);
	const label = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();

	// Moving between tabs and sections, and restoring, are the only things left to do.
	const NAVIGATION = [
		'ข้อมูลทั่วไป',
		'ตั้งค่าฟีเจอร์',
		'จุดบริการ',
		'ข้อมูลสถานที่',
		'ข้อมูลนโยบาย',
		'จุดแจกอาหาร',
		'จุดเก็บของ / คลัง',
		'จุดจอดรถ'
	];
	const isNavigationOrRestore = (el: Element) =>
		el.tagName === 'BUTTON' &&
		(NAVIGATION.includes(label(el)) ||
			el.matches('[data-testid^="mobile-section-"]') ||
			label(el) === 'กู้คืนศูนย์' ||
			label(el) === 'ลบถาวร');

	it('locks every field, switch and select on every tab; only navigation, restore and hard delete stay', async () => {
		served = doc({ deleted_at: '2026-12-14T00:00:00.000Z' } as Partial<ShelterSummary>);
		await render(true, true);

		const left = enabledControls().filter((el) => !isNavigationOrRestore(el));
		expect(left.map((el) => `${el.tagName} ${label(el)}`)).toEqual([]);
		expect(
			[...document.body.querySelectorAll('button')].some((b) => label(b).includes('บันทึก'))
		).toBe(false);
	});

	it('leaves the same fields editable on the edit page (the check above is not vacuous)', async () => {
		served = doc();
		await render(false, true);

		const fields = enabledControls().filter((el) => el.matches('input, select, textarea'));
		expect(fields.length).toBeGreaterThan(10);
	});
});

describe('ShelterFormPage — "ลบศูนย์" with people still in the shelter (CR-277 FR-23, lead review)', () => {
	const dialogTitles = () =>
		[
			...document.body.querySelectorAll('[data-slot="alert-dialog-title"], [role="alertdialog"] h2')
		].map((el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim());
	const pressDelete = async () => {
		document.body.querySelector<HTMLButtonElement>('[data-testid="soft-delete-shelter"]')!.click();
		await settle();
	};

	it('goes straight to the close dialog, without a delete dialog that can only say "close first"', async () => {
		previewMock.mockResolvedValue({ total: 404, by_status: { active: 233, pre_registered: 171 } });
		served = doc();
		await render(false, true);

		await pressDelete();

		expect(previewMock).toHaveBeenCalledWith(CODE);
		expect(dialogTitles().some((t) => t.startsWith('ยืนยันปิดศูนย์'))).toBe(true);
		expect(dialogTitles().some((t) => t.startsWith('ยืนยันลบศูนย์'))).toBe(false);
		expect(vi.mocked(toast.info)).toHaveBeenCalledWith(expect.stringContaining('404 คน'));
	});

	it('asks to confirm the delete when nobody is left', async () => {
		previewMock.mockResolvedValue({ total: 0, by_status: {} });
		served = doc();
		await render(false, true);

		await pressDelete();

		expect(dialogTitles().some((t) => t.startsWith('ยืนยันลบศูนย์'))).toBe(true);
		expect(dialogTitles().some((t) => t.startsWith('ยืนยันปิดศูนย์'))).toBe(false);
		expect(document.body.querySelector('[data-testid="confirm-soft-delete"]')).not.toBeNull();
	});
});

describe('ShelterFormPage — "ลบถาวร" on the deleted shelter view (CR-277 FR-21)', () => {
	it('offers hard delete beside restore for a deleted shelter only', async () => {
		served = doc({ deleted_at: '2026-12-14T00:00:00.000Z' } as Partial<ShelterSummary>);
		await render(true, true);
		expect(document.body.querySelector('[data-testid="hard-delete-shelter"]')).not.toBeNull();
	});

	it('has no hard delete on the edit page of a live shelter', async () => {
		served = doc();
		await render(false, true);
		expect(document.body.querySelector('[data-testid="hard-delete-shelter"]')).toBeNull();
	});
});
