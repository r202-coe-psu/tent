// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';

const state = vi.hoisted(() => ({
	masters: [] as unknown[],
	override: null as unknown,
	createOverride: vi.fn().mockResolvedValue(undefined)
}));

const mutation = (mutateAsync = vi.fn()) => ({ mutateAsync, isPending: false });

vi.mock('$lib/stores/auth.svelte', () => ({ authStore: { user: { name: 'sm01', roles: [] } } }));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../application/queries', async (importOriginal) => ({
	...(await importOriginal<typeof import('../application/queries')>()),
	useAllMasterProfiles: () => ({ data: state.masters, isLoading: false }),
	useActiveSopOverride: () => ({ data: state.override, isLoading: false })
}));
vi.mock('../application/use-create-version', async (importOriginal) => ({
	...(await importOriginal<typeof import('../application/use-create-version')>()),
	useCreateInitialOverride: () => mutation(state.createOverride),
	useSetMasterActive: () => mutation(),
	useSetOverrideInactive: () => mutation()
}));

import SphereParametersSheet from './sphere-parameters-sheet.svelte';

const ratios = { people_per_tap: '80' };
const master = {
	_id: 'sop_profile:sphere:1',
	type: 'sop_profile',
	name: 'Sphere',
	slug: 'sphere',
	version: 1,
	active: true,
	ratios
};

let component: ReturnType<typeof mount> | undefined;

beforeEach(() => {
	state.masters = [master];
	state.override = null;
	state.createOverride.mockClear();
});

afterEach(() => {
	if (component) unmount(component);
	component = undefined;
	document.body.innerHTML = '';
});

async function render(props: { isSA?: boolean; canEditOverride?: boolean }) {
	component = mount(SphereParametersSheet, {
		target: document.body,
		props: { open: true, shelterCode: 'SH001', ...props }
	});
	flushSync();
	await tick();
}

const button = (label: string) =>
	[...document.querySelectorAll('button')].find((b) => b.textContent?.trim().includes(label));

async function click(label: string) {
	button(label)!.click();
	flushSync();
	await tick();
}

describe('SphereParametersSheet', () => {
	it('shows the active master ratios without edit controls to a viewer', async () => {
		await render({});
		expect(document.body.textContent).toContain('ตัวคูณมาตรฐานดำรงชีพ');
		expect(document.body.textContent).toContain('80');
		expect(document.querySelector('#master-profile')).toBeNull();
		expect(button('แก้ไขพารามิเตอร์')).toBeUndefined();

		await click('ปรับแต่งเฉพาะศูนย์');
		expect(button('สร้างค่าปรับแต่งเฉพาะศูนย์')).toBeUndefined();
	});

	it('lets a shelter manager start an override from the active master', async () => {
		await render({ canEditOverride: true });
		await click('ปรับแต่งเฉพาะศูนย์');
		await click('สร้างค่าปรับแต่งเฉพาะศูนย์');
		expect(state.createOverride).toHaveBeenCalledWith({
			name: 'Sphere',
			ratios,
			ctx: { shelterCode: 'SH001', createdBy: 'sm01', base_profile_id: master._id }
		});
	});

	it('gives system admins the master profile controls', async () => {
		await render({ isSA: true, canEditOverride: true });
		expect(document.querySelector('#master-profile')).not.toBeNull();
		expect(button('แก้ไขพารามิเตอร์')).toBeDefined();
	});

	it('offers the first master profile to a system admin when none exists', async () => {
		state.masters = [];
		await render({ isSA: true, canEditOverride: true });
		expect(button('สร้าง Master Profile แรก')).toBeDefined();
	});
});
