import { describe, expect, it } from 'vitest';
import type { DonationCampaign, StockLedger } from '$lib/features/operations';
import type { PublicDonationDoc } from './public-donation';
import {
	attendanceOf,
	buildDonationOverview,
	dailyReceived,
	nextOverviewChangeAt,
	statusCounts,
	type OverviewAppointment,
	type OverviewSlip
} from './donation-overview';

/** 11 Dec 2026, 15:00 in Bangkok. */
const NOW = Date.parse('2026-12-11T15:00:00+07:00');
const WEEK = { from: '2026-12-05', to: '2026-12-11' };

let seq = 0;
type Over = Partial<Omit<PublicDonationDoc, 'logistics'>> & {
	slot?: [date: string, from: string, to: string];
	logistics?: PublicDonationDoc['logistics'];
};
/** An approved web booking with one line of rice, unless told otherwise. */
function donation({ slot, ...over }: Over = {}): PublicDonationDoc {
	seq += 1;
	return {
		_id: `donation:D${seq}`,
		type: 'donation',
		shelter_code: 'SH001',
		channel: 'public',
		kind: 'items',
		status: 'verifying',
		booking_ref: `DN-${seq}`,
		donor: { name: 'สมชาย ใจดี', phone: '0812344021', phone_hash: `hash-${seq}` },
		items: [
			{
				item_id: 'item:rice',
				free_text: 'ข้าวสาร',
				qty: '80',
				unit: 'กก.',
				review_status: 'approved'
			}
		],
		campaign_id: null,
		declared_at: '2026-12-09T07:20:00.000Z',
		received_at: null,
		...(slot
			? {
					logistics: {
						delivery_method: 'self_dropoff',
						slot: { date: slot[0], from: slot[1], to: slot[2] }
					}
				}
			: {}),
		...over
	} as unknown as PublicDonationDoc;
}

describe('attendanceOf', () => {
	const count = (...docs: PublicDonationDoc[]) => attendanceOf(docs, WEEK, NOW);

	it('counts a no-show only once the window has ended, on the Bangkok clock', () => {
		const ends = (to: string) => donation({ slot: ['2026-12-11', '13:00', to] });
		expect(count(ends('14:59'))).toEqual({ came: 0, noShow: 1, cancelled: 0 });
		expect(count(ends('15:00'))).toEqual({ came: 0, noShow: 0, cancelled: 0 });
		expect(count(ends('15:01'))).toEqual({ came: 0, noShow: 0, cancelled: 0 });
	});

	it('counts goods received late as having come', () => {
		const late = donation({
			slot: ['2026-12-10', '09:00', '11:00'],
			status: 'received',
			received_at: '2026-12-11T04:00:00.000Z'
		});
		expect(count(late)).toEqual({ came: 1, noShow: 0, cancelled: 0 });
	});

	it('counts a donor whose goods one drop-off point already took in as having come', () => {
		const partly = donation({
			slot: ['2026-12-10', '09:00', '11:00'],
			point_receipts: [{ point_id: 'A', line_nos: [0] }] as never
		});
		expect(count(partly)).toEqual({ came: 1, noShow: 0, cancelled: 0 });
	});

	it('counts an expired booking as a no-show once its window has passed, not before', () => {
		const expired = (date: string) =>
			donation({ slot: [date, '09:00', '11:00'], status: 'expired' });
		expect(count(expired('2026-12-10'))).toEqual({ came: 0, noShow: 1, cancelled: 0 });
		expect(
			attendanceOf([expired('2026-12-12')], { from: '2026-12-05', to: '2026-12-12' }, NOW)
		).toEqual({ came: 0, noShow: 0, cancelled: 0 });
	});

	it('keeps cancelled apart and leaves refused and redirected bookings out', () => {
		const past = ['2026-12-10', '09:00', '11:00'] as [string, string, string];
		expect(
			count(
				donation({ slot: past, status: 'cancelled' }),
				donation({ slot: past, status: 'rejected' }),
				donation({ slot: past, status: 'redirected' })
			)
		).toEqual({ came: 0, noShow: 0, cancelled: 1 });
	});

	it('leaves out bookings without a window, central-warehouse deliveries and walk-ins', () => {
		const past = ['2026-12-10', '09:00', '11:00'] as [string, string, string];
		expect(
			count(
				donation({ logistics: { delivery_method: 'parcel', eta: '2026-12-09T00:00:00.000Z' } }),
				donation({ slot: past, channel: 'm6' }),
				donation({ slot: past, channel: 'walk_in', status: 'received' })
			)
		).toEqual({ came: 0, noShow: 0, cancelled: 0 });
	});

	it('leaves out a booking the shelter has not answered yet, even past its window', () => {
		expect(
			count(donation({ status: 'pending_review', slot: ['2026-12-10', '09:00', '11:00'] }))
		).toEqual({ came: 0, noShow: 0, cancelled: 0 });
	});

	it('picks bookings by the day of the window, both ends included', () => {
		const on = (date: string) => donation({ slot: [date, '09:00', '11:00'] });
		expect(
			count(on('2026-12-04'), on('2026-12-05'), on('2026-12-11'), on('2026-12-12')).noShow
		).toBe(2);
	});
});

