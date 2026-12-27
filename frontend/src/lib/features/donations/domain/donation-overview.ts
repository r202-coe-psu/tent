import { z } from 'zod';
import type {
	Donation,
	DonationCampaign,
	DonationChannel,
	DonationItem,
	StockLedger
} from '$lib/features/operations';
import {
	deriveNeedAvailability,
	donationLinesToCome,
	isRealCalendarDate
} from '$lib/features/operations/server';
import { bangkokToday, buildDateRange, daysBetween } from '$lib/utils/date';
import { donationRefLabel } from './back-office';
import { isM6Donation, m6SourceLabel, toM6Summary } from './m6';
import { hasPointReceipts } from './point-receipts';
import type { PublicDonationDoc } from './public-donation';
import { deliveryMethodLabel } from './tracking';

/**
 * Counting rules of the "ของบริจาค" tab of the centre overview (`/back-office/overview/donations`).
 * Pure: documents, a range of Bangkok calendar days and the clock in, numbers out.
 */

export interface DayRange {
	/** Bangkok calendar days `YYYY-MM-DD`, both included. */
	from: string;
	to: string;
}

/** The Bangkok calendar day of a timestamp; `null` when absent or unreadable. */
function bangkokDay(iso: string | null | undefined): string | null {
	const at = iso ? new Date(iso) : null;
	return at && !Number.isNaN(at.getTime()) ? bangkokToday(at) : null;
}

const inRange = (day: string, range: DayRange) => day >= range.from && day <= range.to;

/** Longest range one request may ask for: a year, one row per day. */
export const OVERVIEW_MAX_DAYS = 366;

const calendarDay = z.string().refine(isRealCalendarDate, 'Must be a real date in YYYY-MM-DD form');

export const donationOverviewQuerySchema = z
	.object({ from: calendarDay, to: calendarDay })
	.refine(({ from, to }) => from <= to, '`from` must not be after `to`')
	.refine(
		({ from, to }) => daysBetween(from, to) <= OVERVIEW_MAX_DAYS,
		`The range must not exceed ${OVERVIEW_MAX_DAYS} days`
	);

const bangkokInstant = (day: string, time: string) => Date.parse(`${day}T${time}:00+07:00`);

/** What became of a booked window. `null` = the booking does not count toward attendance. */
type Attendance = 'came' | 'noShow' | 'cancelled';

function attendance(donation: PublicDonationDoc, now: number): Attendance | null {
	const slot = donation.logistics?.slot;
	if (!slot || donation.channel === 'm6' || donation.channel === 'walk_in') return null;
	if (donation.status === 'received' || hasPointReceipts(donation)) return 'came';
	if (donation.status === 'cancelled') return 'cancelled';
	// Refused, sent elsewhere or not answered yet: the donor was never told to come.
	if (['rejected', 'redirected', 'pending_review'].includes(donation.status)) return null;
	return bangkokInstant(slot.date, slot.to) < now ? 'noShow' : null;
}

export type AttendanceCounts = Record<Attendance, number>;

/** Bookings whose window falls in the range, by what became of them. */
export function attendanceOf(
	donations: readonly PublicDonationDoc[],
	range: DayRange,
	now: number
): AttendanceCounts {
	const counts: AttendanceCounts = { came: 0, noShow: 0, cancelled: 0 };
	for (const donation of donations) {
		const day = donation.logistics?.slot?.date;
		if (!day || !inRange(day, range)) continue;
		const outcome = attendance(donation, now);
		if (outcome) counts[outcome] += 1;
	}
	return counts;
}

/** Goods really came in: an m6 delivery may be closed as `received` with nothing in it (D20). */
const hasGoodsReceived = (donation: PublicDonationDoc) =>
	donation.status === 'received' && !donation.received_summary?.nothing_received;

export interface DailyReceived {
	day: string;
	public: number;
	m6: number;
	walkIn: number;
}

/** Slips received per day and channel, one row for every day of the range. */
export function dailyReceived(
	donations: readonly PublicDonationDoc[],
	range: DayRange
): DailyReceived[] {
	const rows = new Map<string, DailyReceived>(
		buildDateRange(range.from, range.to).map((day) => [day, { day, public: 0, m6: 0, walkIn: 0 }])
	);
	for (const donation of donations) {
		const row = hasGoodsReceived(donation) && rows.get(bangkokDay(donation.received_at) ?? '');
		if (!row) continue;
		if (donation.channel === 'm6') row.m6 += 1;
		else if (donation.channel === 'walk_in') row.walkIn += 1;
		else row.public += 1;
	}
	return [...rows.values()];
}

