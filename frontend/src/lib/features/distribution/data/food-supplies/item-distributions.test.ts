import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotFoundError } from '$lib/utils/errors';
import type { ViewQuery } from '$lib/db/couch-view';

const queryView = vi.fn();
const queryViewBatch = vi.fn();
vi.mock('$lib/db/couch-view', () => ({
	queryView: (...args: unknown[]) => queryView(...args),
	queryViewBatch: (...args: unknown[]) => queryViewBatch(...args)
}));
vi.mock('./shared', () => ({ resolveShelterDbName: (code: string) => `shelter_${code}` }));

import { getItemDistributionTotals, listItemRecipientsAmong } from './item-distributions';

const VIEW = 'distribution_log_by_item_recipient';
const NET = 'item_master:net';
const TENT = 'item_master:tent';

beforeEach(() => {
	queryView.mockReset();
	queryViewBatch.mockReset();
});

describe('getItemDistributionTotals', () => {
	it('asks for one total per item in a single request, with no recipient in the answer', async () => {
		queryViewBatch.mockResolvedValueOnce([[{ key: [NET], value: [3000, 2] }], []]);
		const totals = await getItemDistributionTotals('sh001', [NET, TENT, NET]);
		expect([...totals]).toEqual([[NET, '0.3']]);
		expect(queryViewBatch).toHaveBeenCalledTimes(1);
		expect(queryViewBatch).toHaveBeenCalledWith('shelter_sh001', VIEW, [
			{ startkey: [NET], endkey: [NET, {}], group_level: 1 },
			{ startkey: [TENT], endkey: [TENT, {}], group_level: 1 }
		]);
	});

	it('sends nothing without items, and fails when the view is missing', async () => {
		expect((await getItemDistributionTotals('sh001', [])).size).toBe(0);
		expect(queryViewBatch).not.toHaveBeenCalled();
		queryViewBatch.mockRejectedValueOnce(new NotFoundError());
		await expect(getItemDistributionTotals('sh001', [NET])).rejects.toBeInstanceOf(NotFoundError);
	});
});

describe('listItemRecipientsAmong', () => {
	it('asks for the item × person pairs only and lists the pairs that have a log', async () => {
		queryView.mockResolvedValueOnce([
			{ key: [NET, 'evacuee:a'], value: [10000, 1] },
			// A quantity that did not parse still means the person received it.
			{ key: [NET, 'user:s'], value: [0, 1] },
			{ key: [TENT, 'evacuee:a'], value: [0, 0] }
		]);
		expect(await listItemRecipientsAmong('sh001', [NET, TENT], ['evacuee:a', 'user:s'])).toEqual([
			{ item_id: NET, recipient_id: 'evacuee:a' },
			{ item_id: NET, recipient_id: 'user:s' }
		]);
		expect(queryView.mock.calls).toEqual([
			[
				'shelter_sh001',
				VIEW,
				{
					keys: [
						[NET, 'evacuee:a'],
						[NET, 'user:s'],
						[TENT, 'evacuee:a'],
						[TENT, 'user:s']
					],
					group: true
				}
			]
		]);
	});

	it('sends nothing without items or people', async () => {
		expect(await listItemRecipientsAmong('sh001', [], ['evacuee:a'])).toEqual([]);
		expect(await listItemRecipientsAmong('sh001', [NET], [])).toEqual([]);
		expect(queryView).not.toHaveBeenCalled();
	});

	it('sends at most 1,000 pairs per request and four requests at a time, and loses none', async () => {
		let running = 0;
		let most = 0;
		const sizes: number[] = [];
		queryView.mockImplementation(async (_db: string, _view: string, query: ViewQuery) => {
			most = Math.max(most, ++running);
			await new Promise((done) => setTimeout(done, 1));
			running--;
			sizes.push(query.keys!.length);
			return query.keys!.map((key) => ({ key, value: [10000, 1] }));
		});
		const people = Array.from({ length: 2250 }, (_, i) => `evacuee:${i}`);
		const rows = await listItemRecipientsAmong('sh001', [NET, TENT], people);
		expect(sizes).toEqual([1000, 1000, 1000, 1000, 500]);
		expect(most).toBe(4);
		expect(new Set(rows.map((r) => `${r.item_id} ${r.recipient_id}`)).size).toBe(4500);
	});

	it('fails as a whole when one request fails', async () => {
		queryView.mockResolvedValueOnce([]).mockRejectedValueOnce(new NotFoundError());
		const people = Array.from({ length: 1500 }, (_, i) => `evacuee:${i}`);
		await expect(listItemRecipientsAmong('sh001', [NET], people)).rejects.toBeInstanceOf(
			NotFoundError
		);
	});
});
