import { describe, expect, it } from 'vitest';
import { DELETE_REASON_MAX, deleteReasonError } from './delete-reason';

describe('deleteReasonError', () => {
	it('accepts a trimmed reason of 5 to 500 characters', () => {
		expect(deleteReasonError('  ลาออก  ')).toBe(null);
		expect(deleteReasonError('x'.repeat(DELETE_REASON_MAX))).toBe(null);
	});

	it('refuses a missing, too short or too long reason', () => {
		expect(deleteReasonError(undefined)).toMatch(/เหตุผลที่ลบ/);
		expect(deleteReasonError('    ab   ')).toMatch(/เหตุผลที่ลบ/);
		expect(deleteReasonError('x'.repeat(DELETE_REASON_MAX + 1))).toMatch(/เหตุผลที่ลบ/);
	});
});
