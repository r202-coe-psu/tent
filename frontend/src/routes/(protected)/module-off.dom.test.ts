// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRawSnippet, mount, tick, unmount } from 'svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { MODULE_STATUS_ANSWERS } from '$lib/testing/module-status-answers';
import QueryHost from '$lib/testing/query-host.svelte';

const nav = vi.hoisted(() => ({ pathname: '/portal' }));
const auth = vi.hoisted(() => ({ markNeedsReauth: vi.fn(), logout: vi.fn() }));
const Nothing = vi.hoisted(() => () => {});

vi.mock('$app/state', () => ({
	page: {
		get url() {
			return new URL(nav.pathname, 'http://localhost');
		}
	}
}));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
vi.mock('$lib/db/staff-couch-sync', () => ({
	invalidateQueriesAfterReauth: vi.fn(),
	startStaffCouchSync: () => ({ stop() {} })
}));
vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: {
		user: { name: 'somchai', roles: ['shelter:SH001', 'SH001:warehouse_staff'] },
		isAuthenticated: true,
		needsReauth: false,
		...auth
	}
}));
vi.mock('$lib/features/login', () => ({ SessionExpiredModal: Nothing }));
vi.mock('$lib/components/ConnectionBanner.svelte', () => ({ default: Nothing }));
vi.mock('$lib/components/backoffice-navbar.svelte', () => ({ default: Nothing }));
vi.mock('$lib/components/language-switcher.svelte', () => ({ default: Nothing }));
vi.mock('$lib/components/staff-account-menu.svelte', () => ({ default: Nothing }));

import Layout from './+layout.svelte';

const M6 = '/back-office/onedata/m6';
const children = createRawSnippet(() => ({ render: () => '<p>PAGE</p>' }));

let app: ReturnType<typeof mount>;

function open(pathname: string, answer: () => Promise<Response>) {
	nav.pathname = pathname;
	vi.stubGlobal('fetch', vi.fn(answer));
	app = mount(QueryHost, {
		target: document.body,
		props: {
			component: Layout,
			props: { data: { queryClient: new QueryClient() }, params: {}, children }
		}
	});
}
const json = (body: unknown, status = 200) => Response.json(body, { status });
const text = () => document.body.textContent ?? '';
/** Long enough for the answer to be read and shown. */
const settled = async () => {
	await new Promise((done) => setTimeout(done, 20));
	await tick();
};

beforeEach(() => vi.clearAllMocks());
afterEach(async () => {
	await unmount(app);
	vi.unstubAllGlobals();
});

describe('the URL of a module that is off', () => {
	it('shows a page that says so, with a way back, and not the page itself', async () => {
		open(M6, async () => json(MODULE_STATUS_ANSWERS.edge));

		await vi.waitFor(() => expect(text()).toContain('ไม่เปิดใช้ที่เครื่องนี้'));
		expect(text()).not.toContain('PAGE');
		expect(document.querySelector('main a')?.getAttribute('href')).toBe('/portal');
		// `/back-office` brings its own bar, which is gone with the page.
		expect(document.querySelector('header')).not.toBeNull();
	});

	it.each([
		['the module is on', M6, async () => json(MODULE_STATUS_ANSWERS.central)],
		['the page has no module', '/back-office/supply', async () => json(MODULE_STATUS_ANSWERS.edge)],
		['the answer is still on its way', M6, () => new Promise<Response>(() => {})],
		['FastAPI is down', M6, async () => json({ error: {} }, 503)],
		['the session is refused', M6, async () => json({ error: {} }, 401)],
		['there is no network', M6, () => Promise.reject(new TypeError('Failed to fetch'))]
	])('shows the page when %s', async (_, pathname, answer) => {
		open(pathname, answer);
		await settled();

		expect(text()).toContain('PAGE');
		expect(text()).not.toContain('ไม่เปิดใช้ที่เครื่องนี้');
		expect(fetch).toHaveBeenCalledOnce();
		expect(auth.markNeedsReauth).not.toHaveBeenCalled();
		expect(auth.logout).not.toHaveBeenCalled();
	});
});
