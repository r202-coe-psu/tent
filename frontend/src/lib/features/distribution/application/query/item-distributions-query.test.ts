// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';

type Placeholder = (previous: unknown, query?: { queryKey: readonly unknown[] }) => unknown;
type QueryOptions = { queryKey: readonly unknown[]; placeholderData?: Placeholder };
const captured: { options?: () => QueryOptions } = {};

vi.mock('@tanstack/svelte-query', async (importOriginal) => ({
	...(await importOriginal<typeof import('@tanstack/svelte-query')>()),
	createQuery: (options: () => QueryOptions) => {
		captured.options = options;
		return {};
	}
}));
vi.mock('./shared', async (importOriginal) => ({
	...(await importOriginal<typeof import('./shared')>()),
	resolveShelterCode: (override?: string) => override ?? 'SH001'
}));

import { distributionKeys } from './keys';
import { useItemDistributionTotals, useItemRecipientsAmong } from './read-queries';

const A = 'item_master:a';
const B = 'item_master:b';

function totals(items: string[], shelter = 'SH001') {
	useItemDistributionTotals(items, true, shelter);
	return captured.options!();
}
function recipients(items: string[], people: string[], shelter = 'SH001') {
	useItemRecipientsAmong(items, people, true, shelter);
	return captured.options!();
}

describe('one-time item query keys', () => {
	it('are not under the logs prefix, so a distribution does not refetch them', () => {
		const logsPrefix = [...distributionKeys.shelter('SH001'), 'logs'];
		for (const { queryKey } of [totals([A]), recipients([A], ['evacuee:1'])]) {
			expect(queryKey.slice(0, logsPrefix.length)).not.toEqual(logsPrefix);
			expect(queryKey.slice(0, 2)).toEqual([...distributionKeys.shelter('SH001')]);
		}
	});

	it('do not depend on the order of the ids', () => {
		expect(totals([B, A]).queryKey).toEqual(totals([A, B]).queryKey);
		expect(recipients([B, A], ['evacuee:2', 'evacuee:1']).queryKey).toEqual(
			recipients([A, B], ['evacuee:1', 'evacuee:2']).queryKey
		);
	});

	it('change when the people change', () => {
		expect(recipients([A], ['evacuee:1']).queryKey).not.toEqual(
			recipients([A], ['evacuee:1', 'evacuee:2']).queryKey
		);
	});
});

describe('useItemRecipientsAmong while a new answer loads', () => {
	const last = [{ item_id: A, recipient_id: 'evacuee:1' }];

	it('keeps the last answer when only the people changed', () => {
		const previous = recipients([A], ['evacuee:1']);
		const next = recipients([A], ['evacuee:1', 'evacuee:2']);
		expect(next.placeholderData!(last, previous)).toBe(last);
	});

	it('shows nothing from another shelter or another item list', () => {
		const next = recipients([A], ['evacuee:1']);
		expect(next.placeholderData!(last, recipients([A], ['evacuee:1'], 'SH002'))).toBeUndefined();
		expect(next.placeholderData!(last, recipients([A, B], ['evacuee:1']))).toBeUndefined();
		expect(next.placeholderData!(undefined, undefined)).toBeUndefined();
	});
});
