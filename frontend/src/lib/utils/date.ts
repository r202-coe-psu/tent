/**
 * Date formatting and utility functions.
 *
 * Display datetime is always `th-TH` + `Asia/Bangkok`. Storage stays UTC ISO.
 */

/** BCP 47 tag for every human-facing date/time string. */
export const DISPLAY_LOCALE = 'th-TH';

/** IANA zone for every human-facing date/time string. */
export const DISPLAY_TIME_ZONE = 'Asia/Bangkok';

/**
 * The Asia/Bangkok calendar date (`YYYY-MM-DD`) that `now` falls on.
 *
 * Between 00:00 and 07:00 Bangkok the UTC date is still yesterday, so anything that
 * asks "is this date already past?" for a person in Thailand must not use
 * `toISOString()`. `en-CA` is used only because it formats as `YYYY-MM-DD`.
 */
export function bangkokToday(now: Date = new Date()): string {
	return new Intl.DateTimeFormat('en-CA', {
		timeZone: DISPLAY_TIME_ZONE,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).format(now);
}

/** จำนวนวันระหว่าง 2 วัน (inclusive) */
export function daysBetween(from: string, to: string): number {
	const f = new Date(from);
	const t = new Date(to);
	const diffTime = Math.abs(t.getTime() - f.getTime());
	return Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;
}

/** สร้าง array ของ YYYY-MM-DD ทุกวันระหว่าง from → to */
export function buildDateRange(from: string, to: string): string[] {
	const f = new Date(from);
	const t = new Date(to);
	const dates: string[] = [];
	for (let d = f; d <= t; d.setUTCDate(d.getUTCDate() + 1)) {
		dates.push(d.toISOString().slice(0, 10));
	}
	return dates;
}

/** แปลง YYYY-MM-DD → วันจันทร์ของสัปดาห์นั้น (ISO week) */
export function getISOWeekMonday(date: string): string {
	const d = new Date(date);
	const day = d.getUTCDay();
	const diff = d.getUTCDate() - day + (day === 0 ? -6 : 1);
	const monday = new Date(d);
	monday.setUTCDate(diff);
	return monday.toISOString().slice(0, 10);
}

const THAI_MONTHS = [
	'ม.ค.',
	'ก.พ.',
	'มี.ค.',
	'เม.ย.',
	'พ.ค.',
	'มิ.ย.',
	'ก.ค.',
	'ส.ค.',
	'ก.ย.',
	'ต.ค.',
	'พ.ย.',
	'ธ.ค.'
];

/** แปลง YYYY-MM-DD → "07 ก.ค." */
export function formatThaiDate(isoDate: string): string {
	if (!isoDate || isoDate.length !== 10) return isoDate;
	const parts = isoDate.split('-');
	const monthIndex = parseInt(parts[1], 10) - 1;
	const dayStr = parseInt(parts[2], 10).toString();
	if (monthIndex < 0 || monthIndex >= 12) return isoDate;
	return `${dayStr} ${THAI_MONTHS[monthIndex]}`;
}

/** สร้าง label สัปดาห์ "27 พ.ค.–2 มิ.ย." */
export function formatThaiWeekRange(start: string, end: string): string {
	return `${formatThaiDate(start)}–${formatThaiDate(end)}`;
}

/** แปลง ISO timestamp string → วันที่แบบสั้นปีพุทธศักราช (เช่น "30/8/2569") */
export function formatThaiShortDate(iso: string): string {
	if (!iso) return '';
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return iso;
	return date.toLocaleDateString(DISPLAY_LOCALE, {
		timeZone: DISPLAY_TIME_ZONE,
		year: 'numeric',
		month: 'numeric',
		day: 'numeric'
	});
}

/** แปลง ISO timestamp string → วันที่ภาษาไทยพร้อมปี (เช่น "4 ก.ค. 2569") */
export function formatThaiMediumDate(iso: string): string {
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return iso;
	return date.toLocaleDateString(DISPLAY_LOCALE, {
		timeZone: DISPLAY_TIME_ZONE,
		year: 'numeric',
		month: 'short',
		day: 'numeric'
	});
}

/** แปลง ISO timestamp string → ข้อความวันเวลาภาษาไทย (เช่น "4 ก.ค. 2569, 21:30") */
export function formatThaiDateTime(iso?: string | null): string {
	return formatDisplayDateTime(iso, 'th');
}

/**
 * Like `formatThaiDateTime`, in the given UI language. Both stay `th-TH` + Buddhist year
 * (CONVENTIONS §10); EN uses a numeric month so no Thai script shows ("4/7/2569 21:30").
 */
export function formatDisplayDateTime(
	iso: string | null | undefined,
	language: 'th' | 'en'
): string {
	if (!iso) return '';
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return iso;
	if (language === 'th') {
		return date.toLocaleString(DISPLAY_LOCALE, {
			timeZone: DISPLAY_TIME_ZONE,
			year: 'numeric',
			month: 'short',
			day: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		});
	}
	const parts = new Intl.DateTimeFormat(DISPLAY_LOCALE, {
		timeZone: DISPLAY_TIME_ZONE,
		numberingSystem: 'latn',
		hourCycle: 'h23',
		year: 'numeric',
		month: 'numeric',
		day: 'numeric',
		hour: '2-digit',
		minute: '2-digit'
	}).formatToParts(date);
	const part = (type: Intl.DateTimeFormatPartTypes) =>
		parts.find((p) => p.type === type)?.value ?? '';
	return `${part('day')}/${part('month')}/${part('year')} ${part('hour')}:${part('minute')}`;
}

const COMPACT_DATE_TIME = new Intl.DateTimeFormat(DISPLAY_LOCALE, {
	timeZone: DISPLAY_TIME_ZONE,
	day: 'numeric',
	month: 'short',
	year: '2-digit',
	hour: '2-digit',
	minute: '2-digit',
	hourCycle: 'h23'
});

/** Compact design format "10 ธ.ค. 69 · 16:40" (Buddhist 2-digit year, Bangkok time). */
export function formatCompactDateTime(iso: string): string {
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return iso;
	const parts = COMPACT_DATE_TIME.formatToParts(d);
	const part = (type: Intl.DateTimeFormatPartTypes) =>
		parts.find((p) => p.type === type)?.value ?? '';
	return `${part('day')} ${part('month')} ${part('year')} · ${part('hour')}:${part('minute')}`;
}

/** แปลง ISO timestamp string → ข้อความเวลาภาษาไทย (เช่น "21:30") */
export function formatThaiTime(iso?: string | null): string {
	if (!iso) return '';
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return iso;
	return date.toLocaleTimeString(DISPLAY_LOCALE, {
		timeZone: DISPLAY_TIME_ZONE,
		hour: '2-digit',
		minute: '2-digit'
	});
}

const LONG_DATE_TIME = new Intl.DateTimeFormat(DISPLAY_LOCALE, {
	timeZone: DISPLAY_TIME_ZONE,
	day: 'numeric',
	month: 'long',
	year: 'numeric',
	hour: '2-digit',
	minute: '2-digit',
	hourCycle: 'h23'
});

/** Full Thai date and time "18 ธันวาคม 2569 เวลา 20.49 น." (Buddhist year, Bangkok time). */
export function formatThaiLongDateTime(iso: string): string {
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return iso;
	const parts = LONG_DATE_TIME.formatToParts(d);
	const part = (type: Intl.DateTimeFormatPartTypes) =>
		parts.find((p) => p.type === type)?.value ?? '';
	return `${part('day')} ${part('month')} ${part('year')} เวลา ${part('hour')}.${part('minute')} น.`;
}
