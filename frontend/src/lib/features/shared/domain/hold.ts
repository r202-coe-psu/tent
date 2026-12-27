/**
 * hold.ts — places taken at a shelter as staff see them (CR-283).
 *
 * Hold = `reserved` (partner booking, EXT-008) + everyone already at the shelter. Unlike the
 * CR-112 Forecast it leaves out `pre_registered`, which keeps no place. The Python worker and
 * backend mirror this set for EXT-002/003 `occupancy_reserved` and the EXT-008 capacity gate —
 * change them together.
 */
export const HOLD_STAY_STATUSES = [
	'reserved',
	'kiosk_registered',
	'arriving',
	'active',
	'room_confirmed',
	'temporary_leave'
] as const;

/** Hold total from per-status counts (e.g. a `status` view grouped by key). */
export function holdFromStatusCounts(counts: Readonly<Record<string, number>>): number {
	return HOLD_STAY_STATUSES.reduce((sum, status) => sum + (counts[status] ?? 0), 0);
}

/** Places staff can still give out = capacity − Hold; an over-full shelter shows 0, not a negative. */
export function staffAvailablePlaces(capacity: number, hold: number): number {
	return Math.max(0, capacity - hold);
}
