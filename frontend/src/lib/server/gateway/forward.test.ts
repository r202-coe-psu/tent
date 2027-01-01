import { gunzipSync, gzipSync } from 'node:zlib';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeService, startFront } from '$lib/server/test-support/gateway-harness';

const env = vi.hoisted(() => ({}) as Record<string, string | undefined>);
const app = vi.hoisted(() => ({ dev: false }));
vi.mock('$env/dynamic/private', () => ({ env }));
vi.mock('$app/environment', () => app);

import { forwardToFastapi, isInternalPath } from './forward';

const COUCH_ROUTE = '/api/couch/[...path]';
const POLL = '/api/couch/registry/_changes?feed=longpoll&timeout=5000';
const JSON_BODY = { 'content-type': 'application/json' };

let fastapi: FakeService;

/** `forwardToFastapi` in front of `fastapi`; 418 stands for "SvelteKit answers this one". */
const start = (options: Parameters<typeof startFront>[1] = {}) =>
	startFront((event) => forwardToFastapi(event) ?? new Response('sveltekit', { status: 418 }), {
		routeId: COUCH_ROUTE,
		...options
	});

beforeEach(async () => {
	fastapi = await FakeService.start();
	env.MODULE_ROUTES = 'couch=fastapi';
	env.FASTAPI_STAFF_URL = fastapi.url;
	env.ORIGIN = 'http://localhost:3000';
});

describe('which requests go to FastAPI', () => {
	it('none while the group is legacy', async () => {
		env.MODULE_ROUTES = 'couch=legacy';
		const front = await start();

		expect((await front.send('GET', '/api/couch/_session')).status).toBe(418);
		expect(fastapi.received).toEqual([]);
	});

	it('only the paths of the group', async () => {
		const front = await start({ routeId: '/api/v1/me' });

		expect((await front.send('GET', '/api/v1/me')).status).toBe(418);
		expect((await front.send('GET', '/api/couch/_session')).status).toBe(200);
		expect(fastapi.received).toHaveLength(1);
	});

	it('each group by its own route', async () => {
		const front = await start({ routeId: null });
		const path = '/api/v1/incidents/shelter_incident%3A01A/actions?shelter_code=SH001';
		const act = () => front.send('POST', path, { ...JSON_BODY, cookie: 'AuthSession=abc' }, '{}');

		env.MODULE_ROUTES = 'incidents=legacy';
		expect((await act()).status).toBe(418);
		env.MODULE_ROUTES = 'incidents=fastapi,couch=legacy';
		expect((await act()).status).toBe(200);
		expect((await front.send('GET', '/api/couch/_session')).status).toBe(418);
		expect(fastapi.received).toMatchObject([
			{ target: path, body: '{}', headers: { cookie: 'AuthSession=abc' } }
		]);
	});

	it.each([
		'/api/couch/registry/../_users/x',
		'/api/couch/registry/%2e%2E/_users',
		'/api/couch/./_up',
		'/api/couch//registry//a',
		'/api/couch/registry/a%2Fb%3Ac%25',
		'/api/couch/registry/%e0%B8%aa',
		"/api/couch/registry/a'b|c",
		'/api/couch/registry/a\\b',
		'/api/couch/registry/a%zz',
		'/api/couch/registry/a/',
		'/api/couch/registry/x/__data.json?x-sveltekit-invalidated=1',
		'/api/couch',
		'/api/couch?',
		'/api/couch/registry/_all_docs?startkey=%22a%3A%22&x=+%20\'"&&'
	])('%s arrives byte for byte', async (path) => {
		const front = await start();

		await front.send('GET', path);

		expect(fastapi.received.map((request) => request.target)).toEqual([path]);
	});

	it('refuses another spelling that SvelteKit would route to the group', async () => {
		const front = await start();

		for (const path of ['/api/%63ouch/_session', '/x/../api/couch/_session']) {
			const reply = await front.send('POST', path, JSON_BODY, '{}');
			expect(reply.status, path).toBe(404);
			expect(JSON.parse(String(reply.body)).error).toBe('not_found');
		}
		expect(fastapi.received).toEqual([]);
	});
});

