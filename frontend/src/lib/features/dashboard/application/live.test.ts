import { describe, it, expect, vi, afterEach } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { emitDataChange } from '$lib/db/subscribe-data-changes';
import { startDashboardLiveQuery } from './live';

vi.mock('$lib/db/shelter', () => ({ getShelterDb: () => 'shelter_sh001' }));

describe('startDashboardLiveQuery', () => {
	let stop: (() => void) | undefined;
	afterEach(() => stop?.());

	it.each(['evacuee', 'screening'])('refetches station queues when a %s doc changes', (type) => {
		const client = new QueryClient();
		const spy = vi.spyOn(client, 'invalidateQueries');
		stop = startDashboardLiveQuery(client).stop;

		emitDataChange('shelter_sh001', type, `${type}:X`);

		expect(spy).toHaveBeenCalledWith({ queryKey: ['dashboard', 'stationQueues'] });
	});

	it('ignores other doc types and other shelters', () => {
		const client = new QueryClient();
		const spy = vi.spyOn(client, 'invalidateQueries');
		stop = startDashboardLiveQuery(client).stop;

		emitDataChange('shelter_sh001', 'movement', 'movement:X');
		emitDataChange('shelter_sh002', 'evacuee', 'evacuee:X');

		expect(spy).not.toHaveBeenCalled();
	});
});
