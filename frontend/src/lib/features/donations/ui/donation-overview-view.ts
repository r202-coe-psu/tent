import { bangkokToday, daysBetween, formatThaiDate, formatThaiDateTime } from '$lib/utils/date';
import type {
	AttendanceCounts,
	DayRange,
	OverviewAppointment,
	OverviewExportRow,
	OverviewLine,
	OverviewSlip,
	StatusGroup
} from '../domain/donation-overview';

/** Words, ranges and scales of the "ของบริจาค" overview tab. Every day is a Bangkok `YYYY-MM-DD`. */

const DAY_MS = 24 * 60 * 60 * 1000;
const utcDay = (day: string) => new Date(`${day}T00:00:00Z`);
const shiftDay = (day: string, delta: number) =>
	new Date(utcDay(day).getTime() + delta * DAY_MS).toISOString().slice(0, 10);
const withYear = (day: string) => `${formatThaiDate(day)} ${Number(day.slice(0, 4)) + 543}`;
const WEEKDAYS = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'] as const;

// ---- Range

export const OVERVIEW_PRESETS = ['today', 'yesterday', '7d', '14d', '30d', 'custom'] as const;
export type OverviewPreset = (typeof OVERVIEW_PRESETS)[number];

export const OVERVIEW_PRESET_LABELS: Record<OverviewPreset, string> = {
	today: 'วันนี้',
	yesterday: 'เมื่อวาน',
	'7d': '7 วันล่าสุด',
	'14d': '14 วันล่าสุด',
	'30d': '30 วันล่าสุด',
	custom: 'กำหนดเอง'
};

const PRESET_DAYS = { '7d': 7, '14d': 14, '30d': 30 } as const;

/** The days of a preset, today included. `null` for a custom range not picked yet. */
export function overviewRange(
	preset: OverviewPreset,
	today: string,
	custom?: DayRange
): DayRange | null {
	if (preset === 'custom') return custom ?? null;
	if (preset === 'today') return { from: today, to: today };
	if (preset === 'yesterday') return { from: shiftDay(today, -1), to: shiftDay(today, -1) };
	return { from: shiftDay(today, 1 - PRESET_DAYS[preset]), to: today };
}

export const rangeDates = ({ from, to }: DayRange) =>
	from === to ? withYear(from) : `${withYear(from)} – ${withYear(to)}`;

/** The range inside a sentence: "7 วันที่ผ่านมา", or the dates of a custom one. */
export function rangePhrase(preset: OverviewPreset, range: DayRange): string {
	if (preset === 'custom') return rangeDates(range);
	if (preset === 'today' || preset === 'yesterday') return OVERVIEW_PRESET_LABELS[preset];
	return `${PRESET_DAYS[preset]} วันที่ผ่านมา`;
}

// ---- Labels

/** "วันนี้", "พรุ่งนี้", "เมื่อวาน", else the full date: bookings may cross into the next year. */
function dayLabel(day: string, today: string): string {
	const ahead = Math.round((utcDay(day).getTime() - utcDay(today).getTime()) / DAY_MS);
	if (ahead === 0) return 'วันนี้';
	if (ahead === 1) return 'พรุ่งนี้';
	if (ahead === -1) return 'เมื่อวาน';
	return withYear(day);
}

const windowLabel = ({ from, to }: OverviewAppointment) => (from && to ? `${from}–${to}` : '');

/** The day and the window apart, for a line that may only wrap between them. */
export const appointmentParts = (appointment: OverviewAppointment, today: string): string[] =>
	[dayLabel(appointment.day, today), windowLabel(appointment)].filter(Boolean);

export const appointmentLabel = (appointment: OverviewAppointment, today: string): string =>
	appointmentParts(appointment, today).join(' ');

/** How long a slip has waited, in its two largest units. */
export function waitLabel(since: string, now: string): string {
	const minutes = Math.max(0, Math.floor((Date.parse(now) - Date.parse(since)) / 60_000));
	const hours = Math.floor(minutes / 60);
	const days = Math.floor(hours / 24);
	if (days > 0) return `${days} วัน ${hours % 24} ชม.`;
	return hours > 0 ? `${hours} ชม. ${minutes % 60} น.` : `${minutes} น.`;
}

export const CHANNEL_LABELS: Record<string, string> = {
	public: 'ผู้บริจาคจองผ่านเว็บ',
	m6: 'ส่งมาจากคลังกลาง (M6)',
	walk_in: 'หน้างาน'
};

/** The same words as the "บริจาค" page (`DONATION_QUEUE_FILTERS`), in the order shown. */
export const STATUS_GROUP_LABELS: Record<StatusGroup, string> = {
	pendingReview: 'รอประเมิน',
	awaiting: 'รอมาส่ง',
	received: 'รับแล้ว',
	rejected: 'ปฏิเสธ',
	redirected: 'ส่งต่อ',
	missedOrCancelled: 'ไม่มาตามนัด / ยกเลิก'
};

/** "081-234-4021"; anything that is not a 10-digit number stays as stored. */
export const phoneLabel = (phone: string | null): string =>
	phone?.replace(/^(\d{3})(\d{3})(\d{4})$/, '$1-$2-$3') || '—';

export type LineName = (line: OverviewLine) => string;

export const lineLabel = (line: OverviewLine, name: LineName): string =>
	`${name(line)} ${line.qty} ${line.unit}`.trim();

// ---- Lists of slips