describe('dailyReceived', () => {
	const received = (at: string, over: Over = {}) =>
		donation({ status: 'received', received_at: at, ...over });

	it('counts slips per Bangkok day and channel, with a row for every day of the range', () => {
		const range = { from: '2026-12-09', to: '2026-12-11' };
		expect(
			dailyReceived(
				[
					// 23:59 on the 10th and 00:00 on the 11th in Bangkok: the same UTC day.
					received('2026-12-10T16:59:00.000Z'),
					received('2026-12-10T17:00:00.000Z', { channel: 'walk_in' }),
					received('2026-12-11T03:00:00.000Z', { channel: 'm6' }),
					received('2026-12-11T17:00:00.000Z'),
					donation({ status: 'verifying' })
				],
				range
			)
		).toEqual([
			{ day: '2026-12-09', public: 0, m6: 0, walkIn: 0 },
			{ day: '2026-12-10', public: 1, m6: 0, walkIn: 0 },
			{ day: '2026-12-11', public: 0, m6: 1, walkIn: 1 }
		]);
	});

	it('leaves out a central-warehouse delivery closed with nothing received', () => {
		const empty = received('2026-12-11T03:00:00.000Z', {
			channel: 'm6',
			received_summary: {
				total_items: 0,
				received_at: '2026-12-11T03:00:00.000Z',
				nothing_received: true
			}
		});
		expect(dailyReceived([empty], { from: '2026-12-11', to: '2026-12-11' })).toEqual([
			{ day: '2026-12-11', public: 0, m6: 0, walkIn: 0 }
		]);
	});
});

describe('statusCounts', () => {
	it('puts every slip declared in the range in exactly one group', () => {
		const past = ['2026-12-10', '09:00', '11:00'] as [string, string, string];
		const ahead = ['2026-12-12', '09:00', '11:00'] as [string, string, string];
		expect(
			statusCounts(
				[
					donation({ status: 'pending_review' }),
					donation({ status: 'declared' }),
					donation({ status: 'verifying', slot: ahead }),
					donation({ status: 'verifying', slot: past }),
					donation({ status: 'received', slot: past }),
					donation({ status: 'rejected' }),
					donation({ status: 'redirected' }),
					donation({ status: 'expired' }),
					donation({ status: 'cancelled' }),
					// 4 Dec 23:59 in Bangkok: before the range.
					donation({ status: 'received', declared_at: '2026-12-04T16:59:00.000Z' })
				],
				WEEK,
				NOW
			)
		).toEqual({
			pendingReview: 1,
			awaiting: 2,
			received: 1,
			rejected: 1,
			redirected: 1,
			missedOrCancelled: 3
		});
	});
});

