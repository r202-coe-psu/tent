import { describe, expect, it, vi } from 'vitest';
import type { ViewRow } from '$lib/db/couch-view';
import { donorNameKey, findDonationsByDonorName } from './ledger-donor-search';

type Query = {
	startkey: [string, unknown];
	startkey_docid?: string;
	skip?: number;
	limit: number;
	descending: boolean;
};

/** `donation_received_by_name` over `rows`, already newest first. */
function view(rows: ViewRow[]) {
	return {
		readAppView: vi.fn(async (_view: string, query: object) => {
			const { startkey_docid, skip = 0, limit } = query as Query;
			const start = startkey_docid ? rows.findIndex((r) => r.id === startkey_docid) : 0;
			return rows.slice(start + skip, start + skip + limit);
		})
	};
}
const row = (i: number, receivedAt = '2026-12-25T00:00:00.000Z'): ViewRow => ({
	id: `donation:${i}`,
	key: ['ป้าแดง', receivedAt],
	value: null
});
const many = (n: number) => Array.from({ length: n }, (_, i) => row(i));

describe('findDonationsByDonorName', () => {
	it('reads the view newest first, ids only, on the normalized name', async () => {
		const repo = view(many(2));
		await findDonationsByDonorName(repo, donorNameKey('  Pa   DAENG '));
		expect(repo.readAppView).toHaveBeenCalledExactlyOnceWith('donation_received_by_name', {
			startkey: ['pa daeng', {}],
			endkey: ['pa daeng'],
			descending: true,
			limit: 1000
		});
	});

	it('reads every page of the view past 1,000 donations', async () => {
		const repo = view(many(1500));
		const progress = vi.fn();
		const found = await findDonationsByDonorName(repo, 'ป้าแดง', progress);
		expect(found.truncated).toBe(false);
		expect(new Set(found.ids).size).toBe(1500);
		expect(repo.readAppView).toHaveBeenLastCalledWith(
			'donation_received_by_name',
			expect.objectContaining({ startkey_docid: 'donation:999', skip: 1 })
		);
		expect(progress.mock.calls).toEqual([[1000], [1500]]);
	});

	it('stops at the newest 2,000 and says so; exactly 2,000 is complete', async () => {
		const over = await findDonationsByDonorName(view(many(2001)), 'ป้าแดง');
		expect(over).toMatchObject({ truncated: true });
		expect(over.ids).toHaveLength(2000);
		expect(over.ids).not.toContain('donation:2000');
		const exact = await findDonationsByDonorName(view(many(2000)), 'ป้าแดง');
		expect(exact).toMatchObject({ truncated: false });
		expect(exact.ids).toHaveLength(2000);
	});

	it('returns old donations too: no date is asked for', async () => {
		const repo = view([row(1), row(2, '2025-01-01T00:00:00.000Z')]);
		const { ids } = await findDonationsByDonorName(repo, 'ป้าแดง');
		expect(ids).toEqual(['donation:1', 'donation:2']);
	});

	it('returns the donations of every donor sharing the word', async () => {
		const repo = view([row(1), row(2), row(3)]);
		const { ids } = await findDonationsByDonorName(repo, 'หาดใหญ่');
		expect(ids).toEqual(['donation:1', 'donation:2', 'donation:3']);
	});

	it('fails as a whole when a later page fails', async () => {
		const repo = view(many(1500));
		repo.readAppView.mockResolvedValueOnce(many(1000)).mockRejectedValueOnce(new Error('down'));
		await expect(findDonationsByDonorName(repo, 'ป้าแดง')).rejects.toThrow('down');
	});
});
