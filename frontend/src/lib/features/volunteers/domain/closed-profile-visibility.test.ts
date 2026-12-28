import { describe, expect, it } from 'vitest';
import { showOnDailyRoster, showOnShiftRoster } from './closed-profile-visibility';
import type { ShiftAssignmentStatus } from './shift-assignment.schema';

const STATUSES: ShiftAssignmentStatus[] = [
	'assigned',
	'standby',
	'checked_in',
	'completed',
	'no_show',
	'cancelled'
];

describe('closed-profile visibility (CR-272 FR-7)', () => {
	it.each(STATUSES)('shows an open profile on both rosters (%s)', (status) => {
		expect(showOnDailyRoster(status, false, false)).toBe(true);
		expect(showOnShiftRoster(status, false)).toBe(true);
	});

	it('keeps a closed profile that is still checked in on the daily roster', () => {
		expect(showOnDailyRoster('checked_in', true, false)).toBe(true);
	});

	it('keeps a closed profile that finished its shift on today\'s roster, so the "completed" counter matches the list', () => {
		expect(showOnDailyRoster('completed', true, true)).toBe(true);
	});

	it('hides a closed profile that finished its shift when the roster shows another day', () => {
		expect(showOnDailyRoster('completed', true, false)).toBe(false);
		expect(showOnDailyRoster('completed', false, false)).toBe(true);
	});

	it.each<ShiftAssignmentStatus>(['assigned', 'standby', 'no_show', 'cancelled'])(
		'hides a closed profile on the daily roster (%s)',
		(status) => {
			expect(showOnDailyRoster(status, true, true)).toBe(false);
		}
	);

	it.each<ShiftAssignmentStatus>(['assigned', 'standby', 'checked_in'])(
		'keeps a closed profile that holds a seat or is checked in on the shift roster (%s)',
		(status) => {
			expect(showOnShiftRoster(status, true)).toBe(true);
		}
	);

	it.each<ShiftAssignmentStatus>(['completed', 'no_show', 'cancelled'])(
		'hides a closed profile on the shift roster once it no longer holds a seat (%s)',
		(status) => {
			expect(showOnShiftRoster(status, true)).toBe(false);
		}
	);
});
