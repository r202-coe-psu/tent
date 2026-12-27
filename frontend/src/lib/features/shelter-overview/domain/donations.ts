import {
	deliveryMethodLabel,
	donationRefLabel,
	isM6Donation,
	m6SourceLabel,
	maskDonorName,
	maskDonorPhone,
	type PendingDonationRow
} from '$lib/features/donations';
import { donationLinesToCome } from '$lib/features/operations';
import { bangkokToday, formatThaiDate } from '$lib/utils/date';
import { bangkokDay, DAY_MS } from './thresholds';

export const INCOMING_DONATIONS_SHOWN = 3;

export interface NamedPoint {
	id: string;
	name: string;
}

interface Appointment {
	day: string;
	from: string | null;
	to: string | null;
	startsAt: number;
	endsAt: number;
}

const bangkokInstant = (day: string, time: string) => Date.parse(`${day}T${time}:00+07:00`);

/** The delivery slot, or the whole arrival day (`eta`) when no slot was picked. */
export function donationAppointment(
	row: Pick<PendingDonationRow, 'slot' | 'eta'>
): Appointment | null {
	if (row.slot?.date) {
		const { date: day, from, to } = row.slot;
		return {
			day,
			from,
			to,
			startsAt: bangkokInstant(day, from),
			endsAt: bangkokInstant(day, to)
		};
	}
	const eta = row.eta ? new Date(row.eta) : null;
	if (!eta || Number.isNaN(eta.getTime())) return null;
	const day = bangkokToday(eta);
	const startsAt = bangkokInstant(day, '00:00');
	return { day, from: null, to: null, startsAt, endsAt: startsAt + DAY_MS };
}

export function dayLabel(day: string, now: number): string {
	if (day === bangkokDay(now)) return 'วันนี้';
	if (day === bangkokDay(now + DAY_MS)) return 'พรุ่งนี้';
	return formatThaiDate(day);
}

export function appointmentLabel(appointment: Appointment | null, now: number): string {
	if (!appointment) return 'ยังไม่ระบุวันนัด';
	const day = dayLabel(appointment.day, now);
	return appointment.from ? `${day} ${appointment.from}–${appointment.to}` : day;
}

const linesToCome = (row: PendingDonationRow): PendingDonationRow['items'] =>
	donationLinesToCome(row).map(({ line }) => line);

/** What the booking still waits on: every line not refused while in review, else what is to come. */
const openLines = (row: PendingDonationRow): PendingDonationRow['items'] =>
	row.status === 'pending_review'
		? row.items.filter((line) => line.review_status !== 'rejected')
		: linesToCome(row);

type ItemName = (id: string) => string | undefined;

const lineName = (line: PendingDonationRow['items'][number], itemName?: ItemName): string =>
	line.free_text || (line.item_id && (itemName?.(line.item_id) ?? line.item_id)) || '-';

/** "ข้าวสาร 5 kg และอีก 2 รายการ"; `null` when nothing is left to name. */
export function donationItemsLabel(row: PendingDonationRow, itemName?: ItemName): string | null {
	const [first, ...rest] = openLines(row);
	if (!first) return null;
	const label = `${lineName(first, itemName)} ${first.qty} ${first.unit}`;
	return rest.length > 0 ? `${label} และอีก ${rest.length} รายการ` : label;
}

/** Donor with the last name masked, or the warehouse a central delivery comes from. */
export const donationSourceLabel = (row: PendingDonationRow): string =>
	isM6Donation(row) ? m6SourceLabel(row) : maskDonorName(row.donor_name);

function pointName(
	line: PendingDonationRow['items'][number],
	row: Pick<PendingDonationRow, 'delivery_method'>,
	points: readonly NamedPoint[]
): string {
	const name = points.find((point) => point.id === line.drop_off_point_id)?.name;
	if (name) return name;
	if (line.drop_off_point_id) return 'ไม่พบชื่อจุดรับ';
	return row.delivery_method && row.delivery_method !== 'self_dropoff'
		? deliveryMethodLabel(row.delivery_method)
		: 'ส่งได้ทุกจุดรับ';
}

export interface IncomingDonation {
	ref: string;
	when: string;
	pointLabel: string;
	itemCount: number;
	row: PendingDonationRow;
}

export interface IncomingDonations {
	nearest: IncomingDonation[];
	/** Bookings still to come beyond `nearest`. */
	moreCount: number;
}

export function incomingDonations(
	rows: readonly PendingDonationRow[],
	context: { shelterCode: string; points: readonly NamedPoint[]; now: number }
): IncomingDonations {
	const coming = rows
		.filter((row) => row.shelter_code === context.shelterCode && row.status !== 'pending_review')
		.flatMap((row) => {
			const appointment = donationAppointment(row);
			const lines = linesToCome(row);
			if (!appointment || appointment.endsAt < context.now || lines.length === 0) return [];
			return [{ row, appointment, lines }];
		})
		.sort((a, b) => a.appointment.startsAt - b.appointment.startsAt);
	return {
		moreCount: Math.max(0, coming.length - INCOMING_DONATIONS_SHOWN),
		nearest: coming.slice(0, INCOMING_DONATIONS_SHOWN).map(({ row, appointment, lines }) => {
			const names = [...new Set(lines.map((line) => pointName(line, row, context.points)))];
			return {
				ref: donationRefLabel(row),
				when: appointmentLabel(appointment, context.now),
				pointLabel: names.length > 1 ? `${names[0]} และอีก ${names.length - 1} จุด` : names[0],
				itemCount: lines.length,
				row
			};
		})
	};
}

export interface DonationSlip {
	ref: string;
	donorName: string;
	/** Masked; `null` for a central-warehouse delivery, which has no donor. */
	donorPhone: string | null;
	delivery: string;
	when: string;
	items: { name: string; qty: string; unit: string; point: string }[];
}

/** What the read-only slip may show. The full contact stays on the donation page (FR-MCR-86). */
export function donationSlip(
	row: PendingDonationRow,
	context: {
		points: readonly NamedPoint[];
		now: number;
		itemName?: ItemName;
	}
): DonationSlip {
	const fromM6 = isM6Donation(row);
	return {
		ref: donationRefLabel(row),
		donorName: donationSourceLabel(row),
		donorPhone: !fromM6 && row.donor_phone ? maskDonorPhone(row.donor_phone) : null,
		delivery: deliveryMethodLabel(row.delivery_method),
		when: appointmentLabel(donationAppointment(row), context.now),
		items: openLines(row).map((line) => ({
			name: lineName(line, context.itemName),
			qty: line.qty,
			unit: line.unit,
			point: pointName(line, row, context.points)
		}))
	};
}
