// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRawSnippet, flushSync, mount, unmount } from 'svelte';
import { shelterStore } from '$lib/stores/shelter.svelte';
import Layout from './+layout.svelte';

const mocks = vi.hoisted(() => ({
	pathname: '/onsite',
	roles: [] as string[]
}));

vi.mock('$app/state', () => ({
	page: {
		get url() {
			return new URL(`http://localhost${mocks.pathname}`);
		}
	}
}));
vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: {
		get user() {
			return { roles: mocks.roles };
		}
	}
}));
vi.mock('$lib/components/shelter-navbar.svelte', () => ({ default: () => {} }));

let instance: ReturnType<typeof mount> | null = null;

afterEach(async () => {
	if (instance) await unmount(instance);
	instance = null;
	shelterStore.selectedShelterCode = undefined;
	document.body.innerHTML = '';
});

function render(pathname: string, roles: string[]) {
	mocks.pathname = pathname;
	mocks.roles = roles;
	shelterStore.selectedShelterCode = 'SH001';
	instance = mount(Layout, {
		target: document.body,
		props: {
			data: {} as never,
			params: {} as never,
			children: createRawSnippet(() => ({ render: () => '<div></div>' }))
		}
	});
	flushSync();
	const root = document.body.querySelector<HTMLElement>('[style*="--onsite-sticky-top"]')!;
	return {
		navbarHiddenAtLg: root.querySelector('.lg\\:hidden') !== null,
		switchers: root.querySelectorAll('button[aria-label^="TH"]').length,
		stickyTop: root.style.getPropertyValue('--onsite-sticky-top'),
		lgStickyTop: root.style.getPropertyValue('--onsite-sticky-top-lg')
	};
}

const MANAGER = ['shelter:SH001', 'SH001:shelter_manager'];
const REGISTRAR = ['shelter:SH001', 'SH001:registration_staff'];

describe('onsite chrome with the staff sidebar (#1628)', () => {
	it.each([
		['/onsite', '3.25rem', '2.25rem'],
		['/onsite/people', '5.5rem', '2.25rem'],
		['/onsite/people/new', '7.25rem', '4rem']
	])('%s: swaps ShelterNavbar for one switcher at lg', (path, stickyTop, lgStickyTop) => {
		expect(render(path, MANAGER)).toEqual({
			navbarHiddenAtLg: true,
			switchers: 1,
			stickyTop,
			lgStickyTop
		});
	});

	it.each([
		['/onsite', '3.25rem'],
		['/onsite/people', '5.5rem'],
		['/onsite/people/new', '7.25rem']
	])('%s: is unchanged for a role without the sidebar', (path, stickyTop) => {
		expect(render(path, REGISTRAR)).toEqual({
			navbarHiddenAtLg: false,
			switchers: 0,
			stickyTop,
			lgStickyTop: stickyTop
		});
	});
});
