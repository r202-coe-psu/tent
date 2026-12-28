import { describe, expect, it, vi } from 'vitest';

vi.mock('$app/environment', () => ({ building: false, dev: false }));

const publicEnv = vi.hoisted(() => ({
	PUBLIC_PSU_CONSENT_SITE_KEY: 'key-from-env' as string | undefined
}));
vi.mock('$env/dynamic/public', () => ({ env: publicEnv }));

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
			event: {} as never,
			resolve: async () => new Response('ok')
		});

		expect(response.headers.get('Permissions-Policy')).toBe('geolocation=(self)');
	});

	describe('PSU consent site key', () => {
		async function render(html: string) {
			const { handle } = await import('./hooks.server');
			let transformed = '';
			await handle({
				event: {} as never,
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
