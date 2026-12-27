import { beforeEach, describe, expect, it, vi } from 'vitest';

const listPage = vi.hoisted(() => vi.fn());
vi.mock('$lib/features/referrals', () => ({ referralRepository: () => ({ listPage }) }));

import { listSentReferrals } from './sent-referrals';

const page = (ids: string[], hasMore: boolean, bookmark: string | null) => ({
	items: ids.map((_id) => ({ _id })),
	hasMore,
	bookmark
});
const ids = async () => (await listSentReferrals()).map((referral) => referral._id);

describe('listSentReferrals', () => {
	beforeEach(() => listPage.mockReset());

	it('reads every page, passing each bookmark on', async () => {
		listPage
			.mockResolvedValueOnce(page(['a', 'b'], true, 'p2'))
			.mockResolvedValueOnce(page(['c'], true, 'p3'))
			.mockResolvedValueOnce(page(['d'], false, null));

		expect(await ids()).toEqual(['a', 'b', 'c', 'd']);
		expect(listPage.mock.calls.map(([filter]) => filter.bookmark)).toEqual([undefined, 'p2', 'p3']);
		expect(listPage.mock.calls[0][0]).toMatchObject({ direction: 'outgoing', status: 'sent' });
	});

	it.each([null, 'p2'])('stops when a page brings no new bookmark (%s)', async (last) => {
		listPage
			.mockResolvedValueOnce(page(['a'], true, 'p2'))
			.mockResolvedValue(page(['b'], true, last));

		expect(await ids()).toEqual(['a', 'b']);
	});

	it('fails when a later page fails, instead of returning part of the list', async () => {
		listPage
			.mockResolvedValueOnce(page(['a'], true, 'p2'))
			.mockRejectedValueOnce(new Error('offline'));

		await expect(listSentReferrals()).rejects.toThrow('offline');
	});
});
