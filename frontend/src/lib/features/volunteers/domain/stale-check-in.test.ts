import { describe, expect, it } from 'vitest';
import { autoCheckOutAt, isStaleCheckIn } from './stale-check-in';
import type { ShiftAssignment } from './shift-assignment.schema';

const END = '2026-11-27T09:00:00Z';
const HOUR = 3_600_000;

function row(overrides: Partial<Pick<ShiftAssignment, 'status' | 'shift'>> = {}) {
	return {
		status: 'checked_in' as ShiftAssignment['status'],
		shift: 'custom' as ShiftAssignment['shift'],
		duty_window: { start_ts: '2026-11-27T01:00:00Z', end_ts: END },
		...overrides
	};
}

describe('isStaleCheckIn', () => {
	const end = Date.parse(END);

	it('is stale once a full day has passed since the shift ended', () => {
		expect(isStaleCheckIn(row(), end + 24 * HOUR)).toBe(true);
		expect(isStaleCheckIn(row(), end + 24 * HOUR - 1)).toBe(false);
	});

	it('only applies to a check-in still open', () => {
		for (const status of ['assigned', 'standby', 'completed', 'no_show', 'cancelled'] as const) {
			expect(isStaleCheckIn(row({ status }), end + 48 * HOUR)).toBe(false);
		}
	});

	it('never closes a flex shift, which has no fixed end', () => {
		expect(isStaleCheckIn(row({ shift: 'flex' }), end + 48 * HOUR)).toBe(false);
	});

	it('leaves a row with an unreadable end alone', () => {
		const broken = { ...row(), duty_window: { start_ts: '', end_ts: 'not-a-date' } };
		expect(isStaleCheckIn(broken, end + 48 * HOUR)).toBe(false);
	});
});

describe('autoCheckOutAt (#1520)', () => {
	const window = { start_ts: '2026-11-27T01:00:00Z', end_ts: END };

	it('closes at the shift end', () => {
		expect(autoCheckOutAt({ duty_window: window, check_in_at: '2026-11-27T01:05:00Z' })).toBe(END);
		expect(autoCheckOutAt({ duty_window: window, check_in_at: null })).toBe(END);
	});

	it('never closes before the check-in', () => {
		const late = '2026-11-27T10:00:00Z';
		expect(autoCheckOutAt({ duty_window: window, check_in_at: late })).toBe(late);
	});
});
