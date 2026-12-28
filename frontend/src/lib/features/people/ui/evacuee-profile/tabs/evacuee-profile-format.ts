const TIME_ZONE = 'Asia/Bangkok';

/**
 * Design date-time: Thai "10 ธ.ค. 69 · 09:12" (short month, two-digit Buddhist year), English
 * "10 Dec 2026 · 09:12". Always Bangkok time. Empty for a missing value, raw for an unparseable one.
 */
export function formatProfileDateTime(
	iso: string | null | undefined,
	language: 'th' | 'en'
): string {
	if (!iso) return '';
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return iso;
	const th = language === 'th';
	const parts = new Intl.DateTimeFormat(th ? 'th-TH-u-ca-buddhist' : 'en-US', {
		timeZone: TIME_ZONE,
		numberingSystem: 'latn',
		hourCycle: 'h23',
		day: 'numeric',
		month: 'short',
		year: th ? '2-digit' : 'numeric',
		hour: '2-digit',
		minute: '2-digit'
	}).formatToParts(date);
	const part = (type: Intl.DateTimeFormatPartTypes) =>
		parts.find((p) => p.type === type)?.value ?? '';
	return `${part('day')} ${part('month')} ${part('year')} · ${part('hour')}:${part('minute')}`;
}

const THAI_MONTHS_SHORT = [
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
const EN_MONTHS_SHORT = [
	'Jan',
	'Feb',
	'Mar',
	'Apr',
	'May',
	'Jun',
	'Jul',
	'Aug',
	'Sep',
	'Oct',
	'Nov',
	'Dec'
];

/**
 * Date of birth as printed on the ID card (`YYYY-MM-DD` or `YYYYMMDD`, Buddhist-Era or Gregorian
 * year) in the design form: Thai "14 มี.ค. 2535", English "14 Mar 1992". `null` when the value is
 * missing or not a real day (cards without a full date of birth).
 */
export function formatProfileBirthDate(
	raw: string | null | undefined,
	language: 'th' | 'en'
): string | null {
	const match = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(raw?.trim() ?? '');
	if (!match) return null;
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	if (month < 1 || month > 12 || day < 1) return null;
	const buddhistYear = year > 2400 ? year : year + 543;
	// Day 0 of the next month is the last day of this one (handles leap years).
	if (day > new Date(Date.UTC(buddhistYear - 543, month, 0)).getUTCDate()) return null;
	return language === 'th'
		? `${day} ${THAI_MONTHS_SHORT[month - 1]} ${buddhistYear}`
		: `${day} ${EN_MONTHS_SHORT[month - 1]} ${buddhistYear - 543}`;
}

type CardAddressParts = {
	address_no?: string;
	village_no?: string;
	lane?: string;
	road?: string;
	subdistrict?: string;
	district?: string;
	province?: string;
	postal_code?: string;
};

/** The address printed on the ID card, e.g. "45/2 ม.3 ต.คอหงส์ อ.หาดใหญ่ จ.สงขลา 90110". */
export function formatCardAddress(card: CardAddressParts | null | undefined): string | null {
	if (!card) return null;
	const prefixed = (value: string | undefined, prefixes: string[], short: string) => {
		const text = value?.trim() ?? '';
		if (!text) return '';
		return prefixes.some((p) => text.startsWith(p)) ? text : `${short}${text}`;
	};
	const parts = [
		card.address_no?.trim(),
		card.village_no?.trim(),
		card.lane?.trim(),
		card.road?.trim(),
		prefixed(card.subdistrict, ['ต.', 'ตำบล', 'แขวง'], 'ต.'),
		prefixed(card.district, ['อ.', 'อำเภอ', 'เขต'], 'อ.'),
		prefixed(card.province, ['จ.', 'จังหวัด'], 'จ.'),
		card.postal_code?.trim()
	].filter(Boolean);
	return parts.length > 0 ? parts.join(' ') : null;
}
