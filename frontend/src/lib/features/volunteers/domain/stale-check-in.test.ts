import { describe, expect, it } from 'vitest';
import { isStaleCheckIn } from './stale-check-in';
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
