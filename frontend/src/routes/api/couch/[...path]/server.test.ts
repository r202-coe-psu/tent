import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeService, startFront } from '$lib/server/test-support/gateway-harness';

const env = vi.hoisted(() => ({}) as Record<string, string | undefined>);
vi.mock('$env/dynamic/private', () => ({ env }));

import * as route from './+server';

interface Case {
	method: string;
	path: string;
}

interface MovedCase extends Case {
	refused: boolean;
	why: string;
	body?: string;
}

/** Shared with `backend/tests/test_couch_gateway.py`, which runs them through FastAPI's gateway. */
const CASES = JSON.parse(
	readFileSync(
		new URL('../../../../../../backend/tests/fixtures/couch_gateway_cases.json', import.meta.url),
		'utf8'
	)
) as { allow: Case[]; deny: Case[]; moved: MovedCase[] };

const SESSION = { cookie: 'AuthSession=abc_-9' };
const JSON_BODY = { 'content-type': 'application/json' };
const TEN_MB = 10 * 1024 * 1024;

let couch: FakeService;

const start = (options?: Parameters<typeof startFront>[1]) =>
	startFront((event) => route.fallback(event as never), options);

beforeEach(async () => {
	couch = await FakeService.start();
	env.COUCHDB_ADMIN_URL = couch.url.replace('://', '://admin:hunter2@');
	env.ORIGIN = 'https://app.example';
	env.MODULE_ROUTES = 'couch=legacy';
});

it('is the only handler, never prerendered, and keeps a trailing slash', () => {
	expect(Object.keys(route).sort()).toEqual(['fallback', 'prerender', 'trailingSlash']);
	expect(route.prerender).toBe(false);
	expect(route.trailingSlash).toBe('ignore');
});

describe('the shared allowlist cases', () => {
	it('forwards each allowed request byte for byte, signed in or not', async () => {
		const front = await start();
		for (const { method, path } of CASES.allow) {
			for (const headers of [SESSION, {}]) {
				couch.received = [];
				const { status } = await front.send(method, `/api/couch${path}`, headers);

				expect(status, `${method} ${path}`).toBe(200);
				expect(couch.received.map((r) => [r.method, r.target])).toEqual([[method, path]]);
			}
		}
	});

	it('refuses every other request: 401 without a session, 403 with one', async () => {
		const front = await start();
		for (const { method, path } of CASES.deny) {
			for (const [headers, status, error] of [
				[SESSION, 403, 'gateway_denied'],
				[{ cookie: 'AuthSession=; other=1' }, 401, 'unauthorized']
			] as const) {
				const reply = await front.send(method, `/api/couch${path}`, headers);
				// SvelteKit cannot build a request with this method, so adapter-node answers.
				if (method === 'TRACE') {
					expect(reply.status).toBe(400);
					continue;
				}
				expect(reply.status, `${method} ${path}`).toBe(status);
				if (method !== 'HEAD') expect(JSON.parse(String(reply.body)).error).toBe(error);
			}
		}
		expect(couch.received).toEqual([]);
	});

	it.each(['/api/%63ouch/_up', '/x/../api/couch/_up', '/api/couch', '/api/couchx/_up'])(
		'refuses %s, which is not below its prefix',
		async (path) => {
			expect((await (await start()).send('GET', path, SESSION)).status).toBe(403);
			expect(couch.received).toEqual([]);
		}
	);
});

describe('documents of a group that runs in FastAPI', () => {
	const bodyOf = ({ method, body }: MovedCase) =>
		method === 'GET' || method === 'DELETE' ? '' : (body ?? '{}');
	const send = async (row: MovedCase) => {
		const body = bodyOf(row);
		const headers = { ...SESSION, ...(body && JSON_BODY) };
		return (await start()).send(row.method, `/api/couch${row.path}`, headers, body || undefined);
	};

	it.each(CASES.moved)('$method $path: $why', async (row) => {
		const reply = await send(row);

		expect(reply.status).toBe(row.refused ? 403 : 200);
		if (row.refused) expect(JSON.parse(String(reply.body)).error).toBe('moved_to_api');
		expect(couch.received.map(({ body }) => String(body))).toEqual(
			row.refused ? [] : [bodyOf(row)]
		);
	});

	it('are written again once the group is back on its old path', async () => {
		env.MODULE_ROUTES = 'incidents=legacy';
		for (const row of CASES.moved) expect((await send(row)).status, row.why).toBe(200);
	});

	it.each(['{', '[]', '{}', '{"docs":1}', '{"docs":[null]}', '\u00ff'])(
		'refuses the bulk body %s, which it cannot judge',
		async (body) => {
			const row = { ...CASES.moved[0], method: 'POST', path: '/shelter_sh001/_bulk_docs', body };
			expect((await send(row)).status).toBe(400);
			expect(couch.received).toEqual([]);
		}
	);

	it('still counts the bytes of a bulk write', async () => {
		const row = { ...CASES.moved[0], method: 'POST', path: '/shelter_sh001/_bulk_docs' };
		expect((await send({ ...row, body: 'x'.repeat(TEN_MB + 1) })).status).toBe(413);
	});
});

