import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppQueryClient } from '$lib/db/query-client';
import { endpointStore } from '$lib/stores/endpoint.svelte';
import { AuthError, CannotConnectError, NotFoundError } from '$lib/utils/errors';
import { staffApi, StaffApiRefusal } from './staff';

const PATH = '/api/v1/things';
const refusal = (status: number, code: string) => () =>
	Response.json({ error: { code, message: 'ทำไม่ได้' } }, { status });
const offline = () => {
	throw new TypeError('fetch failed');
};
/** Answers in order; the last one repeats. */
const answering = (...answers: (() => Response)[]) =>
	vi.fn<typeof fetch>(async () => (answers.length > 1 ? answers.shift()! : answers[0])());
const ok = () => Response.json({ a: 1 });

beforeEach(() => {
	vi.spyOn(globalThis, 'setTimeout').mockImplementation((run) => {
		(run as () => void)();
		return 0 as unknown as ReturnType<typeof setTimeout>;
	});
	endpointStore.markConnected();
});

describe('staffApi', () => {
	it('sends the query and the body, with the session cookie', async () => {
		const fetchFn = answering(ok);

		const query = { shelter_code: 'SH001' };
		expect(await staffApi(PATH, { method: 'POST', query, body: { b: 'ก' }, fetchFn })).toEqual({
			a: 1
		});
		const [url, init] = fetchFn.mock.calls[0];
		expect(url).toBe(`${PATH}?shelter_code=SH001`);
		expect(init).toMatchObject({ method: 'POST', credentials: 'include', body: '{"b":"ก"}' });
	});

	it('says why it was refused, and never looks like an expired session', async () => {
		const fetchFn = answering(refusal(403, 'FORBIDDEN'));
		const onAuthFailure = vi.fn(async () => 'expired' as const);
		const client = createAppQueryClient({ onAuthFailure, onMutationExpired: vi.fn() });

		const queryFn = () => staffApi(PATH, { fetchFn });
		const error = await client
			.fetchQuery({ queryKey: [PATH], queryFn, retry: false })
			.catch((e) => e);
		expect(error).toBeInstanceOf(StaffApiRefusal);
		expect(error).toMatchObject({ message: 'ทำไม่ได้', code: 'FORBIDDEN' });
		expect(onAuthFailure).not.toHaveBeenCalled();
		expect(endpointStore.status).toBe('connected');
	});

	it('tells an expired session and a missing document apart from a refusal', async () => {
		const failing = (answer: () => Response) =>
			expect(staffApi(PATH, { fetchFn: answering(answer) })).rejects;
		// `AuthError` is what the query client opens the login for.
		await failing(refusal(401, 'UNAUTHENTICATED')).toBeInstanceOf(AuthError);
		await failing(refusal(404, 'NOT_FOUND')).toBeInstanceOf(NotFoundError);
	});

	it.each([
		['the 404 of SvelteKit', () => Response.json({ message: 'Not Found' }, { status: 404 })],
		['a page', () => new Response('<html>')]
	])('asks to reload the page on %s', async (_, answer) => {
		await expect(staffApi(PATH, { fetchFn: answering(answer) })).rejects.toThrow('โหลดหน้านี้ใหม่');
	});

	it('sends a read again when the connection fails', async () => {
		const fetchFn = answering(offline, refusal(503, 'SERVICE_UNAVAILABLE'), ok);

		expect(await staffApi(PATH, { fetchFn })).toEqual({ a: 1 });
		expect(fetchFn).toHaveBeenCalledTimes(3);
		expect(endpointStore.status).toBe('connected');
	});

	it('gives up after three and shows the banner', async () => {
		const fetchFn = answering(offline);

		await expect(staffApi(PATH, { fetchFn })).rejects.toBeInstanceOf(CannotConnectError);
		expect(fetchFn).toHaveBeenCalledTimes(3);
		expect(endpointStore.status).toBe('disconnected');
	});

	it('sends a write once, unless the caller says it is repeatable', async () => {
		const once = answering(offline);
		await expect(staffApi(PATH, { method: 'POST', fetchFn: once })).rejects.toThrow();
		expect(once).toHaveBeenCalledTimes(1);

		const again = answering(offline, ok);
		await staffApi(PATH, { method: 'POST', repeatable: true, fetchFn: again });
		expect(again).toHaveBeenCalledTimes(2);
	});
});