export type StatusGroup =
	'pendingReview' | 'awaiting' | 'received' | 'rejected' | 'redirected' | 'missedOrCancelled';

/**
 * The one group a slip is counted under. A booking still waiting for review stays there even when
 * its window has passed: what it needs is the shelter's answer.
 */
export function statusGroupOf(donation: PublicDonationDoc, now: number): StatusGroup {
	switch (donation.status) {
		case 'pending_review':
			return 'pendingReview';
		case 'received':
		case 'rejected':
		case 'redirected':
			return donation.status;
		case 'expired':
		case 'cancelled':
			return 'missedOrCancelled';
		default:
			return isOverdue(donation, now) && !hasPointReceipts(donation)
				? 'missedOrCancelled'
				: 'awaiting';
	}
}

/** Slips declared in the range, by status group. */
export function statusCounts(
	donations: readonly PublicDonationDoc[],
	range: DayRange,
	now: number
): Record<StatusGroup, number> {
	const counts: Record<StatusGroup, number> = {
		pendingReview: 0,
		awaiting: 0,
		received: 0,
		rejected: 0,
		redirected: 0,
		missedOrCancelled: 0
	};
	for (const donation of declaredIn(donations, range)) counts[statusGroupOf(donation, now)] += 1;
	return counts;
}

function declaredIn(donations: readonly PublicDonationDoc[], range: DayRange): PublicDonationDoc[] {
	return donations.filter((donation) => {
		const day = bangkokDay(donation.declared_at);
		return day !== null && inRange(day, range);
	});
}

export interface OverviewAppointment {
	/** Bangkok calendar day `YYYY-MM-DD`. */
	day: string;
	/** `null` when only an arrival day (`eta`) was given. */
	from: string | null;
	to: string | null;
}

/** The booked window, or the whole arrival day (`eta`) when no window was picked. */
function appointmentOf(donation: PublicDonationDoc): OverviewAppointment | null {
	const slot = donation.logistics?.slot;
	if (slot?.date) return { day: slot.date, from: slot.from, to: slot.to };
	const day = bangkokDay(donation.logistics?.eta);
	return day ? { day, from: null, to: null } : null;
}

const startsAt = ({ day, from }: OverviewAppointment) => bangkokInstant(day, from ?? '00:00');
const endsAt = ({ day, to }: OverviewAppointment) =>
	to ? bangkokInstant(day, to) : bangkokInstant(day, '00:00') + 24 * 60 * 60 * 1000;

const isApprovedAndOpen = ({ status }: PublicDonationDoc) =>
	status === 'declared' || status === 'verifying';

/**
 * Approved, still open and past its appointment: the rule of the "to do" part of the centre summary
 * tab (CR-267 FR-MCR-87), so both tabs count the same slips.
 */
function isOverdue(donation: PublicDonationDoc, now: number): boolean {
	const appointment = isApprovedAndOpen(donation) ? appointmentOf(donation) : null;
	return appointment !== null && endsAt(appointment) < now;
}

export interface OverviewLine {
	/** Set when the line names a catalog item: a walk-in line carries no `name` of its own. */
	itemId?: string;
	name?: string;
	qty: string;
	unit: string;
}

const toLine = (line: {
	item_id?: string;
	free_text?: string;
	qty: string;
	unit?: string;
}): OverviewLine => ({
	itemId: line.item_id,
	name: line.free_text,
	qty: line.qty,
	unit: line.unit ?? ''
});

/** Every line not refused at review. */
const acceptedLines = (donation: PublicDonationDoc): DonationItem[] =>
	(donation.items ?? []).filter((line) => line.review_status !== 'rejected');

const linesToCome = (donation: PublicDonationDoc): DonationItem[] =>
	donationLinesToCome(donation).map(({ line }) => line);

