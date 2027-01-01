// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, unmount } from 'svelte';
import QueryHost from '$lib/testing/query-host.svelte';
import { POOL_VERIFY_ERROR_COPY } from '../../domain/intake-search';
import Station1IntakeSearch from './station1-intake-search.svelte';

const searchEvacuees = vi.hoisted(() => vi.fn());

vi.mock('../../data/people.remote', async (importOriginal) => ({
	...(await importOriginal<typeof import('../../data/people.remote')>()),
	peopleRepository: () => ({ searchEvacuees })
}));
vi.mock('$lib/features/shelters', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/features/shelters')>()),
	useShelter: () => ({ data: { zones: [] } })
}));
vi.mock('$lib/db/shelter', () => ({ getShelterCode: () => 'SH001' }));

const SEARCHING = 'กำลังค้นหา...';
const text = () => document.body.textContent ?? '';
let instance: ReturnType<typeof mount> | null = null;

beforeEach(() => {
	// A shelter server on its own has no FastAPI `public`: the central queue always answers this.
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => Response.json({ error: { code: 'ONLINE_REQUIRED' } }, { status: 503 }))
	);
});
afterEach(async () => {
	if (instance) await unmount(instance);
	instance = null;
	vi.unstubAllGlobals();
});

describe('station 1 search without the central queue', () => {
	it('stops searching and says so, also when the queue fails before the shelter search ends', async () => {
		let finishLocal: (found: unknown[]) => void = () => {};
		searchEvacuees.mockReturnValue(new Promise((resolve) => (finishLocal = resolve)));
		instance = mount(QueryHost, {
			target: document.body,
			props: {
				component: Station1IntakeSearch,
				// With the callback, as on the page: it reads the results before the "fetching" flags.
				props: { query: '0812345678', onNewRegistrationLockedChange: () => {} }
			}
		});
		await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
		// Let the failure reach the page while the shelter search is still running.
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(text()).toContain(SEARCHING);

		finishLocal([]);

		await vi.waitFor(() => expect(text()).toContain(POOL_VERIFY_ERROR_COPY));
		expect(text()).not.toContain(SEARCHING);
	});
});