describe('towards CouchDB', () => {
	it('sends the session of the user and the headers CouchDB needs, no credential', async () => {
		await (
			await start()
		).send(
			'PUT',
			'/api/couch/registry/a',
			{
				...JSON_BODY,
				cookie: 'theme=dark; AuthSession=abc_-9; other=1',
				accept: 'application/json',
				'accept-encoding': 'gzip',
				'if-match': '1-a',
				'if-none-match': '2-b',
				'content-length': 11,
				authorization: 'Basic YWRtaW46YWRtaW4=',
				'x-auth-couchdb-username': 'admin',
				'x-auth-couchdb-roles': '_admin',
				'x-http-method-override': 'DELETE',
				'x-real-ip': '1.2.3.4',
				'x-forwarded-for': '1.2.3.4',
				origin: 'https://evil.example',
				referer: 'https://app.example/people?name=x'
			},
			'{"_id":"a"}'
		);

		const [{ headers, names }] = couch.received;
		expect(headers).toEqual({
			host: new URL(couch.url).host,
			connection: 'keep-alive',
			...JSON_BODY,
			cookie: 'AuthSession=abc_-9',
			accept: 'application/json',
			'accept-encoding': 'gzip',
			'if-match': '1-a',
			'if-none-match': '2-b',
			'content-length': '11',
			'x-forwarded-for': '203.0.113.7'
		});
		expect(names.filter((name) => name === 'x-forwarded-for')).toHaveLength(1);
	});

	it('keeps the credential out of the address, also when the password has an "@"', async () => {
		env.COUCHDB_ADMIN_URL = couch.url.replace('://', '://admin:hunter2@x@');
		await (await start()).send('GET', '/api/couch/_up');

		const [request] = couch.received;
		expect(request.target).toBe('/_up');
		expect(JSON.stringify(request)).not.toMatch(/hunter2|authorization/);
		expect(request.headers.host).toBe(new URL(couch.url).host);
	});

	it.each([null, '', 'unknown', '203.0.113.7, 1.2.3.4', '203.0.113.7:443', 'fe80::1%eth0'])(
		'sends no address when the one it has is %j',
		async (address) => {
			const front = await start({ address });
			await front.send('GET', '/api/couch/_up', { 'x-forwarded-for': '1.2.3.4' });

			expect(couch.received[0].headers).not.toHaveProperty('x-forwarded-for');
		}
	);
});

describe('back to the browser', () => {
	it('completes the session cookie and drops what only CouchDB and Node share', async () => {
		couch.answer = (res) =>
			res
				.writeHead(403, {
					'content-type': 'application/json',
					'set-cookie': ['AuthSession=new; Version=1; Max-Age=28800; Path=/; HttpOnly', 'b=2'],
					location: 'http://couchdb:5984/registry/a',
					server: 'CouchDB/3.5.3',
					'access-control-allow-origin': '*'
				})
				.end('{"error":"forbidden","reason":"doc type not allowed yet: x"}');
		const reply = await (
			await start()
		).send('PUT', '/api/couch/registry/a', { ...SESSION, ...JSON_BODY }, '{}');

		expect(reply.status).toBe(403);
		expect(JSON.parse(String(reply.body)).error).toBe('forbidden');
		expect(reply.headers['set-cookie']).toEqual([
			'AuthSession=new; Version=1; Max-Age=28800; Path=/; HttpOnly; SameSite=Lax; Secure',
			'b=2'
		]);
		for (const name of ['location', 'server', 'access-control-allow-origin']) {
			expect(reply.headers).not.toHaveProperty(name);
		}
	});

	it('answers 503 when CouchDB is down', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		env.COUCHDB_ADMIN_URL = 'http://admin:hunter2@127.0.0.1:1';
		const reply = await (await start()).send('GET', '/api/couch/_session', SESSION);

		expect(reply.status).toBe(503);
		expect(JSON.parse(String(reply.body)).error).toBe('service_unavailable');
		expect(warn.mock.calls).toEqual([['[gateway] couch: CouchDB failed (ECONNREFUSED)']]);
		warn.mockRestore();
	});
});

describe('the 10 MB limit', () => {
	const headers = { ...SESSION, 'content-type': 'image/jpeg' };

	it('lets exactly 10 MB through', async () => {
		const reply = await (
			await start()
		).send('PUT', '/api/couch/registry/a/full', headers, Buffer.alloc(TEN_MB, 'x'));

		expect(reply.status).toBe(200);
		expect(couch.received[0].body).toHaveLength(TEN_MB);
	});

	it('refuses an announced larger body before CouchDB hears of it', async () => {
		const reply = await (
			await start()
		).send(
			'PUT',
			'/api/couch/registry/a/full',
			{ ...headers, 'content-length': TEN_MB + 1 },
			Buffer.alloc(TEN_MB + 1)
		);

		expect([reply.status, JSON.parse(String(reply.body)).error]).toEqual([413, 'too_large']);
		expect(couch.received).toEqual([]);
	});

	it('counts a body that was not announced, and CouchDB never gets the end of it', async () => {
		const reply = await (
			await start()
		).send(
			'PUT',
			'/api/couch/registry/a/full',
			{ ...headers, 'transfer-encoding': 'chunked' },
			Buffer.alloc(TEN_MB + 1)
		);

		expect(reply.status).toBe(413);
		expect(couch.received[0].complete).toBe(false);
	});
});

it('ends a long-poll at CouchDB when the browser leaves', async () => {
	const closed = new Promise<void>((done) => {
		couch.answer = (res) => res.on('close', done);
	});
	const request = (await start()).open(
		'GET',
		'/api/couch/registry/_changes?feed=longpoll&timeout=5000',
		SESSION
	);
	request.on('error', () => {});
	request.end();
	await vi.waitFor(() => expect(couch.received).toHaveLength(1));
	request.destroy();

	await closed;
});
