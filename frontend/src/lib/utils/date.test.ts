import { describe, it, expect } from 'vitest';
import {
	formatThaiDateTime,
	formatDisplayDateTime,
	formatThaiTime,
	formatCompactDateTime,
	formatThaiLongDateTime,
	formatThaiShortDate,
	formatThaiDate,
	daysBetween,
	buildDateRange,
	bangkokToday,
	DISPLAY_LOCALE,
	DISPLAY_TIME_ZONE
} from './date';

describe('date utilities', () => {
	it('exports display locale and timezone constants', () => {
		expect(DISPLAY_LOCALE).toBe('th-TH');
		expect(DISPLAY_TIME_ZONE).toBe('Asia/Bangkok');
	});

	describe('formatThaiDateTime', () => {
		it('formats UTC ISO as Bangkok wall clock with Buddhist year', () => {
			// 14:30Z → 21:30 Asia/Bangkok
			const iso = '2026-07-04T14:30:00.000Z';
			const formatted = formatThaiDateTime(iso);
			expect(formatted).toMatch(/2569/);
			expect(formatted).toMatch(/ก\.ค\./);
			expect(formatted).toMatch(/21:30/);
		});

		it('safely handles empty string or undefined-like inputs', () => {
			expect(formatThaiDateTime('')).toBe('');
		});

		it('safely falls back to raw string on invalid date formats', () => {
			const invalid = 'not-a-valid-date';
			expect(formatThaiDateTime(invalid)).toBe(invalid);
		});
	});

	describe('formatDisplayDateTime', () => {
		const iso = '2026-07-04T14:30:00.000Z';

		it('th: same text as formatThaiDateTime', () => {
			expect(formatDisplayDateTime(iso, 'th')).toBe(formatThaiDateTime(iso));
		});

		it('en: th-TH Buddhist year as numbers (CONVENTIONS §10), no Thai script', () => {
			const formatted = formatDisplayDateTime(iso, 'en');
			expect(formatted).toBe('4/7/2569 21:30');
			expect(formatted).not.toMatch(/[฀-๿]/);
		});

		it('handles empty and invalid input like formatThaiDateTime', () => {
			expect(formatDisplayDateTime('', 'en')).toBe('');
			expect(formatDisplayDateTime('not-a-valid-date', 'en')).toBe('not-a-valid-date');
		});
	});

	describe('formatThaiTime', () => {
		it('formats UTC ISO as Bangkok wall clock', () => {
			const iso = '2026-07-04T14:30:00.000Z';
			expect(formatThaiTime(iso)).toMatch(/21:30/);
		});

		it('safely handles empty string or undefined-like inputs', () => {
			expect(formatThaiTime('')).toBe('');
		});

		it('safely falls back to raw string on invalid date formats', () => {
			const invalid = 'not-a-valid-date';
			expect(formatThaiTime(invalid)).toBe(invalid);
		});
	});

	describe('formatCompactDateTime', () => {
		it('formats as "D MMM YY · HH:mm" in Bangkok time (2-digit Buddhist year)', () => {
			// 2026-12-10T09:40Z = 16:40 Bangkok, Buddhist year 2569 -> "69".
			expect(formatCompactDateTime('2026-12-10T09:40:00.000Z')).toBe('10 ธ.ค. 69 · 16:40');
		});

		it('falls back to the raw string on an invalid date', () => {
			expect(formatCompactDateTime('not-a-valid-date')).toBe('not-a-valid-date');
		});
	});

	describe('formatThaiLongDateTime', () => {
		it('spells out the month with the Buddhist year and a Thai time', () => {
			// 2026-12-18T13:49Z = 20:49 Bangkok, Buddhist year 2569.
			expect(formatThaiLongDateTime('2026-12-18T13:49:00.000Z')).toBe(
				'18 ธันวาคม 2569 เวลา 20.49 น.'
			);
		});

		it('falls back to the raw string on an invalid date', () => {
			expect(formatThaiLongDateTime('not-a-valid-date')).toBe('not-a-valid-date');
		});
	});

	describe('formatThaiShortDate', () => {
		it('formats UTC ISO near midnight as Bangkok calendar day with Buddhist year', () => {
			// 2026-07-04T20:00Z → 2026-07-05 03:00 Bangkok → 5/7/2569
			const formatted = formatThaiShortDate('2026-07-04T20:00:00.000Z');
			expect(formatted).toMatch(/5/);
			expect(formatted).toMatch(/7/);
			expect(formatted).toMatch(/2569/);
		});
	});

	describe('formatThaiDate', () => {
		it('formats YYYY-MM-DD date strings', () => {
			expect(formatThaiDate('2026-07-07')).toBe('7 ก.ค.');
		});
	});

	describe('daysBetween', () => {
		it('calculates inclusive day difference', () => {
			expect(daysBetween('2026-07-01', '2026-07-05')).toBe(5);
		});
	});

	describe('buildDateRange', () => {
		it('builds array of date strings between range', () => {
			const range = buildDateRange('2026-07-01', '2026-07-03');
			expect(range).toEqual(['2026-07-01', '2026-07-02', '2026-07-03']);
		});
	});
});

describe('bangkokToday', () => {
	it('uses the Bangkok calendar date, not the UTC one', () => {
		// 20:00 UTC on the 1st is 03:00 on the 2nd in Bangkok (UTC+7).
		expect(bangkokToday(new Date('2026-06-01T20:00:00Z'))).toBe('2026-06-02');
	});

	it('stays on the same date until Bangkok midnight', () => {
		expect(bangkokToday(new Date('2026-06-01T16:59:59Z'))).toBe('2026-06-01');
		expect(bangkokToday(new Date('2026-06-01T17:00:00Z'))).toBe('2026-06-02');
	});

	it('defaults to now and returns YYYY-MM-DD', () => {
		expect(bangkokToday()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
	});
});
