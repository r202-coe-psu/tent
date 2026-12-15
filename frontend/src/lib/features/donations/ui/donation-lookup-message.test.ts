import { describe, expect, it } from 'vitest';
import {
	donationChannelMismatchMessage,
	donationLookupFailedMessage
} from './donation-lookup-message';

describe('donationLookupFailedMessage', () => {
	it.each([
		[404, 'ไม่พบใบจองบริจาค “DN-1” — ตรวจรหัสอีกครั้ง'],
		[403, 'ใบจอง “DN-1” รับเข้าที่นี่ไม่ได้ — เป็นของศูนย์อื่น หรือเป็นใบรับของจากคลังกลาง'],
		[500, 'ตรวจสอบใบจองไม่สำเร็จ กรุณาลองใหม่อีกครั้ง']
	])('explains a %i lookup in Thai', (status, message) => {
		expect(donationLookupFailedMessage(status, 'DN-1')).toBe(message);
	});
});

describe('donationChannelMismatchMessage (CR-274 FR-8)', () => {
	it('points a central-warehouse receipt to its page, and any other booking to the donation page', () => {
		expect(donationChannelMismatchMessage('X', true)).toContain('สิ่งของจากคลังกลาง');
		expect(donationChannelMismatchMessage('X', false)).toContain('"บริจาค"');
	});
});
