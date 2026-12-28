import type { ShiftAssignmentStatus } from './shift-assignment.schema';

/**
 * Which assignments of a closed (`inactive`) volunteer profile still show on a roster (CR-272 FR-7).
 * An open profile always shows. A closed one is hidden, except where staff still have to act or
 * a counter would point at nobody: a `checked_in` row needs a check-out so the "on duty" counter
 * can find the person; a `completed` row stays on the daily roster because the "completed"
 * counter counts it, but only while the roster shows today (the counters always describe today,
 * so another day's list has no counter to match); and an `assigned` / `standby` row holds a seat
 * until it is removed (shift roster only, where the remove button lives).
 */
export function showOnDailyRoster(
	status: ShiftAssignmentStatus,
	profileClosed: boolean,
	viewingToday: boolean
): boolean {
	return !profileClosed || status === 'checked_in' || (status === 'completed' && viewingToday);
}

export function showOnShiftRoster(status: ShiftAssignmentStatus, profileClosed: boolean): boolean {
	return !profileClosed || status === 'assigned' || status === 'standby' || status === 'checked_in';
}
