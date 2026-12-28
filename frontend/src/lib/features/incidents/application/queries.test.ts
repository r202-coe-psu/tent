import { QueryClient } from '@tanstack/svelte-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emitDataChange } from '$lib/db/subscribe-data-changes';

vi.mock('$lib/db/shelter', () => ({ getShelterDb: () => 'shelter_sh001' }));
vi.mock('../data/incident.remote', () => ({ incidentRepository: vi.fn() }));
vi.mock('$lib/features/users', () => ({ listShelterStaff: vi.fn() }));

import { incidentKeys, startIncidentLiveQuery } from './queries';

describe('startIncidentLiveQuery', () => {
	const client = new QueryClient();
	const listKey = incidentKeys.list('SH001');
	const isStale = () => client.getQueryState(listKey)?.isInvalidated;
	let handle: { stop(): void };

	afterEach(() => handle.stop());

	it('marks cached cases old when one changes, even with no page showing them', () => {
		client.setQueryData(listKey, []);
		handle = startIncidentLiveQuery(client);
		emitDataChange('shelter_sh001', 'evacuee', 'evacuee:1');
		emitDataChange('shelter_sh002', 'shelter_incident', 'shelter_incident:1');
		expect(isStale()).toBe(false);
		emitDataChange('shelter_sh001', 'shelter_incident', 'shelter_incident:1');
		expect(isStale()).toBe(true);
	});
});
