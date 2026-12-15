import { describe, expect, it } from 'vitest';
import type { PendingDonationRow } from './back-office';
import {
	buildReceivedFindBody,
	donationChannelSelector,
	matchesDonationChannel,
	matchesDonationSource,
	parseDonationChannel,
	DONATION_QUEUE_FILTERS,
	DONATION_QUEUE_STATUSES,
	DONATION_STATUS_ALLOWLIST,
	filterDonationQueue,
	isAllowedDonationStatus,
	filterForLegacyTab,
	mergeQueueResponses,
	parseQueueFilter,
	queueGroupOf
} from './donation-queue';

const row = (over: Partial<PendingDonationRow>): PendingDonationRow => ({
	shelter_code: 'SH001',
	status: 'pending_review',
	donor_name: 'ผู้บริจาค',
	donor_phone: null,
	item_count: 1,
	items: [],
	point_receipts: [],
	...over
});

describe('booking list filters (#617)', () => {
	const rows = [
		row({ booking_ref: 'DN-1', status: 'pending_review' }),
		row({ booking_ref: 'DN-2', status: 'verifying' }),
		row({ booking_ref: 'DN-3', status: 'declared' })
	];

	it('groups review apart from drop-off', () => {
		expect(queueGroupOf('pending_review')).toBe('pending');
		expect(queueGroupOf('verifying')).toBe('awaiting');
		expect(queueGroupOf('declared')).toBe('awaiting');
	});

	it('narrows to one group, or shows both', () => {
		expect(filterDonationQueue(rows, 'pending').map((r) => r.booking_ref)).toEqual(['DN-1']);
		expect(filterDonationQueue(rows, 'awaiting').map((r) => r.booking_ref)).toEqual([
			'DN-2',
			'DN-3'
		]);
		expect(filterDonationQueue(rows, 'all')).toHaveLength(3);
	});

	it('reads an unknown filter as "all"', () => {
		expect(parseQueueFilter('awaiting')).toBe('awaiting');
		expect(parseQueueFilter('bogus')).toBe('all');
		expect(parseQueueFilter(null)).toBe('all');
	});

	it('sends the old tab links to the filter that matches them', () => {
		expect(filterForLegacyTab('scan')).toBe('awaiting');
		expect(filterForLegacyTab('pending')).toBe('pending');
		expect(filterForLegacyTab('needs')).toBeNull();
	});
});

describe('mergeQueueResponses', () => {
	it('keeps one row per booking and keeps walk-ins addressed by doc id', () => {
		const merged = mergeQueueResponses([
			[row({ booking_ref: 'DN-1' })],
			[row({ booking_ref: 'DN-1', status: 'verifying' }), row({ donation_id: 'donation:w1' })],
			[row({})]
		]);
		expect(merged.map((r) => r.booking_ref ?? r.donation_id)).toEqual(['DN-1', 'donation:w1']);
	});
});

describe('received filter (#821)', () => {
	const rows = [
		row({ booking_ref: 'DN-1', status: 'pending_review' }),
		row({ booking_ref: 'DN-2', status: 'declared' }),
		row({ booking_ref: 'DN-3', status: 'received' })
	];

	it('E1: adds "รับแล้ว" after the existing filters, leaving them as they were', () => {
		expect(DONATION_QUEUE_FILTERS.map((f) => f.value)).toEqual([
			'all',
			'pending',
			'awaiting',
			'received'
		]);
		expect(DONATION_QUEUE_FILTERS.at(-1)?.label).toBe('รับแล้ว');
		expect(parseQueueFilter('received')).toBe('received');
		expect(parseQueueFilter('bogus')).toBe('all');
	});

	it('E1c: the open queue statuses never include received', () => {
		expect([...DONATION_QUEUE_STATUSES]).toEqual(['pending_review', 'verifying', 'declared']);
	});

	it('E8: "ทั้งหมด", pending and awaiting never contain a received row', () => {
		for (const f of ['all', 'pending', 'awaiting'] as const) {
			expect(filterDonationQueue(rows, f).map((r) => r.status)).not.toContain('received');
		}
		expect(filterDonationQueue(rows, 'all')).toHaveLength(2);
		expect(queueGroupOf('received')).toBe('received');
		expect(filterDonationQueue(rows, 'received').map((r) => r.booking_ref)).toEqual(['DN-3']);
	});

	it('E9: the status allowlist is the open statuses plus received', () => {
		expect([...DONATION_STATUS_ALLOWLIST]).toEqual([
			'pending_review',
			'verifying',
			'declared',
			'received'
		]);
		expect(isAllowedDonationStatus('received')).toBe(true);
		for (const bad of ['rejected', 'cancelled', '', 'RECEIVED', 'declared,received']) {
			expect(isAllowedDonationStatus(bad)).toBe(false);
		}
	});

	it('E6: the _find body is bounded, index-pinned, bookmark-paged and has no skip', () => {
		const first = buildReceivedFindBody();
		expect(first).toEqual({
			selector: { type: 'donation', status: 'received' },
			sort: [{ type: 'desc' }, { status: 'desc' }, { received_at: 'desc' }, { _id: 'desc' }],
			use_index: ['_design/donation-received-list', 'donation-received-by-received-at'],
			allow_fallback: false,
			limit: 20
		});
		expect(buildReceivedFindBody('bm')).toMatchObject({ bookmark: 'bm' });
		expect(buildReceivedFindBody(null)).not.toHaveProperty('bookmark');
		expect(first).not.toHaveProperty('skip');
	});
});

