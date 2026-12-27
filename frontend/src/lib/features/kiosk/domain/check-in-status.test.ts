import { describe, expect, it } from 'vitest';
import {
	isAlreadyCheckedInStatus,
	isListedHouseholdMember,
	isReprintableStatus,
	localizeReprintReason,
	REPRINT_NOBODY_REASON,
	reprintUnavailableReason
} from './check-in-status';

describe('isReprintableStatus', () => {
	it.each(['arriving', 'active', 'room_confirmed'])('allows a QR reprint for %s', (status) => {
		expect(isReprintableStatus(status)).toBe(true);
	});

	it.each([
		'temporary_leave',
		'pre_registered',
		'reserved',
		'checked_out',
		'unknown',
		null,
		undefined
	])('does not allow a QR reprint for %s', (status) => {
		expect(isReprintableStatus(status)).toBe(false);
	});

	it('keeps temporary_leave as already checked in for card check-in', () => {
		expect(isAlreadyCheckedInStatus('temporary_leave')).toBe(true);
	});
});

describe('reprintUnavailableReason', () => {
	it.each(['pre_registered', 'reserved'])(
		'tells a %s member to use the card or ThaiD',
		(status) => {
			expect(reprintUnavailableReason(status)).toBe(
				'ยังไม่ได้ลงทะเบียน — ใช้บัตรประชาชนหรือ ThaiD'
			);
		}
	);

	it('tells a member on temporary leave a QR cannot be printed', () => {
		expect(reprintUnavailableReason('temporary_leave')).toBe(
			'ออกนอกศูนย์ชั่วคราว — พิมพ์ QR ไม่ได้'
		);
	});

	it('has no dedicated reason for printable or other statuses', () => {
		expect(reprintUnavailableReason('active')).toBeNull();
		expect(reprintUnavailableReason('checked_out')).toBeNull();
	});
});

describe('isListedHouseholdMember', () => {
	it.each([
		'pre_registered',
		'reserved',
		'arriving',
		'active',
		'room_confirmed',
		'temporary_leave'
	])('lists household members with status %s', (status) => {
		expect(
			isListedHouseholdMember({
				current_stay: { status }
			})
		).toBe(true);
	});

	it.each([
		'kiosk_registered',
		'cancelled',
		'checked_out',
		'transferred',
		'deceased',
		'unknown',
		undefined
	])('excludes household members with status %s', (status) => {
		expect(isListedHouseholdMember({ current_stay: { status } })).toBe(false);
	});

	it('excludes members who opted out of search', () => {
		expect(
			isListedHouseholdMember({
				current_stay: { status: 'arriving' },
				privacy: { search_excluded: true }
			})
		).toBe(false);
	});
});

describe('reprintUnavailableReason language', () => {
	it('explains in English when asked for English', () => {
		expect(reprintUnavailableReason('pre_registered', 'en')).toBe(
			'Not registered yet — use your ID card or ThaiD'
		);
		expect(reprintUnavailableReason('temporary_leave', 'en')).toBe(
			'Temporarily away from the shelter — cannot print QR'
		);
	});

	it('translates the shared reasons other modules hold as Thai text', () => {
		expect(localizeReprintReason(REPRINT_NOBODY_REASON, 'en')).toBe(
			'No one can print a QR. Please contact staff'
		);
		expect(localizeReprintReason(REPRINT_NOBODY_REASON, 'th')).toBe(REPRINT_NOBODY_REASON);
		expect(localizeReprintReason('something else', 'en')).toBe('something else');
	});
});
