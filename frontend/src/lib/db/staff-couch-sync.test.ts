import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QueryClient } from '@tanstack/svelte-query';
import {
	CHANGES_FEED_START_DELAY_MS,
	invalidateQueriesAfterReauth,
	STAFF_LIVE_QUERY_STARTERS,
	startStaffCouchSync
} from './staff-couch-sync';
import { startDashboardLiveQuery } from '$lib/features/dashboard';
import { startDistributionLiveQuery } from '$lib/features/distribution';
import { startIncidentLiveQuery } from '$lib/features/incidents';

const probe = vi.fn();
const startChangesSubscriberMock = vi.fn((dbNames: string[]) => {
	void dbNames;
	return { stop: vi.fn() };
});
const getShelterDbMock = vi.fn(() => 'shelter_sh001');

vi.mock('$lib/stores/endpoint.svelte', () => ({
	endpointStore: {
		probe: () => probe()
	}
}));

vi.mock('./changes-subscriber', () => ({
	startChangesSubscriber: (dbNames: string[]) => startChangesSubscriberMock(dbNames)
}));

vi.mock('./shelter', () => ({
	getShelterDb: () => getShelterDbMock()
}));

vi.mock('$lib/features/shelters', () => ({
	SHELTER_REGISTRY_DB: 'registry',
	startSheltersLiveQuery: vi.fn(() => ({ stop: vi.fn() }))
}));

vi.mock('$lib/features/supply', () => ({
	CATALOG_DB: 'catalog',
	startCatalogLiveQuery: vi.fn(() => ({ stop: vi.fn() }))
}));

vi.mock('$lib/features/catalog', () => ({
	startCatalogMasterLiveQuery: vi.fn(() => ({ stop: vi.fn() }))
}));

vi.mock('$lib/features/people', () => ({
	startPeopleLiveQuery: vi.fn(() => ({ stop: vi.fn() }))
}));

vi.mock('$lib/features/people-import', () => ({
	startPeopleImportLiveQuery: vi.fn(() => ({ stop: vi.fn() }))
}));

vi.mock('$lib/features/operations', () => ({
	startOperationsLiveQuery: vi.fn(() => ({ stop: vi.fn() }))
}));

vi.mock('$lib/features/kitchen', () => ({
	startKitchenLiveQuery: vi.fn(() => ({ stop: vi.fn() }))
}));

vi.mock('$lib/features/sop-ratios', () => ({
	startSopRatioLiveQuery: vi.fn(() => ({ stop: vi.fn() }))
}));

vi.mock('$lib/features/resource-calc', () => ({
	startDailyCalcLiveQuery: vi.fn(() => ({ stop: vi.fn() }))
}));

vi.mock('$lib/features/referrals', () => ({
	startReferralsLiveQuery: vi.fn(() => ({ stop: vi.fn() }))
}));

vi.mock('$lib/features/incidents', () => ({
	startIncidentLiveQuery: vi.fn(() => ({ stop: vi.fn() }))
}));

vi.mock('$lib/features/distribution', () => ({
	startDistributionLiveQuery: vi.fn(() => ({ stop: vi.fn() }))
}));

const queryClient = {} as QueryClient;

describe('startStaffCouchSync', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		probe.mockReset();
		startChangesSubscriberMock.mockReset();
		startChangesSubscriberMock.mockReturnValue({ stop: vi.fn() });
		getShelterDbMock.mockReturnValue('shelter_sh001');
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('probes central immediately and defers _changes until the delay', () => {
		startStaffCouchSync(queryClient);

		expect(probe).toHaveBeenCalledTimes(1);
		expect(startChangesSubscriberMock).not.toHaveBeenCalled();

		vi.advanceTimersByTime(CHANGES_FEED_START_DELAY_MS - 1);
		expect(startChangesSubscriberMock).not.toHaveBeenCalled();

		vi.advanceTimersByTime(1);
		expect(startChangesSubscriberMock).toHaveBeenCalledWith([
			'registry',
			'catalog',
			'shelter_sh001'
		]);
	});

	it('starts injected live queries and stops them with the handle', () => {
		const stopLive = vi.fn();
		const startLive = vi.fn(() => ({ stop: stopLive }));

		const handle = startStaffCouchSync(queryClient, { liveQueryStarters: [startLive] });
		expect(startLive).toHaveBeenCalledWith(queryClient);

		handle.stop();
		expect(stopLive).toHaveBeenCalledTimes(1);
	});

	it('does not start _changes if stopped before the delay', () => {
		const handle = startStaffCouchSync(queryClient);
		handle.stop();
		vi.advanceTimersByTime(CHANGES_FEED_START_DELAY_MS);
		expect(startChangesSubscriberMock).not.toHaveBeenCalled();
	});

	it('stops the changes subscriber after it has started', () => {
		const stopSubscriber = vi.fn();
		startChangesSubscriberMock.mockReturnValue({ stop: stopSubscriber });

		const handle = startStaffCouchSync(queryClient);
		vi.advanceTimersByTime(CHANGES_FEED_START_DELAY_MS);
		handle.stop();

		expect(stopSubscriber).toHaveBeenCalledTimes(1);
	});

	it('registers startDistributionLiveQuery in the production starter registry', () => {
		// Guards against the exact omission where Distribution's live-query starter
		// existed and was unit-tested in isolation but was never wired into the
		// registry that startStaffCouchSync actually starts in the protected app.
		expect(STAFF_LIVE_QUERY_STARTERS).toContain(startDistributionLiveQuery);
	});
});

describe('invalidateQueriesAfterReauth', () => {
	it('invalidates all queries so errored fetches retry after login', () => {
		const invalidateQueries = vi.fn();
		const client = { invalidateQueries } as unknown as QueryClient;

		invalidateQueriesAfterReauth(client);

		expect(invalidateQueries).toHaveBeenCalledTimes(1);
		expect(invalidateQueries).toHaveBeenCalledWith();
	});

	// Counts on the centre overview go stale if a case changes while another page is open.
	it('registers startIncidentLiveQuery in the production starter registry', () => {
		expect(STAFF_LIVE_QUERY_STARTERS).toContain(startIncidentLiveQuery);
	});

	it('registers startDashboardLiveQuery so station queue counts refetch on evacuee changes', () => {
		expect(STAFF_LIVE_QUERY_STARTERS).toContain(startDashboardLiveQuery);
	});
});