/** Slips booked for the same window. */
export interface SlipWindow {
	key: string;
	day: string;
	/** Empty when only an arrival day was given. */
	time: string;
	slips: OverviewSlip[];
}

export const windowKey = ({ day, from, to }: OverviewAppointment): string =>
	`${day} ${from ?? ''}-${to ?? ''}`;

/** One entry per window, in the order the windows first appear. */
export function slipsByWindow(slips: readonly OverviewSlip[], today: string): SlipWindow[] {
	const windows = new Map<string, SlipWindow>();
	for (const slip of slips) {
		const key = windowKey(slip.appointment);
		const [day, time = ''] = appointmentParts(slip.appointment, today);
		const window = windows.get(key) ?? { key, day, time, slips: [] };
		window.slips.push(slip);
		windows.set(key, window);
	}
	return [...windows.values()];
}

/** "จุด A", or "จุด A และอีก 2 จุด" when the slips go to several places. */
export function placesLabel(slips: readonly OverviewSlip[]): string {
	const [first, ...rest] = new Set(slips.flatMap((slip) => slip.points));
	return rest.length > 0 ? `${first} และอีก ${rest.length} จุด` : first;
}

export interface SlipDay {
	day: string;
	label: string;
	count: number;
}

/** Every day of `all`, with how many of the slips `found` fall on it. */
export function slipDays(
	all: readonly OverviewSlip[],
	found: readonly OverviewSlip[],
	today: string
): SlipDay[] {
	return [...new Set(all.map((slip) => slip.appointment.day))].map((day) => ({
		day,
		label: dayLabel(day, today),
		count: found.filter((slip) => slip.appointment.day === day).length
	}));
}

/** Spaces and dashes are typed differently by everyone: "081-234 4021", "70-6140". */
const searchKey = (value: string) => value.toLowerCase().replace(/[\s-]/g, '');

/** Slips whose donor, phone, plate or number contains the query. */
export function searchSlips(slips: readonly OverviewSlip[], query: string): OverviewSlip[] {
	const wanted = searchKey(query);
	return slips.filter((slip) =>
		[slip.donorName, slip.donorPhone, slip.vehiclePlate, slip.ref].some((value) =>
			searchKey(value ?? '').includes(wanted)
		)
	);
}

// ---- Numbers

/** Whole percents that add up to 100 (largest remainder); `null` when nothing came due. */
export function attendanceShares(counts: AttendanceCounts): AttendanceCounts | null {
	const keys = ['came', 'noShow', 'cancelled'] as const;
	const total = keys.reduce((sum, key) => sum + counts[key], 0);
	if (total === 0) return null;
	const exact = keys.map((key) => ({ key, value: (counts[key] / total) * 100 }));
	const shares = Object.fromEntries(
		exact.map(({ key, value }) => [key, Math.floor(value)])
	) as AttendanceCounts;
	const left = 100 - keys.reduce((sum, key) => sum + shares[key], 0);
	exact
		.sort((a, b) => (b.value % 1) - (a.value % 1))
		.slice(0, left)
		.forEach(({ key }) => (shares[key] += 1));
	return shares;
}

/** Round axis ticks from 0 that reach at least `top`, in three or four equal steps. */
export function chartTicks(top: number): number[] {
	let step = 1;
	for (let power = 1; step * 4 < top; power *= 10) {
		step = [1, 2, 5, 10].map((n) => n * power).find((n) => n * 4 >= top) ?? step;
	}
	const steps = Math.max(3, Math.ceil(top / step));
	return Array.from({ length: steps + 1 }, (_, n) => n * step);
}

/** The name of a chart day: weekdays for up to a week, dates beyond. */
export function dayAxisLabel(day: string, today: string, dayCount: number): string {
	if (day === today) return 'วันนี้';
	return dayCount <= 7 ? WEEKDAYS[utcDay(day).getUTCDay()] : formatThaiDate(day);
}

export const rangeDayCount = (range: DayRange): number => daysBetween(range.from, range.to);

// ---- CSV

const CSV_HEADER = [
	'เลขใบ',
	'แจ้งเมื่อ',
	'ช่องทาง',
	'สถานะ',
	'วันนัด',
	'เวลานัด',
	'จุดรับ',
	'รับเมื่อ',
	'รายการของ'
];

function csvCell(value: string): string {
	// A leading = + - @ (or tab/CR) would run as a formula in a spreadsheet.
	const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
	return `"${safe.replace(/"/g, '""')}"`;
}

/** RFC 4180 CSV (CRLF), one row per slip; no BOM, `downloadCsv` adds it. */
export function overviewCsv(rows: readonly OverviewExportRow[], name: LineName): string {
	const lines = rows.map((row) => [
		row.ref,
		formatThaiDateTime(row.declaredAt),
		CHANNEL_LABELS[row.channel] ?? row.channel,
		STATUS_GROUP_LABELS[row.status],
		row.appointment ? withYear(row.appointment.day) : '',
		row.appointment ? windowLabel(row.appointment) : '',
		row.points.join(' · '),
		formatThaiDateTime(row.receivedAt),
		row.items.map((line) => lineLabel(line, name)).join(' · ')
	]);
	return [CSV_HEADER, ...lines].map((cells) => cells.map(csvCell).join(',')).join('\r\n');
}

export const overviewCsvFilename = (shelterCode: string, { from, to }: DayRange): string =>
	`donations-${shelterCode}-${from === to ? from : `${from}_${to}`}.csv`;

export const dayOf = (iso: string): string => bangkokToday(new Date(iso));