describe('/api/internal', () => {
	const SPELLINGS = [
		'/api/internal',
		'/api/internal/printers/housekeeping',
		'/API/Internal/x',
		'//api//internal/x',
		'/api/%69nternal/x',
		'/api%2Finternal/x',
		'/api/%2569nternal/x',
		'/api\\internal\\x',
		'/api/couch/../internal/x',
		'/api/couch/%2e%2e/internal/x',
		'/api/couch/%252E%252e/internal/x',
		'/api/couch/..%2FINTERNAL/x',
		'/api/couch/..%5cinternal/x',
		'/api/couch/registry/../../internal/x',
		'/api/couch//../internal/x',
		'/api/couch//../../internal/x',
		'/api/couch/./../internal/x',
		`/api/couch/%${'25'.repeat(20)}2e/x`
	];

	it.each(SPELLINGS)('%s is recognised', (path) => expect(isInternalPath(path)).toBe(true));

	it.each(['/api/couch/registry/internal', '/api/internals/x', '/api/couch/..', '/internal/x'])(
		'%s is something else',
		(path) => expect(isInternalPath(path)).toBe(false)
	);

	it('never reaches FastAPI', async () => {
		env.MODULE_ROUTES = 'couch=fastapi,incidents=fastapi';
		const front = await start({ routeId: '/api/internal/printers/housekeeping' });

		for (const path of SPELLINGS) {
			const { status } = await front.send('POST', path, JSON_BODY, '{}');
			expect(status, path).toBe(path.startsWith('/api/couch/') ? 404 : 418);
		}
		expect(fastapi.received).toEqual([]);
	});

	it('cannot be made a group', async () => {
		env.MODULE_ROUTES = 'internal=fastapi';
		const front = await start();

		// The server does not even start with this value (`checkModuleRoutes`).
		expect((await front.send('GET', '/api/couch/_up')).status).toBe(400);
		expect(fastapi.received).toEqual([]);
	});
});

describe('towards FastAPI', () => {
	it('sends the cookies and its own view of the client, not the one it was told', async () => {
		const front = await start();
		await front.send(
			'PUT',
			'/api/couch/registry/a',
			{
				...JSON_BODY,
				cookie: 'theme=dark; AuthSession=abc',
				'if-match': '1-a',
				origin: 'https://evil.example',
				'x-real-ip': '1.2.3.4',
				'x-forwarded-for': '1.2.3.4',
				'x-forwarded-host': 'evil.example',
				forwarded: 'for=1.2.3.4',
				te: 'trailers',
				'proxy-authorization': 'Basic x',
				connection: 'close, x-hop',
				'x-hop': '1'
			},
			'{"_id":"a"}'
		);

		const [{ headers, names, body }] = fastapi.received;
		expect(headers).toEqual({
			host: new URL(fastapi.url).host,
			connection: 'keep-alive',
			'content-type': 'application/json',
			'content-length': '11',
			cookie: 'theme=dark; AuthSession=abc',
			'if-match': '1-a',
			'x-real-ip': '203.0.113.7'
		});
		expect(names.filter((name) => name === 'x-real-ip')).toHaveLength(1);
		expect(body).toBe('{"_id":"a"}');
	});

	it('sends no address when the proxy in front gave none', async () => {
		const front = await start({ address: null });
		await front.send('GET', '/api/couch/_session', { 'x-real-ip': '1.2.3.4' });

		expect(fastapi.received[0].headers).not.toHaveProperty('x-real-ip');
	});

	it('streams the body with the length it was announced with', async () => {
		const front = await start();
		const body = 'x'.repeat(300_000);
		const headers = { ...JSON_BODY, 'content-length': body.length };
		await front.send('PUT', '/api/couch/registry/a/full', headers, body);

		const [request] = fastapi.received;
		expect(request.headers['content-length']).toBe('300000');
		expect(request.body === body).toBe(true);
	});

	it('keeps a body of unknown length chunked, for a DELETE too', async () => {
		const front = await start();
		const headers = { ...JSON_BODY, 'transfer-encoding': 'chunked' };
		await front.send('DELETE', '/api/couch/registry/a', headers, '{}');

		expect(fastapi.received[0].headers['transfer-encoding']).toBe('chunked');
		expect(fastapi.received[0].headers).not.toHaveProperty('content-length');
		expect(fastapi.received[0].body).toBe('{}');
	});

	it('refuses a body without a type, which SvelteKit does not hand over', async () => {
		const front = await start();
		const reply = await front.send('PUT', '/api/couch/registry/a', { 'content-length': 2 }, '{}');

		expect(reply.status).toBe(415);
		expect(fastapi.received).toEqual([]);
	});

	it('turns BODY_SIZE_LIMIT into a 413, announced or not', async () => {
		const front = await start({ bodySizeLimit: 1000 });
		const body = 'x'.repeat(1001);

		for (const length of [{ 'content-length': 1001 }, { 'transfer-encoding': 'chunked' }]) {
			const reply = await front.send(
				'POST',
				'/api/couch/registry/_find',
				{ ...JSON_BODY, ...length },
				body
			);
			expect(reply.status).toBe(413);
			expect(JSON.parse(String(reply.body)).error).toBe('too_large');
		}
		expect(fastapi.received.every((request) => !request.complete)).toBe(true);
	});
});