describe('donation channel filter (CR-274 FR-8)', () => {
	it('parseDonationChannel: omitted = default, m6 = m6, anything else null (400)', () => {
		expect(parseDonationChannel(null)).toBe('default');
		expect(parseDonationChannel(undefined)).toBe('default');
		expect(parseDonationChannel('')).toBe('default');
		expect(parseDonationChannel('m6')).toBe('m6');
		for (const bad of ['M6', 'walk_in', 'default', ' m6'])
			expect(parseDonationChannel(bad)).toBeNull();
	});

	it('donationChannelSelector: default adds no clause, so every channel and legacy docs match', () => {
		expect(donationChannelSelector('default')).toEqual({});
		expect(donationChannelSelector('m6')).toEqual({ channel: 'm6' });
	});

	it('matchesDonationChannel: default keeps every channel (M6 included), m6 only m6', () => {
		expect(matchesDonationChannel({}, 'default')).toBe(true);
		expect(matchesDonationChannel({ channel: null }, 'default')).toBe(true);
		expect(matchesDonationChannel({ channel: 'walk_in' }, 'default')).toBe(true);
		expect(matchesDonationChannel({ channel: 'm6' }, 'default')).toBe(true);
		expect(matchesDonationChannel({ channel: 'm6' }, 'm6')).toBe(true);
		expect(matchesDonationChannel({}, 'm6')).toBe(false);
	});

	it('buildReceivedFindBody puts the m6 channel in the selector, never after the query', () => {
		expect(buildReceivedFindBody(null, 'm6').selector).toEqual({
			type: 'donation',
			status: 'received',
			channel: 'm6'
		});
	});
});

describe('matchesDonationSource — the "ที่มา" filter', () => {
	const solicited = { is_unsolicited: false, channel: 'public' };
	const unsolicited = { is_unsolicited: true, channel: 'walk_in' };
	const legacy = {};
	const m6 = { is_unsolicited: false, channel: 'm6' };

	it('keeps every row under "ทั้งหมด", M6 deliveries included', () => {
		for (const row of [solicited, unsolicited, legacy, m6])
			expect(matchesDonationSource(row, 'all')).toBe(true);
	});

	it('splits donations by the announcement, a row without the flag counting as on it', () => {
		expect(matchesDonationSource(solicited, 'solicited')).toBe(true);
		expect(matchesDonationSource(legacy, 'solicited')).toBe(true);
		expect(matchesDonationSource(unsolicited, 'solicited')).toBe(false);
		expect(matchesDonationSource(unsolicited, 'unsolicited')).toBe(true);
		expect(matchesDonationSource(solicited, 'unsolicited')).toBe(false);
	});

	it('leaves an M6 delivery out of both "ตามประกาศ" and "ไม่อยู่ในประกาศ"', () => {
		expect(matchesDonationSource(m6, 'solicited')).toBe(false);
		expect(matchesDonationSource(m6, 'unsolicited')).toBe(false);
	});
});
