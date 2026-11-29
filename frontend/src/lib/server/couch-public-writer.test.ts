import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$env/dynamic/private', () => ({
	env: { COUCHDB_PUBLIC_WRITER_URL: 'http://writer:secret@couch.test:5984' }
}));
vi.mock('$app/environment', () => ({ dev: false }));
vi.mock('$lib/server/couch-admin', () => ({ adminRaw: vi.fn() }));

import { findAllAsPublicWriter } from './couch-public-writer';

function page(docs: unknown[], bookmark: string | null) {
	return new Response(JSON.stringify({ docs, bookmark }), { status: 200 });
}

describe('findAllAsPublicWriter (#1605)', () => {
	const fetchMock = vi.fn();
	beforeEach(() => {
		fetchMock.mockReset();
		vi.stubGlobal('fetch', fetchMock);
	});
	afterEach(() => vi.unstubAllGlobals());

	it('follows the bookmark until a short page, so no row is cut at the first limit', async () => {
		const full = Array.from({ length: 200 }, (_, i) => ({ _id: `a${i}` }));
		fetchMock
			.mockResolvedValueOnce(page(full, 'b1'))
			.mockResolvedValueOnce(page([{ _id: 'last' }], 'b2'));

		const result = await findAllAsPublicWriter('shelter_sh001', { type: 'shift_assignment' });

		expect(result.status).toBe(200);
		expect(result.docs).toHaveLength(201);
		const bodies = fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body));
		expect(bodies[0]).toEqual({ selector: { type: 'shift_assignment' }, limit: 200 });
		expect(bodies[1].bookmark).toBe('b1');
	});

	it('stops at a failed page and returns what was read before it', async () => {
		fetchMock.mockResolvedValueOnce(new Response('{"error":"x"}', { status: 500 }));
		const result = await findAllAsPublicWriter('shelter_sh001', { type: 'x' });
		expect(result).toEqual({ status: 500, docs: [] });
	});
});
