import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotFoundError } from '$lib/utils/errors';

const couchDbFetch = vi.fn();
vi.mock('./couch-db', () => ({
	couchDbFetch: (...args: unknown[]) => couchDbFetch(...args)
}));

import { queryView, queryViewBatch } from './couch-view';

beforeEach(() => {
	couchDbFetch.mockReset();
});

const sentBody = () => JSON.parse(couchDbFetch.mock.calls[0][2].body);

describe('queryView', () => {
	it('posts the options as the body and returns the rows', async () => {
		const rows = [{ key: ['a', 'b'], value: [1, 1] }];
		couchDbFetch.mockResolvedValueOnce({ rows });
		expect(await queryView('shelter_sh001', 'v', { keys: [['a', 'b']], group: true })).toEqual(
			rows
		);
		const [db, path, init] = couchDbFetch.mock.calls[0];
		expect([db, path, init.method]).toEqual(['shelter_sh001', '/_design/app/_view/v', 'POST']);
		expect(sentBody()).toEqual({ keys: [['a', 'b']], group: true });
	});

	it('throws when the view is not deployed instead of answering with no rows', async () => {
		couchDbFetch.mockRejectedValue(new NotFoundError());
		await expect(queryView('shelter_sh001', 'v', {})).rejects.toBeInstanceOf(NotFoundError);
		await expect(queryViewBatch('shelter_sh001', 'v', [{}])).rejects.toBeInstanceOf(NotFoundError);
	});
});

describe('queryViewBatch', () => {
	it('sends every query in one request and keeps their order', async () => {
		couchDbFetch.mockResolvedValueOnce({
			results: [{ rows: [] }, { rows: [{ key: ['b'], value: 2 }] }]
		});
		const queries = [{ startkey: ['a'] }, { startkey: ['b'] }];
		expect(await queryViewBatch('shelter_sh001', 'v', queries)).toEqual([
			[],
			[{ key: ['b'], value: 2 }]
		]);
		expect(couchDbFetch).toHaveBeenCalledTimes(1);
		expect(couchDbFetch.mock.calls[0][1]).toBe('/_design/app/_view/v/queries');
		expect(sentBody()).toEqual({ queries });
	});

	it('sends nothing when there is nothing to ask', async () => {
		expect(await queryViewBatch('shelter_sh001', 'v', [])).toEqual([]);
		expect(couchDbFetch).not.toHaveBeenCalled();
	});
});
