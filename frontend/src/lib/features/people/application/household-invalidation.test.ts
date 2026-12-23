import { beforeEach, describe, expect, it, vi } from 'vitest';
import { peopleKeys, useChangeHouseholdZone, useMergeHouseholds } from './queries';

type Mutation = { onSettled?: () => void; onSuccess?: () => void };

const invalidateQueries = vi.hoisted(() => vi.fn());

vi.mock('@tanstack/svelte-query', async (importOriginal) => ({
	...(await importOriginal<typeof import('@tanstack/svelte-query')>()),
	useQueryClient: () => ({ invalidateQueries }),
	createMutation: (options: () => unknown) => options()
}));

/** True when a finished mutation refreshed the cached query stored under `key`. */
function refreshed(key: readonly unknown[]): boolean {
	return invalidateQueries.mock.calls.some(([{ queryKey }]) =>
		(queryKey as unknown[]).every((part, i) => part === key[i])
	);
}

beforeEach(() => invalidateQueries.mockClear());

describe.each([
	['a family zone move', useChangeHouseholdZone],
	['a family merge', useMergeHouseholds]
])('after %s', (_name, hook) => {
	it('refreshes every profile and family page it touched, even when it failed part way', () => {
		(hook() as unknown as Mutation).onSettled?.();

		expect(refreshed(peopleKeys.evacuee('evacuee:member'))).toBe(true);
		expect(refreshed(peopleKeys.household('household:either-one'))).toBe(true);
		expect(refreshed(peopleKeys.evacuees())).toBe(true);
		expect(refreshed(peopleKeys.households())).toBe(true);
	});
});
