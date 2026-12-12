import { describe, expect, it } from 'vitest';
import { formatProfileDateTime } from './evacuee-profile-format';

describe('formatProfileDateTime', () => {
	it('formats Thai as short day-month, two-digit Buddhist year, middle dot, Bangkok time', () => {
		expect(formatProfileDateTime('2026-12-10T02:12:00.000Z', 'th')).toBe('10 ธ.ค. 69 · 09:12');
	});

	it('formats English without Thai script', () => {
		expect(formatProfileDateTime('2026-12-10T02:12:00.000Z', 'en')).toBe('10 Dec 2026 · 09:12');
	});

	it('returns an empty string for a missing value and the raw value when unparseable', () => {
		expect(formatProfileDateTime(undefined, 'th')).toBe('');
		expect(formatProfileDateTime('not a date', 'th')).toBe('not a date');
	});
});
