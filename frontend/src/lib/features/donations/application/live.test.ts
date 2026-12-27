import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { emitDataChange } from '$lib/db/subscribe-data-changes';
import { OVERVIEW_REFRESH_DELAY_MS, startDonationOverviewLiveQuery } from './live';

vi.mock('$lib/db/shelter', () => ({ getShelterDb: () => 'shelter_sh001' }));

describe('startDonationOverviewLiveQuery', () => {
	let handle: { stop(): void };
	let invalidate: ReturnType<typeof vi.spyOn>;
	beforeEach(() => {
		vi.useFakeTimers();
		const client = new QueryClient();
		invalidate = vi.spyOn(client, 'invalidateQueries');
		handle = startDonationOverviewLiveQuery(client);
	});
	afterEach(() => {
		handle.stop();
		vi.useRealTimers();
	});

	it.each(['donation', 'donation_campaign', 'stock_ledger'])(
		'refetches the overview when a %s doc changes',
		(type) => {
			emitDataChange('shelter_sh001', type, `${type}:X`);
			vi.advanceTimersByTime(OVERVIEW_REFRESH_DELAY_MS);
			expect(invalidate).toHaveBeenCalledExactlyOnceWith({ queryKey: ['donations', 'overview'] });
		}
	);

	it('reads once for a burst, and does not wait for a steady stream to end', () => {
		for (let i = 0; i < 10; i++) {
			emitDataChange('shelter_sh001', 'stock_ledger', `stock_ledger:${i}`);
			vi.advanceTimersByTime(OVERVIEW_REFRESH_DELAY_MS / 10);
		}
		expect(invalidate).toHaveBeenCalledTimes(1);
		emitDataChange('shelter_sh001', 'donation', 'donation:late');
		vi.advanceTimersByTime(OVERVIEW_REFRESH_DELAY_MS);
		expect(invalidate).toHaveBeenCalledTimes(2);
	});

	it('ignores other doc types and other shelters', () => {
		emitDataChange('shelter_sh001', 'evacuee', 'evacuee:X');
		emitDataChange('shelter_sh002', 'donation', 'donation:X');
		vi.advanceTimersByTime(OVERVIEW_REFRESH_DELAY_MS);
		expect(invalidate).not.toHaveBeenCalled();
	});

	it('drops a pending refetch when stopped', () => {
		emitDataChange('shelter_sh001', 'donation', 'donation:X');
		handle.stop();
		vi.advanceTimersByTime(OVERVIEW_REFRESH_DELAY_MS);
		expect(invalidate).not.toHaveBeenCalled();
	});
});
