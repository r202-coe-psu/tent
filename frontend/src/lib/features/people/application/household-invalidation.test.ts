import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
	peopleKeys,
	useCancelEvacueePreRegistration,
	useCancelPreRegistration,
	useChangeHouseholdZone,
	useCheckInEvacuee,
	useCheckOutEvacuee,
	useMergeHouseholds,
	usePatchEvacuee,
	usePromoteReportIn,
	useRecordMovement,
	useRevertEvacueeStatus
} from './queries';

type Callback = (...args: unknown[]) => void;
type Mutation = { onSettled?: Callback; onSuccess?: Callback };

const invalidateQueries = vi.hoisted(() => vi.fn());

vi.mock('@tanstack/svelte-query', async (importOriginal) => ({
	...(await importOriginal<typeof import('@tanstack/svelte-query')>()),
	useQueryClient: () => ({ invalidateQueries }),
	createMutation: (options: () => unknown) => options()
}));

const MEMBER = 'evacuee:member';
const saved = { _id: MEMBER };
const variables = { evacuee: saved, evacueeId: MEMBER, householdId: 'household:h' };

/** Runs what the hook does after a save that went through. */
function finish(hook: () => unknown) {
	const mutation = hook() as Mutation;
	mutation.onSuccess?.(saved, variables);
	mutation.onSettled?.(saved, null, variables);
}

/** True when the finished mutation refreshed the cached query stored under `key`. */
function refreshed(key: readonly unknown[]): boolean {
	return invalidateQueries.mock.calls.some(([{ queryKey }]) =>
		(queryKey as unknown[]).every((part, i) => part === key[i])
	);
}

beforeEach(() => invalidateQueries.mockClear());

// The family page locks itself by `household.status`, which follows its members' stays.
describe.each([
	['patching a person', usePatchEvacuee],
	['reporting in', usePromoteReportIn],
	['checking in', useCheckInEvacuee],
	['checking out', useCheckOutEvacuee],
	['recording a movement', useRecordMovement],
	['reverting a status', useRevertEvacueeStatus],
	["cancelling one person's pre-registration", useCancelEvacueePreRegistration],
	['cancelling a family', useCancelPreRegistration],
	['a family zone move', useChangeHouseholdZone],
	['a family merge', useMergeHouseholds]
])('after %s', (_name, hook) => {
	it("refreshes the family page and the person's profile", () => {
		finish(hook);

		expect(refreshed(peopleKeys.household('household:h'))).toBe(true);
		expect(refreshed(peopleKeys.households())).toBe(true);
		expect(refreshed(peopleKeys.evacuee(MEMBER))).toBe(true);
		expect(refreshed(peopleKeys.evacuees())).toBe(true);
	});
});

describe.each([
	["cancelling one person's pre-registration", useCancelEvacueePreRegistration],
	['cancelling a family', useCancelPreRegistration],
	['a family zone move', useChangeHouseholdZone],
	['a family merge', useMergeHouseholds]
])('after %s that failed part way', (_name, hook) => {
	it('still refreshes the people it had already changed', () => {
		(hook() as unknown as Mutation).onSettled?.(undefined, new Error('offline'), variables);

		expect(refreshed(peopleKeys.evacuee(MEMBER))).toBe(true);
		expect(refreshed(peopleKeys.household('household:h'))).toBe(true);
	});
});

it('refreshes an open family page along with the family list (live changes use the list key)', () => {
	const list = peopleKeys.households();
	expect(peopleKeys.household('household:h').slice(0, list.length)).toEqual([...list]);
});
