import type { ShiftAssignmentStatus } from './shift-assignment.schema';

/**
 * Which assignments of a closed (`inactive`) volunteer profile still show on a roster (CR-272 FR-7).
 * An open profile always shows. A closed one is hidden, except where staff still have to act:
 * a `checked_in` row needs a check-out so the "on duty" counter can find the person, and an
 * `assigned` / `standby` row holds a seat until it is removed (shift roster only, where the
 * remove button lives).
 */
export function showOnDailyRoster(status: ShiftAssignmentStatus, profileClosed: boolean): boolean {
	return !profileClosed || status === 'checked_in';
}

export function showOnShiftRoster(status: ShiftAssignmentStatus, profileClosed: boolean): boolean {
	return !profileClosed || status === 'assigned' || status === 'standby' || status === 'checked_in';
}