describe('statusCounts past the appointment', () => {
	const only = (over: Over) => {
		const counts = statusCounts([donation(over)], WEEK, NOW);
		return Object.entries(counts).flatMap(([group, count]) => (count > 0 ? [group] : []));
	};
	const past = ['2026-12-10', '09:00', '11:00'] as [string, string, string];

	it('keeps an unanswered booking under review', () => {
		expect(only({ status: 'pending_review', slot: past })).toEqual(['pendingReview']);
	});

	it('counts a booking with only an arrival day as missed once that day is over', () => {
		const eta = (day: string) => ({
			logistics: { delivery_method: 'parcel' as const, eta: `${day}T00:00:00.000Z` }
		});
		expect(only(eta('2026-12-10'))).toEqual(['missedOrCancelled']);
		expect(only(eta('2026-12-11'))).toEqual(['awaiting']);
	});

	it('does not call a donor who brought part of the goods a no-show', () => {
		expect(
			only({ slot: past, point_receipts: [{ point_id: 'A', line_nos: [0] }] as never })
		).toEqual(['awaiting']);
	});
});

describe('buildDonationOverview', () => {
	const POINTS = [
		{ id: 'A', name: 'จุดรับ A · ประตูหน้า' },
		{ id: 'B', name: 'จุดรับ B · โกดัง' }
	];
	const build = (
		donations: PublicDonationDoc[],
		over: Partial<Parameters<typeof buildDonationOverview>[0]> = {}
	) =>
		buildDonationOverview({
			shelterCode: 'SH001',
			donations,
			campaigns: [],
			stockLedgers: [],
			points: POINTS,
			range: WEEK,
			now: NOW,
			...over
		});
	const line = (name: string, over: Record<string, unknown> = {}) => ({
		free_text: name,
		qty: '30',
		unit: 'ผืน',
		review_status: 'approved',
		...over
	});

	it('reports the slips waiting for review now, whatever the range, and the longest wait', () => {
		const overview = build([
			donation({ status: 'pending_review', declared_at: '2026-12-11T06:00:00.000Z' }),
			donation({ status: 'pending_review', declared_at: '2026-11-20T01:00:00.000Z' }),
			donation({ status: 'declared', declared_at: '2026-11-01T01:00:00.000Z' })
		]);
		expect(overview.pendingReview).toEqual({
			count: 2,
			oldestDeclaredAt: '2026-11-20T01:00:00.000Z'
		});
	});

	it('reports what came in today as slips, lines and donors, never a sum across units', () => {
		const today = { status: 'received', received_at: '2026-12-11T02:00:00.000Z' } as const;
		const donor = { name: 'ก', phone: '0811111111', phone_hash: 'same' };
		const overview = build([
			donation({
				...today,
				donor,
				received_summary: {
					total_items: 1,
					received_at: today.received_at,
					items: [
						{ free_text: 'ข้าวสาร', qty: '80', unit: 'กก.' },
						{ free_text: 'น้ำดื่ม', qty: '0', unit: 'ขวด', rejected: true }
					]
				}
			}),
			donation({ ...today, donor, items: [line('ผ้าห่ม'), line('หมอน')] as never }),
			donation({ ...today, channel: 'm6', donor: { name: 'คลัง', phone: null, phone_hash: '' } }),
			donation({ status: 'received', received_at: '2026-12-10T02:00:00.000Z' })
		]);
		expect(overview.receivedToday).toEqual({ slips: 3, lines: 4, donors: 1 });
	});

	it('counts the open needs and how many of them are urgent', () => {
		const campaign = (urgency: 'critical' | 'normal', needs: unknown[], status = 'open') =>
			({
				_id: `donation_campaign:${urgency}-${status}`,
				type: 'donation_campaign',
				title: 't',
				status,
				urgency,
				needs
			}) as unknown as DonationCampaign;
		const need = (item_id: string, over = {}) => ({
			item_id,
			qty_target: '10',
			unit: 'kg',
			...over
		});
		const overview = build([], {
			campaigns: [
				campaign('critical', [
					need('item:rice'),
					need('item:full'),
					need('item:b', { status: 'closed' })
				]),
				campaign('normal', [need('item:soap')]),
				campaign('critical', [need('item:x')], 'closed')
			],
			stockLedgers: [
				{
					_id: 'stock_ledger:1',
					type: 'stock_ledger',
					item_id: 'item:full',
					qty: '10',
					reason: 'donation'
				}
			] as unknown as StockLedger[]
		});
		expect(overview.openNeeds).toEqual({ count: 2, critical: 1 });
	});

	it('lists the deliveries still to come, soonest first, with what staff need to receive them', () => {
		const overview = build([
			donation({ slot: ['2026-12-12', '09:00', '11:00'], booking_ref: 'DN-LATER' }),
			donation({
				booking_ref: 'DN-NOW',
				donor: { name: 'สมหญิง รักดี', phone: '0823455568', phone_hash: 'secret' },
				logistics: {
					delivery_method: 'self_dropoff',
					vehicle_plate: 'บต 4021 กรุงเทพฯ',
					slot: { date: '2026-12-11', from: '13:00', to: '15:00' }
				},
				items: [
					line('ผ้าห่ม', { drop_off_point_id: 'A', note: 'ของใหม่' }),
					line('หมอน', { drop_off_point_id: 'B' }),
					line('ของที่ไม่รับ', { review_status: 'rejected' }),
					line('ที่รับไปแล้ว')
				] as never,
				point_receipts: [{ point_id: 'A', line_nos: [3] }] as never
			}),
			donation({ slot: ['2026-12-11', '09:00', '11:00'] }),
			donation({ slot: ['2026-12-12', '09:00', '11:00'], status: 'pending_review' }),
			donation({ slot: ['2026-12-12', '09:00', '11:00'], status: 'cancelled' })
		]);
		expect(overview.upcoming.map((s) => s.ref)).toEqual(['DN-NOW', 'DN-LATER']);
		expect(overview.upcoming[0]).toMatchObject({
			donorName: 'สมหญิง รักดี',
			donorPhone: '0823455568',
			vehiclePlate: 'บต 4021 กรุงเทพฯ',
			channel: 'public',
			appointment: { day: '2026-12-11', from: '13:00', to: '15:00' },
			points: ['จุดรับ A · ประตูหน้า', 'จุดรับ B · โกดัง'],
			note: 'ของใหม่',
			items: [
				{ name: 'ผ้าห่ม', qty: '30', unit: 'ผืน' },
				{ name: 'หมอน', qty: '30', unit: 'ผืน' }
			]
		});
		expect(overview.upcoming[1].points).toEqual(['ส่งได้ทุกจุดรับ']);
		expect(JSON.stringify(overview)).not.toContain('secret');
	});

	it('takes the whole arrival day when only a date was given', () => {
		const parcel = (eta: string) => donation({ logistics: { delivery_method: 'parcel', eta } });
		const { upcoming } = build([
			parcel('2026-12-11T00:00:00.000Z'),
			parcel('2026-12-10T00:00:00.000Z')
		]);
		expect(upcoming).toHaveLength(1);
		expect(upcoming[0]).toMatchObject({
			appointment: { day: '2026-12-11', from: null, to: null },
			points: ['ส่งพัสดุ']
		});
	});

	it('lists bookings past their window that may still come, latest first, whatever the range', () => {
		const at = (date: string, over: Over = {}) =>
			donation({ slot: [date, '09:00', '11:00'], ...over });
		const { overdue } = build([
			at('2026-11-01', { booking_ref: 'OLD' }),
			at('2026-12-10', { booking_ref: 'YESTERDAY' }),
			at('2026-12-10', { status: 'expired' }),
			at('2026-12-10', { status: 'received' }),
			at('2026-12-12')
		]);
		expect(overdue.map((s) => s.ref)).toEqual(['YESTERDAY', 'OLD']);
	});

	// The same rule as the "to do" part of the centre summary tab (CR-267 FR-MCR-87).
	it('counts as overdue only approved bookings, with a window or just an arrival day', () => {
		const parcel = (eta: string, booking_ref: string) =>
			donation({ booking_ref, logistics: { delivery_method: 'parcel', eta } });
		const { overdue, upcoming } = build([
			donation({ status: 'pending_review', slot: ['2026-12-10', '09:00', '11:00'] }),
			parcel('2026-12-10T00:00:00.000Z', 'PARCEL'),
			parcel('2026-12-11T00:00:00.000Z', 'TODAY')
		]);
		expect(overdue.map((s) => s.ref)).toEqual(['PARCEL']);
		expect(overdue[0].appointment).toEqual({ day: '2026-12-10', from: null, to: null });
		expect(upcoming.map((s) => s.ref)).toEqual(['TODAY']);
	});

	it('lists an overdue booking brought in part with only what is still missing', () => {
		const { overdue, attendance } = build([
			donation({
				slot: ['2026-12-10', '09:00', '11:00'],
				items: [line('ผ้าห่ม'), line('หมอน')] as never,
				point_receipts: [{ point_id: 'A', line_nos: [0] }] as never
			})
		]);
		expect(overdue.map((s) => s.items.map((item) => item.name))).toEqual([['หมอน']]);
		expect(attendance).toEqual({ came: 1, noShow: 0, cancelled: 0 });
	});

	it('exports the slips declared in the range without any donor detail', () => {
		const { exportRows } = build([
			donation({
				booking_ref: undefined,
				channel: 'walk_in',
				status: 'received',
				received_at: '2026-12-09T08:00:00.000Z',
				received_summary: {
					total_items: 1,
					received_at: '2026-12-09T08:00:00.000Z',
					items: [{ item_id: 'item:rice', qty: '75', unit: 'kg' }]
				}
			}),
			donation({ declared_at: '2026-11-01T00:00:00.000Z' })
		]);
		expect(exportRows).toEqual([
			{
				ref: 'ไม่มีรหัสจอง (คีย์หน้าเคาน์เตอร์)',
				declaredAt: '2026-12-09T07:20:00.000Z',
				channel: 'walk_in',
				status: 'received',
				appointment: null,
				points: ['ส่งได้ทุกจุดรับ'],
				receivedAt: '2026-12-09T08:00:00.000Z',
				items: [{ itemId: 'item:rice', name: undefined, qty: '75', unit: 'kg' }]
			}
		]);
	});
});

describe('nextOverviewChangeAt', () => {
	const at = (iso: string) => new Date(iso).getTime();
	const given = (generatedAt: string, ...appointments: OverviewAppointment[]) =>
		nextOverviewChangeAt({
			generatedAt,
			upcoming: appointments.map((appointment) => ({ appointment }) as OverviewSlip)
		});

	it('is the first window to end, which need not be the first to start', () => {
		expect(
			given(
				'2026-12-11T08:00:00+07:00',
				{ day: '2026-12-11', from: '09:00', to: '16:00' },
				{ day: '2026-12-11', from: '10:00', to: '11:00' }
			)
		).toBe(at('2026-12-11T11:00:00+07:00'));
	});

	it('is the next Bangkok midnight when no window ends before it', () => {
		expect(
			given('2026-12-11T18:00:00+07:00', { day: '2026-12-12', from: '09:00', to: '11:00' })
		).toBe(at('2026-12-12T00:00:00+07:00'));
		expect(given('2026-12-11T00:00:00+07:00')).toBe(at('2026-12-12T00:00:00+07:00'));
	});
});
