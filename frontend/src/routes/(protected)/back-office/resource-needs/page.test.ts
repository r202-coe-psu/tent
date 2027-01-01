import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ requireSupplyView: vi.fn() }));

vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
vi.mock('$lib/guards/auth', () => ({ requireSupplyView: mocks.requireSupplyView }));

import { load } from './+page';
import { load as loadSupply } from '../supply/+page';
import { load as loadResourceDashboard } from '../resource-dashboard/+page';
import { load as loadSopParameters } from '../sop-parameters/+page';

const openSupply = (search: string) =>
	loadSupply({
		fetch,
		url: new URL(`http://localhost/back-office/supply${search}`),
		untrack: <T>(read: () => T) => read()
	} as unknown as Parameters<typeof loadSupply>[0]);

describe('/back-office/resource-needs (#1765)', () => {
	beforeEach(() => {
		mocks.requireSupplyView.mockReset();
	});

	it('runs the supply view guard', async () => {
		await load({ fetch } as Parameters<typeof load>[0]);
		expect(mocks.requireSupplyView).toHaveBeenCalledWith(fetch);
	});

	it('lets the guard refusal through', async () => {
		const refusal = new Error('redirect');
		mocks.requireSupplyView.mockRejectedValueOnce(refusal);
		await expect(load({ fetch } as Parameters<typeof load>[0])).rejects.toBe(refusal);
	});

	it('receives the old supply ?tab=sphere links', async () => {
		await expect(openSupply('?tab=sphere')).rejects.toMatchObject({
			status: 308,
			location: '/back-office/resource-needs'
		});
	});

	it.each(['', '?tab=food-sphere', '?tab=one-time'])('leaves supply%s alone', async (search) => {
		await expect(openSupply(search)).resolves.toBeUndefined();
	});

	it('receives the old /back-office/resource-dashboard links', async () => {
		await expect(loadResourceDashboard()).rejects.toMatchObject({
			status: 308,
			location: '/back-office/resource-needs'
		});
	});

	it('sends the old /back-office/sop-parameters links to the food analysis tab', async () => {
		await expect(loadSopParameters()).rejects.toMatchObject({
			status: 308,
			location: '/back-office/supply?tab=food-sphere'
		});
	});
});