/** What was counted in, or the declared lines on a slip from before `received_summary.items`. */
function receivedLines(donation: PublicDonationDoc): OverviewLine[] {
	const counted = donation.received_summary?.items;
	if (!counted) return acceptedLines(donation).map(toLine);
	const declaredUnit = new Map(
		(donation.items ?? []).map((line) => [line.item_id ?? line.free_text, line.unit])
	);
	return counted
		.filter((line) => !line.rejected)
		.map((line) =>
			toLine({ ...line, unit: line.unit ?? declaredUnit.get(line.item_id ?? line.free_text) })
		);
}

export interface NamedDropOffPoint {
	id: string;
	name: string;
}

/** Where the lines go, each place once: one booking may be split over several points (CR-206). */
function pointNames(
	donation: PublicDonationDoc,
	lines: readonly Pick<DonationItem, 'drop_off_point_id'>[],
	points: readonly NamedDropOffPoint[]
): string[] {
	const method = donation.logistics?.delivery_method;
	const anywhere =
		method && method !== 'self_dropoff' ? deliveryMethodLabel(method) : 'ส่งได้ทุกจุดรับ';
	const names = lines.map(({ drop_off_point_id: id }) =>
		id ? (points.find((point) => point.id === id)?.name ?? 'ไม่พบชื่อจุดรับ') : anywhere
	);
	return names.length > 0 ? [...new Set(names)] : [anywhere];
}

/** One slip as the page and its popup show it. Carries the donor's contact in full. */
export interface OverviewSlip {
	id: string;
	ref: string;
	donorName: string;
	donorPhone: string | null;
	vehiclePlate: string | null;
	channel: DonationChannel;
	appointment: OverviewAppointment;
	points: string[];
	declaredAt: string;
	note: string | null;
	items: OverviewLine[];
}

function toSlip(
	donation: PublicDonationDoc,
	appointment: OverviewAppointment,
	lines: readonly DonationItem[],
	points: readonly NamedDropOffPoint[]
): OverviewSlip {
	const notes = lines.map((line) => line.note?.trim()).filter(Boolean);
	return {
		id: donation._id,
		ref: donationRefLabel(donation),
		donorName: isM6Donation(donation)
			? m6SourceLabel({ m6: toM6Summary(donation) })
			: (donation.donor?.name ?? ''),
		donorPhone: donation.donor?.phone ?? null,
		vehiclePlate: donation.logistics?.vehicle_plate ?? null,
		channel: donation.channel,
		appointment,
		points: pointNames(donation, lines, points),
		declaredAt: donation.declared_at,
		note: notes.length > 0 ? notes.join(' · ') : null,
		items: lines.map(toLine)
	};
}

/** One slip as the CSV lists it: no name, phone, plate or note of the donor. */
export interface OverviewExportRow {
	ref: string;
	declaredAt: string;
	channel: DonationChannel;
	status: StatusGroup;
	appointment: OverviewAppointment | null;
	points: string[];
	receivedAt: string | null;
	items: OverviewLine[];
}

export interface DonationOverview {
	shelterCode: string;
	range: DayRange;
	/** The clock every "now" number was counted at. */
	generatedAt: string;
	/** Always the current state, whatever the range. */
	pendingReview: { count: number; oldestDeclaredAt: string | null };
	receivedToday: { slips: number; lines: number; donors: number };
	openNeeds: { count: number; critical: number };
	upcoming: OverviewSlip[];
	overdue: OverviewSlip[];
	/** Counted over the range. */
	attendance: AttendanceCounts;
	statuses: Record<StatusGroup, number>;
	daily: DailyReceived[];
	exportRows: OverviewExportRow[];
}

export function buildDonationOverview(input: {
	shelterCode: string;
	donations: readonly PublicDonationDoc[];
	campaigns: readonly DonationCampaign[];
	stockLedgers: readonly StockLedger[];
	points: readonly NamedDropOffPoint[];
	range: DayRange;
	now: number;
}): DonationOverview {
	const { donations, points, range, now } = input;
	return {
		shelterCode: input.shelterCode,
		range,
		generatedAt: new Date(now).toISOString(),
		pendingReview: pendingReviewNow(donations),
		receivedToday: receivedOn(donations, bangkokToday(new Date(now))),
		openNeeds: openNeedsNow(input.campaigns, donations, input.stockLedgers),
		upcoming: upcomingSlips(donations, points, now),
		overdue: overdueSlips(donations, points, now),
		attendance: attendanceOf(donations, range, now),
		statuses: statusCounts(donations, range, now),
		daily: dailyReceived(donations, range),
		exportRows: declaredIn(donations, range).map((donation) => ({
			ref: donationRefLabel(donation),
			declaredAt: donation.declared_at,
			channel: donation.channel,
			status: statusGroupOf(donation, now),
			appointment: appointmentOf(donation),
			points: pointNames(donation, donation.items ?? [], points),
			receivedAt: donation.received_at,
			items:
				donation.status === 'received'
					? receivedLines(donation)
					: (donation.items ?? []).map(toLine)
		}))
	};
}

