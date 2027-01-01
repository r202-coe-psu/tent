// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type * as SvelteQuery from '@tanstack/svelte-query';

/** The two lists the search waits for; each test decides which one arrives first. */
const pending = vi.hoisted(() => ({
	evacuees: Promise.withResolvers<unknown[]>(),
	volunteers: Promise.withResolvers<unknown[]>()
}));

vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@tanstack/svelte-query', async (importOriginal) => {
	const original = await importOriginal<typeof SvelteQuery>();
	const client = new original.QueryClient({ defaultOptions: { queries: { retry: false } } });
	return { ...original, useQueryClient: () => client };
});
vi.mock('$lib/features/people', async () => {
	const { createQuery, useQueryClient } = await import('@tanstack/svelte-query');
	return {
		useSearchEvacuees: (query: () => string, enabled: () => boolean) =>
			createQuery(
				() => ({
					queryKey: ['evacuees', query()],
					queryFn: () => pending.evacuees.promise,
					enabled: enabled()
				}),
				useQueryClient
			),
		lookupEvacueeByScanCode: vi.fn(),
		readEvacueeQrPrints: vi.fn()
	};
});
vi.mock('$lib/features/volunteers', async () => {
	const { createQuery, useQueryClient } = await import('@tanstack/svelte-query');
	return {
		lookupVolunteerByScanCode: vi.fn(),
		useVolunteers: () =>
			createQuery(
				() => ({ queryKey: ['volunteers'], queryFn: () => pending.volunteers.promise }),
				useQueryClient
			)
	};
});
vi.mock('$lib/features/users', () => ({ resolveStaffCard: vi.fn() }));
vi.mock('$lib/components/camera-code-scanner.svelte', () => ({ default: () => {} }));

import { useQueryClient } from '@tanstack/svelte-query';
import RecipientSearchPicker from './RecipientSearchPicker.svelte';

const EVACUEE = { _id: 'evacuee:1', first_name: 'สุนิตา', last_name: 'บางค้างพลู' };

let instance: ReturnType<typeof mount> | null = null;

async function settle() {
	await new Promise((resolve) => setTimeout(resolve, 20));
	flushSync();
}

async function searchBeforeListsArrive() {
	pending.evacuees = Promise.withResolvers();
	pending.volunteers = Promise.withResolvers();
	instance = mount(RecipientSearchPicker, { target: document.body, props: {} });
	flushSync();
	const input = document.getElementById('recipient-search-input') as HTMLInputElement;
	input.value = EVACUEE.first_name;
	input.dispatchEvent(new Event('input', { bubbles: true }));
	await settle();
	expect(document.body.textContent).toContain('กำลังค้นหา...');
}

afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	useQueryClient().clear();
	document.body.innerHTML = '';
});

describe('RecipientSearchPicker name search', () => {
	it.each([
		['volunteers', 'evacuees'],
		['evacuees', 'volunteers']
	] as const)('shows the evacuee when the %s arrive before the %s', async (first, second) => {
		await searchBeforeListsArrive();

		const lists = { evacuees: [EVACUEE], volunteers: [] };
		pending[first].resolve(lists[first]);
		await settle();
		pending[second].resolve(lists[second]);
		await settle();

		expect(document.body.textContent).not.toContain('กำลังค้นหา...');
		expect(document.body.textContent).toContain(EVACUEE.last_name);
	});
});
