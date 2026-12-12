import { describe, expect, it } from 'vitest';
import {
	formatCardAddress,
	formatProfileBirthDate,
	formatProfileDateTime
} from './evacuee-profile-format';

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

describe('formatProfileBirthDate', () => {
	it('formats an ISO CE date as day, short month and full Buddhist year in Thai', () => {
		expect(formatProfileBirthDate('1992-03-14', 'th')).toBe('14 มี.ค. 2535');
	});

	it('keeps a Buddhist-Era year as printed on the card', () => {
		expect(formatProfileBirthDate('2535-03-14', 'th')).toBe('14 มี.ค. 2535');
	});

	it('accepts a compact YYYYMMDD card date', () => {
		expect(formatProfileBirthDate('25350314', 'th')).toBe('14 มี.ค. 2535');
	});

	it('formats English with the Gregorian year', () => {
		expect(formatProfileBirthDate('2535-03-14', 'en')).toBe('14 Mar 1992');
	});

	it('returns null when there is no usable date', () => {
		expect(formatProfileBirthDate(undefined, 'th')).toBeNull();
		expect(formatProfileBirthDate('', 'th')).toBeNull();
		expect(formatProfileBirthDate('25350000', 'th')).toBeNull();
		expect(formatProfileBirthDate('not a date', 'th')).toBeNull();
	});
});

describe('formatCardAddress', () => {
	it('joins the printed address parts the way the family address line does', () => {
		expect(
			formatCardAddress({
				address_no: '45/2',
				village_no: 'ม.3',
				subdistrict: 'คอหงส์',
				district: 'หาดใหญ่',
				province: 'สงขลา',
				postal_code: '90110'
			})
		).toBe('45/2 ม.3 ต.คอหงส์ อ.หาดใหญ่ จ.สงขลา 90110');
	});

	it('returns null without a card snapshot or without address parts', () => {
		expect(formatCardAddress(null)).toBeNull();
		expect(formatCardAddress({})).toBeNull();
	});
});
