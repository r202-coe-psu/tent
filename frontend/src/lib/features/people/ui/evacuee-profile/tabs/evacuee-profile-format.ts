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
