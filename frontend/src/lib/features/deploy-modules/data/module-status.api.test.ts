import { describe, expect, it, vi } from 'vitest';
import { createAppQueryClient } from '$lib/db/query-client';
import { MODULE_STATUS_ANSWERS } from '$lib/testing/module-status-answers';
import { fetchModuleStatus } from './module-status.api';

const answering = (body: unknown, status = 200) =>
	vi.fn<typeof fetch>(async () => Response.json(body, { status }));

describe('fetchModuleStatus', () => {
	it('asks Node and returns the answer', async () => {
		const fetchFn = answering(MODULE_STATUS_ANSWERS.edge);

		expect(await fetchModuleStatus(fetchFn)).toEqual(MODULE_STATUS_ANSWERS.edge);
		expect(fetchFn.mock.calls[0][0]).toBe('/api/v1/modules');
	});

	it('fails on an answer of another shape', async () => {
		await expect(fetchModuleStatus(answering({ modules: { a: 'maybe' } }))).rejects.toThrow();
	});

	it.each([401, 403, 503])('a %i never looks like an expired session', async (status) => {
		const onAuthFailure = vi.fn(async () => 'expired' as const);
		const client = createAppQueryClient({ onAuthFailure, onMutationExpired: vi.fn() });
		const run = (queryFn: () => Promise<unknown>) =>
			client.fetchQuery({ queryKey: [String(queryFn)], queryFn, retry: false });

		await expect(run(() => fetchModuleStatus(answering({}, status)))).rejects.toThrow();
		expect(onAuthFailure).not.toHaveBeenCalled();

		// The same status on an ordinary error does reach it, so the check above can fail.
		const ordinary = () => Promise.reject(Object.assign(new Error('x'), { status: 401 }));
		await expect(run(ordinary)).rejects.toThrow();
		expect(onAuthFailure).toHaveBeenCalledOnce();
	});
});
