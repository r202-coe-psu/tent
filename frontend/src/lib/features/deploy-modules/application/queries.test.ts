import { QueryClient } from '@tanstack/svelte-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_STATUS_ANSWERS } from '$lib/testing/module-status-answers';
import { routeOfGroup } from './queries';

const fetchFn = vi.fn<typeof fetch>();
const routed = (incidents: string) => () =>
	Promise.resolve(Response.json({ ...MODULE_STATUS_ANSWERS.central, routes: { incidents } }));

let client: QueryClient;
beforeEach(() => {
	client = new QueryClient();
	fetchFn.mockReset();
	vi.stubGlobal('fetch', fetchFn);
});
afterEach(() => vi.unstubAllGlobals());

describe('routeOfGroup', () => {
	it.each(['legacy', 'fastapi'])('is what FastAPI says (%s), asked once', async (route) => {
		fetchFn.mockImplementation(routed(route));

		expect(await routeOfGroup(client, 'incidents')).toBe(route);
		expect(await routeOfGroup(client, 'incidents')).toBe(route);
		expect(fetchFn).toHaveBeenCalledOnce();
	});

	it('waits while the status loads', async () => {
		let answer!: (response: Response) => void;
		fetchFn.mockReturnValue(new Promise((resolve) => (answer = resolve)));
		const settled = vi.fn();

		const route = routeOfGroup(client, 'incidents').finally(settled);
		await new Promise((done) => setTimeout(done, 20));
		expect(settled).not.toHaveBeenCalled();

		answer(await routed('fastapi')());
		expect(await route).toBe('fastapi');
	});

	it('is legacy when the status cannot be read, and asks again next time', async () => {
		fetchFn.mockRejectedValueOnce(new TypeError('offline')).mockImplementation(routed('fastapi'));

		expect(await routeOfGroup(client, 'incidents')).toBe('legacy');
		expect(await routeOfGroup(client, 'incidents')).toBe('fastapi');
	});

	it('is legacy for a group FastAPI does not name', async () => {
		fetchFn.mockImplementation(routed('fastapi'));
		expect(await routeOfGroup(client, 'stock')).toBe('legacy');
	});
});
