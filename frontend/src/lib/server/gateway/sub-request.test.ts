import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import { FakeService, startFront } from '$lib/server/test-support/gateway-harness';

const env = vi.hoisted(() => ({}) as Record<string, string | undefined>);
vi.mock('$env/dynamic/private', () => ({ env }));

import { forwardToFastapi } from './forward';
import { rawTarget } from './upstream';

/**
 * The event SvelteKit builds when a route of ours calls `fetch('/api/couch/…')`: a request of its
 * own, but still with the `platform` of the browser's request.
 */
function subRequestOf(outer: RequestEvent, path: string): RequestEvent {
	const request = new Request(new URL(path, outer.url), { headers: outer.request.headers });
	return {
		...outer,
		request,
		url: new URL(request.url),
		route: { id: '/api/couch/[...path]' },
		isSubRequest: true
	} as RequestEvent;
}

let fastapi: FakeService;

beforeEach(async () => {
	fastapi = await FakeService.start();
	env.MODULE_ROUTES = 'couch=fastapi';
	env.FASTAPI_STAFF_URL = fastapi.url;
});

describe('a request one of our own routes makes', () => {
	it('goes to the path the route asked for, not to the one the browser opened', async () => {
		const front = await startFront((outer) =>
			forwardToFastapi(subRequestOf(outer, '/api/couch/_session?basic=false'))!
		);

		const reply = await front.send('GET', '/api/v1/auth/me', { cookie: 'AuthSession=abc' });

		expect(reply.status).toBe(200);
		expect(fastapi.received.map(({ target }) => target)).toEqual([
			'/api/couch/_session?basic=false'
		]);
		expect(fastapi.received[0].headers.cookie).toContain('AuthSession=abc');
	});

	it('gives the legacy route that path too', async () => {
		const seen: string[] = [];
		const front = await startFront((outer) => {
			seen.push(rawTarget(subRequestOf(outer, '/api/couch/_session')), rawTarget(outer));
			return new Response();
		});

		await front.send('GET', '/api/v1/auth/%6De');

		expect(seen).toEqual(['/api/couch/_session', '/api/v1/auth/%6De']);
	});
});
