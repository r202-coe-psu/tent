import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeService, startFront } from '$lib/server/test-support/gateway-harness';

const env = vi.hoisted(() => ({}) as Record<string, string | undefined>);
vi.mock('$env/dynamic/private', () => ({ env }));

import { forwardToFastapi } from '$lib/server/gateway/forward';
import * as route from './+server';

const PATH = '/api/v1/modules';
const SESSION = { cookie: 'AuthSession=abc_-9' };

let fastapi: FakeService;

/** As `hooks.server.ts` runs it: the migration groups first, then the route. */
const start = () =>
	startFront((event) => forwardToFastapi(event) ?? route.GET(event as never), { routeId: PATH });

beforeEach(async () => {
	fastapi = await FakeService.start();
	env.MODULE_ROUTES = '';
	env.FASTAPI_STAFF_URL = fastapi.url;
});

it('only reads, and is never prerendered', () => {
	expect(Object.keys(route).sort()).toEqual(['GET', 'prerender']);
	expect(route.prerender).toBe(false);
});

describe('GET /api/v1/modules', () => {
	it.each(['', 'couch=legacy'])('goes to FastAPI with MODULE_ROUTES=%j', async (routes) => {
		env.MODULE_ROUTES = routes;
		const front = await start();

		const reply = await front.send('GET', `${PATH}?x=1`, SESSION);

		expect([reply.status, String(reply.body)]).toEqual([200, '{"ok":true}']);
		const [received] = fastapi.received;
		expect([received.method, received.target]).toEqual(['GET', PATH]);
		expect(received.headers).toMatchObject({ ...SESSION, 'x-real-ip': '203.0.113.7' });
	});

	it('passes the refusal of FastAPI on as it is', async () => {
		const body = '{"error":{"code":"UNAUTHENTICATED","message":"You are not signed in"}}';
		fastapi.answer = (res) => res.writeHead(401, { 'content-type': 'application/json' }).end(body);
		const front = await start();

		const reply = await front.send('GET', PATH);

		expect([reply.status, String(reply.body)]).toEqual([401, body]);
	});

	it.each([
		['is down', 'http://127.0.0.1:1'],
		['is not configured', undefined]
	])('answers 503 when FastAPI %s', async (_, url) => {
		env.MODULE_ROUTES = 'couch=legacy';
		env.FASTAPI_STAFF_URL = url;
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const front = await start();

		const reply = await front.send('GET', PATH, SESSION);

		expect(reply.status).toBe(503);
		expect(JSON.parse(String(reply.body))).toEqual({
			error: { code: 'SERVICE_UNAVAILABLE', message: 'The service cannot be reached' }
		});
		expect(JSON.stringify(warn.mock.calls)).not.toContain('abc_-9');
		warn.mockRestore();
	});
});
