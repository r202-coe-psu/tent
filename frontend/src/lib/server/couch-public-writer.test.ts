import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$env/dynamic/private', () => ({
	env: { COUCHDB_PUBLIC_WRITER_URL: 'http://public_writer:secret@couch:5984' }
}));
vi.mock('$app/environment', () => ({ dev: false }));
vi.mock('$lib/server/couch-admin', () => ({ adminRaw: vi.fn() }));

import {
	bulkAsPublicWriter,
	findAllAsPublicWriter,
	putAsPublicWriter
} from './couch-public-writer';

let bodies: unknown[] = [];

beforeEach(() => {
	bodies = [];
	vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
		const body = JSON.parse(String(init.body));
		bodies.push(body);
		if (String(url).endsWith('/_bulk_docs')) {
			const docs = (body as { docs: { _id: string }[] }).docs;
			return new Response(JSON.stringify(docs.map((d) => ({ id: d._id, ok: true, rev: '1-a' }))));
		}
		return new Response(JSON.stringify({ ok: true, rev: '1-a' }), { status: 201 });
	});
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('public writer updated_by stamp (CR-260)', () => {
	it('names the public writer on a shelter write', async () => {
		await putAsPublicWriter('shelter_sh001', 'donation:01', { _id: 'donation:01' });
		expect(bodies[0]).toMatchObject({ updated_by: 'public_writer' });
	});

	it('names the public writer on every doc of a shelter bulk write', async () => {
		await bulkAsPublicWriter('shelter_sh001', [{ _id: 'household:01' }, { _id: 'evacuee:01' }]);
		const docs = (bodies[0] as { docs: Record<string, unknown>[] }).docs;
		expect(docs.every((d) => d.updated_by === 'public_writer')).toBe(true);
	});

	it('leaves databases that do not track the writer alone', async () => {
		await putAsPublicWriter('registry', 'volunteer_application:01', {
			_id: 'volunteer_application:01'
		});
		await bulkAsPublicWriter('volunteers', [{ _id: 'ticket:01' }]);
		expect(bodies[0]).not.toHaveProperty('updated_by');
		expect((bodies[1] as { docs: object[] }).docs[0]).not.toHaveProperty('updated_by');
	});
});

function page(docs: unknown[], bookmark: string | null) {
	return new Response(JSON.stringify({ docs, bookmark }), { status: 200 });
}

describe('findAllAsPublicWriter (#1605)', () => {
	const fetchMock = vi.fn();
	beforeEach(() => {
		fetchMock.mockReset();
		vi.stubGlobal('fetch', fetchMock);
	});

	it('follows the bookmark until a short page, so no row is cut at the first limit', async () => {
		const full = Array.from({ length: 200 }, (_, i) => ({ _id: `a${i}` }));
		fetchMock
			.mockResolvedValueOnce(page(full, 'b1'))
			.mockResolvedValueOnce(page([{ _id: 'last' }], 'b2'));

		const result = await findAllAsPublicWriter('shelter_sh001', { type: 'shift_assignment' });

		expect(result.status).toBe(200);
		expect(result.docs).toHaveLength(201);
		const sent = fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body));
		expect(sent[0]).toEqual({ selector: { type: 'shift_assignment' }, limit: 200 });
		expect(sent[1].bookmark).toBe('b1');
	});

	it('stops at a failed page and returns what was read before it', async () => {
		fetchMock.mockResolvedValueOnce(new Response('{"error":"x"}', { status: 500 }));
		const result = await findAllAsPublicWriter('shelter_sh001', { type: 'x' });
		expect(result).toEqual({ status: 500, docs: [] });
	});
});