describe('back to the browser', () => {
	it('keeps status, body and headers, but for those of the connection and of CORS', async () => {
		fastapi.answer = (res) =>
			res
				.writeHead(409, {
					'content-type': 'application/json',
					'content-length': 20,
					etag: '"1-a"',
					'access-control-allow-origin': '*',
					'access-control-allow-credentials': 'true',
					connection: 'keep-alive, x-hop',
					'x-hop': '1',
					server: 'uvicorn'
				})
				.end('{"error":"conflict"}');
		const reply = await (await start()).send('PUT', '/api/couch/registry/a', JSON_BODY, '{}');

		expect(reply.status).toBe(409);
		expect(String(reply.body)).toBe('{"error":"conflict"}');
		expect(Object.keys(reply.headers).sort()).toEqual([
			'connection',
			'content-length',
			'content-type',
			'date',
			'etag'
		]);
	});

	it('does not touch a compressed answer', async () => {
		const zipped = gzipSync('hello');
		fastapi.answer = (res) =>
			res
				.writeHead(200, { 'content-encoding': 'gzip', 'content-length': zipped.length })
				.end(zipped);
		const headers = { 'accept-encoding': 'gzip' };
		const reply = await (await start()).send('GET', '/api/couch/registry/a/full', headers);

		expect(fastapi.received[0].headers['accept-encoding']).toBe('gzip');
		expect(reply.headers['content-encoding']).toBe('gzip');
		expect(reply.headers['content-length']).toBe(String(zipped.length));
		expect(String(gunzipSync(reply.body))).toBe('hello');
	});

	it.each([204, 304])('passes a %i, which has no body', async (status) => {
		fastapi.answer = (res) => res.writeHead(status).end();

		expect((await (await start()).send('GET', '/api/couch/registry/a')).status).toBe(status);
	});

	const LOGIN = 'AuthSession=abc; Version=1; Expires=Fri, 01 Jan 2027 08:00:00 GMT; Max-Age=28800';

	it.each([
		['http://edge.lan', `${LOGIN}; Path=/; HttpOnly`, '; SameSite=Lax'],
		['https://app.example', `${LOGIN}; Path=/; HttpOnly`, '; SameSite=Lax; Secure'],
		['https://app.example', 'AuthSession=; Version=1; Path=/; HttpOnly', '; SameSite=Lax; Secure'],
		['https://app.example', `${LOGIN}; secure; samesite=Strict`, ''],
		['https://app.example', 'theme=dark; Path=/', '']
	])('on %s completes "%s" with "%s"', async (origin, cookie, added) => {
		env.ORIGIN = origin;
		fastapi.answer = (res) => res.writeHead(200, { 'set-cookie': cookie }).end();
		const reply = await (await start()).send('GET', '/api/couch/_session');

		expect(reply.headers['set-cookie']).toEqual([cookie + added]);
	});

	it('returns every Set-Cookie', async () => {
		const cookies = ['AuthSession=abc; SameSite=Lax', 'a=1; Expires=Fri, 01 Jan 2027', 'b=2'];
		fastapi.answer = (res) => res.writeHead(200, { 'set-cookie': cookies }).end();
		const reply = await (await start()).send('GET', '/api/couch/_session');

		expect(reply.headers['set-cookie']).toEqual(cookies);
	});

	it('streams the answer', async () => {
		let finish = () => {};
		fastapi.answer = (res) => {
			res.write('{"a":');
			finish = () => res.end('1}');
		};
		const request = (await start()).open('GET', POLL);
		const text = await new Promise<string>((resolve) => {
			request.on('response', (res) => {
				let body = '';
				res.on('data', (chunk) => {
					body += chunk;
					if (body === '{"a":') finish();
				});
				res.on('end', () => resolve(body));
			});
			request.end();
		});

		expect(text).toBe('{"a":1}');
	});
});

