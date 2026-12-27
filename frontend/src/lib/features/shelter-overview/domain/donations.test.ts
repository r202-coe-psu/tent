import { describe, expect, it } from 'vitest';
import type { PendingDonationRow } from '$lib/features/donations';
import { donationSlip, incomingDonations } from './donations';

const NOW = Date.parse('2026-12-26T10:00:00+07:00');
const POINTS = [
	{ id: 'p1', name: 'ประตู 1' },
	{ id: 'p2', name: 'โรงยิม' }
];

const line = (over = {}) => ({
	free_text: 'ข้าวสาร',
	qty: '10',
	unit: 'กก.',
	review_status: 'approved',
	drop_off_point_id: 'p1',
	...over
});
const slot = (date: string, from: string, to: string) => ({ date, from, to });
const booking = (ref: string, over = {}) =>
	({
		booking_ref: ref,
		shelter_code: 'SH001',
		status: 'verifying',
		donor_name: 'สมชาย ใจดี',
		donor_phone: '0812344021',
		donor_email: 'somchai@example.com',
		delivery_method: 'self_dropoff',
		item_count: 1,
		items: [line()],
		point_receipts: [],
		slot: slot('2026-12-26', '13:00', '15:00'),
		...over
	}) as unknown as PendingDonationRow;

const incoming = (rows: PendingDonationRow[]) =>
	incomingDonations(rows, { shelterCode: 'SH001', points: POINTS, now: NOW }).nearest;

describe('incomingDonations (FR-MCR-71, FR-MCR-85)', () => {
	it('lists the 3 nearest appointments, one row per booking', () => {
		const rows = incoming([
			booking('D', { slot: slot('2026-12-28', '09:00', '10:00') }),
			booking('B', { slot: slot('2026-12-26', '15:00', '17:00') }),
			booking('A'),
			booking('C', { slot: slot('2026-12-27', '09:00', '10:00') })
		]);
		expect(rows.map((r) => [r.ref, r.when])).toEqual([
			['A', 'วันนี้ 13:00–15:00'],
			['B', 'วันนี้ 15:00–17:00'],
			['C', 'พรุ่งนี้ 09:00–10:00']
		]);
	});

	it('counts the bookings beyond the 3 shown, leaving out those not coming', () => {
		const more = (rows: PendingDonationRow[]) =>
			incomingDonations(rows, { shelterCode: 'SH001', points: POINTS, now: NOW }).moreCount;
		const three = [booking('A'), booking('B'), booking('C')];
		expect(more(three)).toBe(0);
		expect(
			more([
				...three,
				booking('D'),
				booking('E'),
				booking('review', { status: 'pending_review' }),
				booking('other', { shelter_code: 'SH002' })
			])
		).toBe(2);
	});

	it('leaves out what is past its slot, not approved, fully received or for another shelter', () => {
		expect(
			incoming([
				booking('past', { slot: slot('2026-12-26', '08:00', '09:59') }),
				booking('review', { status: 'pending_review' }),
				booking('rejected', { items: [line({ review_status: 'rejected' })] }),
				booking('received', { point_receipts: [{ point_id: 'p1', line_nos: [0] }] }),
				booking('other', { shelter_code: 'SH002' }),
				booking('no-date', { slot: undefined })
			])
		).toEqual([]);
	});

	it('keeps a booking until its slot ends', () => {
		expect(incoming([booking('A', { slot: slot('2026-12-26', '08:00', '10:00') })])).toHaveLength(
			1
		);
	});

	it('uses the arrival day when there is no slot, open until that day ends', () => {
		const rows = incoming([
			booking('today', { slot: undefined, eta: '2026-12-26' }),
			booking('yesterday', { slot: undefined, eta: '2026-12-25' })
		]);
		expect(rows.map((r) => [r.ref, r.when])).toEqual([['today', 'วันนี้']]);
	});

	it('names the first point and how many more, counting only lines still to come', () => {
		const [row] = incoming([
			booking('A', {
				items: [
					line(),
					line({ drop_off_point_id: 'p2' }),
					line({ drop_off_point_id: 'p2' }),
					line({ review_status: 'rejected', drop_off_point_id: 'p1' })
				]
			})
		]);
		expect([row.pointLabel, row.itemCount]).toEqual(['ประตู 1 และอีก 1 จุด', 3]);
	});

	it('says any point when the donor was given none, and the delivery method for a parcel', () => {
		const items = [line({ drop_off_point_id: null })];
		expect(incoming([booking('A', { items })])[0].pointLabel).toBe('ส่งได้ทุกจุดรับ');
		expect(incoming([booking('A', { items, delivery_method: 'parcel' })])[0].pointLabel).not.toBe(
			'ส่งได้ทุกจุดรับ'
		);
	});
});

describe('a drop-off point that cannot be named', () => {
	it('is not shown as "any point"', () => {
		const items = [line({ drop_off_point_id: 'deleted' })];
		expect(incoming([booking('A', { items })])[0].pointLabel).toBe('ไม่พบชื่อจุดรับ');
	});
});

describe('donationSlip (FR-MCR-86)', () => {
	it('masks the donor and carries no full contact or email anywhere', () => {
		const slip = donationSlip(booking('A'), { points: POINTS, now: NOW });
		expect(slip).toMatchObject({
			ref: 'A',
			donorName: 'สมชาย ใ****',
			donorPhone: 'xxx-xxx-4021',
			when: 'วันนี้ 13:00–15:00',
			items: [{ name: 'ข้าวสาร', qty: '10', unit: 'กก.', point: 'ประตู 1' }]
		});
		expect(JSON.stringify(slip)).not.toMatch(/ใจดี|0812344021|example\.com/);
	});
});
