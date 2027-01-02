import { describe, expect, it, vi } from 'vitest';
import { FakeService } from '$lib/server/test-support/gateway-harness';

vi.mock('$app/environment', () => ({ building: false, dev: false }));

const publicEnv = vi.hoisted(() => ({
	PUBLIC_PSU_CONSENT_SITE_KEY: 'key-from-env' as string | undefined
}));
vi.mock('$env/dynamic/public', () => ({ env: publicEnv }));

const privateEnv = vi.hoisted(
	() =>
		({ MODULE_ROUTES: 'couch=legacy,incidents=legacy', DEPLOY_PROFILE: 'central' }) as Record<
			string,
			string | undefined
		>
);
vi.mock('$env/dynamic/private', () => ({ env: privateEnv }));

const event = (path = '/') =>
	({
		request: new Request(`http://localhost${path}`),
		route: { id: path === '/' ? '/' : '/api/couch/[...path]' },
		getClientAddress: () => '203.0.113.7'
	}) as never;

describe('hooks.server', () => {
	it('has no server init: print housekeeping is driven by the internal endpoint, not a timer', async () => {
		const setInterval = vi.spyOn(globalThis, 'setInterval');

		const hooks = await import('./hooks.server');
		await (hooks as { init?: () => unknown }).init?.();

		expect(hooks).not.toHaveProperty('init');
		expect(setInterval).not.toHaveBeenCalled();
		setInterval.mockRestore();
	});

	it('lets first-party pages request GPS', async () => {
		const { handle } = await import('./hooks.server');

		const response = await handle({
			event: event(),
			resolve: async () => new Response('ok')
		});

		expect(response.headers.get('Permissions-Policy')).toBe('geolocation=(self)');
	});

	it('stops the server when DEPLOY_PROFILE is wrong', async () => {
		vi.resetModules();
		privateEnv.DEPLOY_PROFILE = 'egde';
		await expect(import('./hooks.server')).rejects.toThrow('DEPLOY_PROFILE');
		privateEnv.DEPLOY_PROFILE = 'central';
		vi.resetModules();
	});

	it('refuses the work of central at an edge, before any route runs', async () => {
		privateEnv.DEPLOY_PROFILE = 'edge';
		const { handle } = await import('./hooks.server');
		const resolve = vi.fn();
		const request = new Request('http://localhost/api/back-office/transfer', { method: 'POST' });
		const route = { id: '/api/back-office/transfer' };

		const response = await handle({ event: { request, route } as never, resolve });

		expect(response.status).toBe(403);
		expect(resolve).not.toHaveBeenCalled();
		privateEnv.DEPLOY_PROFILE = 'central';
	});

	describe('MODULE_ROUTES', () => {
		it('stops the server when it is wrong', async () => {
			vi.resetModules();
			privateEnv.MODULE_ROUTES = 'couch=node';
			await expect(import('./hooks.server')).rejects.toThrow('MODULE_ROUTES');
			privateEnv.MODULE_ROUTES = 'couch=legacy,incidents=legacy';
			vi.resetModules();
		});

		it('decides whether FastAPI or the route in Node answers', async () => {
			const fastapi = await FakeService.start();
			privateEnv.FASTAPI_STAFF_URL = fastapi.url;
			const { handle } = await import('./hooks.server');
			const resolve = vi.fn(async () => new Response('node'));

			const legacy = await handle({ event: event('/api/couch/_up'), resolve });
			expect(await legacy.text()).toBe('node');

			privateEnv.MODULE_ROUTES = 'couch=fastapi';
			const forwarded = await handle({ event: event('/api/couch/_up?a=1'), resolve });
			expect(await forwarded.text()).toBe('{"ok":true}');
			expect(forwarded.headers.get('Permissions-Policy')).toBe('geolocation=(self)');

			expect(resolve).toHaveBeenCalledTimes(1);
			expect(fastapi.received.map((request) => request.target)).toEqual(['/api/couch/_up?a=1']);
			privateEnv.MODULE_ROUTES = 'couch=legacy,incidents=legacy';
		});
	});

	describe('PSU consent site key', () => {
		async function render(html: string) {
			const { handle } = await import('./hooks.server');
			let transformed = '';
			await handle({
				event: event(),
				resolve: async (
					_event: unknown,
					opts?: { transformPageChunk?: (i: { html: string; done: boolean }) => string }
				) => {
					transformed = opts?.transformPageChunk?.({ html, done: true }) ?? html;
					return new Response('ok');
				}
			} as never);
			return transformed;
		}

		it('substitutes the runtime env value as a JS string literal', async () => {
			publicEnv.PUBLIC_PSU_CONSENT_SITE_KEY = 'key-from-env';
			expect(await render('var k = %psu.consent.key%;')).toBe('var k = "key-from-env";');
		});

		it('yields an empty string (banner skipped) when unset and escapes "<"', async () => {
			publicEnv.PUBLIC_PSU_CONSENT_SITE_KEY = undefined;
			expect(await render('var k = %psu.consent.key%;')).toBe('var k = "";');
			publicEnv.PUBLIC_PSU_CONSENT_SITE_KEY = '</script>';
			expect(await render('%psu.consent.key%')).not.toContain('<');
		});
	});
});