function pendingReviewNow(
	donations: readonly PublicDonationDoc[]
): DonationOverview['pendingReview'] {
	const declared = donations
		.filter((donation) => donation.status === 'pending_review')
		.map((donation) => donation.declared_at)
		.sort();
	return { count: declared.length, oldestDeclaredAt: declared[0] ?? null };
}

function receivedOn(
	donations: readonly PublicDonationDoc[],
	day: string
): DonationOverview['receivedToday'] {
	const slips = donations.filter(
		(donation) => hasGoodsReceived(donation) && bangkokDay(donation.received_at) === day
	);
	const donors = slips.filter((slip) => !isM6Donation(slip)).map((slip) => slip.donor.phone_hash);
	return {
		slips: slips.length,
		lines: slips.reduce((sum, slip) => sum + receivedLines(slip).length, 0),
		donors: new Set(donors).size
	};
}

function openNeedsNow(
	campaigns: readonly DonationCampaign[],
	donations: readonly PublicDonationDoc[],
	stockLedgers: readonly StockLedger[]
): DonationOverview['openNeeds'] {
	// Each campaign sums the whole ledger, so skip the closed ones: none of their needs is open.
	const active = campaigns.filter((campaign) => campaign.status !== 'closed');
	const open = active.map((campaign) => ({
		critical: campaign.urgency === 'critical',
		count: deriveNeedAvailability(
			campaign,
			donations as Donation[],
			stockLedgers as StockLedger[]
		).filter((need) => !need.is_cut_off).length
	}));
	const total = (rows: typeof open) => rows.reduce((sum, row) => sum + row.count, 0);
	return { count: total(open), critical: total(open.filter((row) => row.critical)) };
}

/** When the answer goes stale with no document changing: a window ends, or the day does. */
export function nextOverviewChangeAt({
	generatedAt,
	upcoming
}: Pick<DonationOverview, 'generatedAt' | 'upcoming'>): number {
	const today = bangkokToday(new Date(generatedAt));
	const midnight = endsAt({ day: today, from: null, to: null });
	return Math.min(midnight, ...upcoming.map((slip) => endsAt(slip.appointment)));
}

/** Approved deliveries whose window has not ended, soonest first. */
function upcomingSlips(
	donations: readonly PublicDonationDoc[],
	points: readonly NamedDropOffPoint[],
	now: number
): OverviewSlip[] {
	return donations
		.filter(isApprovedAndOpen)
		.flatMap((donation) => {
			const appointment = appointmentOf(donation);
			const lines = linesToCome(donation);
			if (!appointment || endsAt(appointment) < now || lines.length === 0) return [];
			return [toSlip(donation, appointment, lines, points)];
		})
		.sort((a, b) => startsAt(a.appointment) - startsAt(b.appointment));
}

/**
 * Overdue bookings, latest first, with what is still missing. An `expired` one is left out: the
 * worker has closed it, so there is nothing to follow up (it still counts in the attendance).
 */
function overdueSlips(
	donations: readonly PublicDonationDoc[],
	points: readonly NamedDropOffPoint[],
	now: number
): OverviewSlip[] {
	return donations
		.filter((donation) => isOverdue(donation, now))
		.flatMap((donation) => {
			const appointment = appointmentOf(donation);
			const missing = linesToCome(donation);
			const lines = missing.length > 0 ? missing : acceptedLines(donation);
			return appointment ? [toSlip(donation, appointment, lines, points)] : [];
		})
		.sort((a, b) => startsAt(b.appointment) - startsAt(a.appointment));
}
