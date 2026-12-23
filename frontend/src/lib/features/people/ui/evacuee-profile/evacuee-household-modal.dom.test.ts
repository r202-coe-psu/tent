// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { readable } from 'svelte/store';
import { langState } from '$lib/states/i18n.svelte';
import type { Evacuee, Household } from '../../domain/people';
import EvacueeHouseholdModal from './evacuee-household-modal.svelte';

// superForm reads the SvelteKit page store, which does not exist outside a request.
vi.mock('$app/stores', () => ({
	page: readable({
		url: new URL('http://localhost/'),
		params: {},
		route: { id: null },
		status: 200,
		error: null,
		data: {},
		form: undefined,
		state: {}
	}),
	navigating: readable(null),
	updated: Object.assign(readable(false), { check: async () => false })
}));
vi.mock('svelte-sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
// The search box queries evacuees through TanStack Query; serve an empty result instead.
vi.mock('../../application/queries', async (importOriginal) => ({
	...(await importOriginal<typeof import('../../application/queries')>()),
	useSearchEvacuees: () => ({ data: [], isFetching: false })
}));

// The QR search modal (mounted hidden) grabs the client only to invalidate after a scan.
vi.mock('@tanstack/svelte-query', async (importOriginal) => ({
	...(await importOriginal<typeof import('@tanstack/svelte-query')>()),
	useQueryClient: () => ({ invalidateQueries: vi.fn() })
}));

const household = {
	_id: 'household:hh-1',
	type: 'household',
	label: 'HH-0142',
	head_evacuee_id: null,
	status: 'checked_in'
} as Household;

const member = { _id: 'evacuee:a', household_id: household._id } as Evacuee;
const loner = { _id: 'evacuee:b', household_id: null } as Evacuee;

let instance: ReturnType<typeof mount> | null = null;

async function open(
	evacuee: Evacuee,
	memberCount: number | undefined,
	language: 'th' | 'en',
	family: Household = household,
	onSave: (data: unknown) => Promise<void> = async () => {}
) {
	langState.current = language;
	instance = mount(EvacueeHouseholdModal, {
		target: document.body,
		props: {
			show: true,
			evacuee,
			households: [family],
			memberCount,
			onClose: () => {},
			onSave
		}
	});
	flushSync();
	await tick();
	return document.body.querySelector('[role="dialog"]')?.textContent ?? '';
}

afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
	langState.current = 'th';
});

describe('EvacueeHouseholdModal header', () => {
	it('is titled "manage household" with the household label and member count', async () => {
		const text = await open(member, 4, 'th');
		expect(text).toContain('จัดการครัวเรือน');
		expect(text).toContain('ครัวเรือน HH-0142 · สมาชิก 4 คน');
	});

	it('speaks English when the staff language is EN', async () => {
		const text = await open(member, 4, 'en');
		expect(text).toContain('Manage household');
		expect(text).toContain('Household HH-0142 · 4 members');
	});

	it('falls back to the generic description without a household', async () => {
		const text = await open(loner, undefined, 'th');
		expect(text).toContain('สมาชิกและหัวหน้าครัวเรือน');
	});
});

describe('EvacueeHouseholdModal main contact', () => {
	const headCheckbox = () => document.body.querySelector<HTMLButtonElement>('[role="checkbox"]')!;

	it('can be set for an open family but not for one that is closed', async () => {
		await open(member, 1, 'th');
		expect(headCheckbox().disabled).toBe(false);
		unmount(instance!);
		document.body.innerHTML = '';

		await open(member, 1, 'th', { ...household, status: 'cancelled' });
		expect(headCheckbox().disabled).toBe(true);
	});

	it('does not ask for a main contact change on a closed family', async () => {
		const onSave = vi.fn(async () => {});
		const closed = {
			...household,
			status: 'cancelled',
			head_evacuee_id: member._id
		} as Household;
		await open(member, 1, 'th', closed, onSave);
		[...document.body.querySelectorAll<HTMLButtonElement>('button')]
			.find((b) => b.textContent?.trim() === 'บันทึก')!
			.click();
		await vi.waitFor(() =>
			expect(onSave).toHaveBeenCalledWith({ householdId: household._id, setAsHead: false })
		);
	});
});