describe('when something breaks', () => {
	it('answers 503 in the shape of CouchDB and logs no path, query, cookie or body', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		env.FASTAPI_STAFF_URL = 'http://127.0.0.1:1';
		const reply = await (
			await start()
		).send('POST', '/api/couch/_session?q=secret', { ...JSON_BODY, cookie: 'secret=1' }, 'secret');

		expect(reply.status).toBe(503);
		const body = JSON.parse(String(reply.body));
		expect(Object.keys(body)).toEqual(['error', 'reason']);
		expect(body.error).toBe('service_unavailable');
		expect(warn.mock.calls).toEqual([['[gateway] couch: fastapi-staff failed (ECONNREFUSED)']]);
		warn.mockRestore();
	});

	it('tells a developer how to start FastAPI staff', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		app.dev = true;
		env.FASTAPI_STAFF_URL = 'http://127.0.0.1:1';
		await (await start()).send('GET', '/api/couch/_session');
		app.dev = false;

		expect(warn.mock.calls).toEqual([
			[expect.stringMatching(/fastapi-staff failed \(ECONNREFUSED\).*run-dev-staff/)]
		]);
		warn.mockRestore();
	});

	it('shows an answer that breaks off as broken', async () => {
		fastapi.answer = (res) => {
			res.write('{"a":');
			setTimeout(() => res.destroy(), 20);
		};

		await expect((await start()).send('GET', '/api/couch/registry/a')).rejects.toThrow();
	});

	it('does not repeat a write whose connection was lost', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		fastapi.answer = (res) => res.destroy();
		const reply = await (await start()).send('PUT', '/api/couch/registry/a', JSON_BODY, '{}');

		expect(reply.status).toBe(503);
		expect(fastapi.received).toHaveLength(1);
		warn.mockRestore();
	});
});

describe('when the browser leaves', () => {
	it.each([
		['before', true],
		['after', true],
		['before', false],
		['after', false]
	])('ends a read, %s the answer started (adapter-node: %s)', async (moment, platform) => {
		const closed = new Promise<void>((done) => {
			fastapi.answer = (res) => {
				if (moment === 'after') res.write('{');
				res.on('close', done);
			};
		});
		const request = (await start({ platform })).open('GET', POLL);
		request.on('error', () => {});
		request.end();
		await vi.waitFor(() => expect(fastapi.received).toHaveLength(1));
		await new Promise((done) => setTimeout(done, 50));
		request.destroy();

		await closed;
	});

	it('lets a write run to the end', async () => {
		let finished = false;
		fastapi.answer = (res) => {
			setTimeout(() => {
				finished = !res.destroyed;
				res.end();
			}, 200);
		};
		const request = (await start()).open('PUT', '/api/couch/registry/a', JSON_BODY);
		request.on('error', () => {});
		request.end('{}');
		await vi.waitFor(() => expect(fastapi.received[0]?.complete).toBe(true));
		request.destroy();

		await vi.waitFor(() => expect(finished).toBe(true));
	});

	it('does not complete a write whose body was cut off', async () => {
		const request = (await start()).open('PUT', '/api/couch/registry/a', {
			...JSON_BODY,
			'content-length': 1000
		});
		request.on('error', () => {});
		request.write('{"half":');
		await vi.waitFor(() => expect(fastapi.received[0]?.body).toBe('{"half":'));
		request.destroy();
		await new Promise((done) => setTimeout(done, 100));

		expect(fastapi.received[0].complete).toBe(false);
	});
});

describe('connections', () => {
	it('are reused, and given up before uvicorn closes them after 5 s', async () => {
		let closed = 0;
		fastapi.answer = (res, req) => {
			if (fastapi.received.length === 1) req.socket.on('close', () => (closed = Date.now()));
			// As uvicorn: no Keep-Alive header to say how long the connection stays open.
			res.shouldKeepAlive = true;
			res.removeHeader('keep-alive');
			res.end();
		};
		const front = await start();
		await front.send('GET', '/api/couch/_up');
		await front.send('GET', '/api/couch/_up');
		expect(fastapi.connections).toBe(1);

		const idleSince = Date.now();
		await vi.waitFor(() => expect(closed).toBeGreaterThan(0), { timeout: 4500, interval: 50 });
		expect(closed - idleSince).toBeGreaterThan(2000);
		expect(closed - idleSince).toBeLessThan(4000);
	}, 10_000);

	it('are not limited: waiting long-polls leave room for other requests', async () => {
		fastapi.answer = (res, req) => {
			if (!req.url!.includes('_changes')) res.end();
		};
		const front = await start();
		const polls = Array.from({ length: 300 }, () => front.open('GET', POLL));
		for (const poll of polls) poll.on('error', () => {}).end();
		await vi.waitFor(() => expect(fastapi.received).toHaveLength(300), { timeout: 5000 });

		expect((await front.send('GET', '/api/couch/_session')).status).toBe(200);
		for (const poll of polls) poll.destroy();
	}, 10_000);
});
