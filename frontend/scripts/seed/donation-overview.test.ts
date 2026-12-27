import { describe, expect, it } from 'vitest';
import { buildDonationOverview } from '$lib/features/donations/domain/donation-overview';
import { buildDonationOverviewDocs } from './donation-overview';

describe('donation overview seed', () => {
	it.each(['2026-12-11T01:00:00+07:00', '2026-12-11T15:00:00+07:00', '2026-12-11T23:30:00+07:00'])(
		'fills every part of the tab when seeded at %s',
		(at) => {
			const now = Date.parse(at);
			const points = [
				{ id: 'A', name: 'จุดรับ A' },
				{ id: 'B', name: 'จุดรับ B' }
			];
			const { donations, campaigns } = buildDonationOverviewDocs({
				shelterCode: 'SH001',
				now,
				pointIds: ['A', 'B'],
				catalogItem: { id: 'item_master:rice', unit: 'kg' }
			});
			const overview = buildDonationOverview({
				shelterCode: 'SH001',
				donations,
				campaigns,
				stockLedgers: [],
				points,
				range: { from: '2026-12-05', to: '2026-12-11' },
				now
			});
			for (const [group, count] of Object.entries(overview.statuses)) {
				expect(count, group).toBeGreaterThan(0);
			}
			for (const [outcome, count] of Object.entries(overview.attendance)) {
				expect(count, outcome).toBeGreaterThan(0);
			}
			expect(overview.pendingReview.count).toBeGreaterThan(0);
			expect(overview.receivedToday.slips).toBeGreaterThan(0);
			expect(overview.openNeeds.critical).toBeGreaterThan(0);
			expect(overview.upcoming.length).toBeGreaterThan(4);
			expect(overview.overdue.length).toBeGreaterThan(3);
			expect(overview.daily.every((d) => d.public > 0 && d.m6 > 0 && d.walkIn > 0)).toBe(true);
		}
	);
});
