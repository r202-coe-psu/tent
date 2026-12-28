import type { ShiftAssignment } from './shift-assignment.schema';

/** A check-in left open this long after the shift's end is closed as completed (draft CR). */
export const STALE_CHECK_IN_AFTER_HOURS = 24;

/** `check_out_reason` written on an automatic close; `check_out_method` is `manual_override`. */
export const AUTO_CHECK_OUT_REASON = 'ปิดกะอัตโนมัติ: ไม่ได้เช็คเอาต์ภายใน 1 วันหลังจบกะ';

/** `check_out_by` written on an automatic close, so the audit trail tells it from a person. */
export const AUTO_CHECK_OUT_ACTOR = 'system:auto-close';

/**
 * True when the volunteer checked in and nobody checked them out within
 * `STALE_CHECK_IN_AFTER_HOURS` of the shift's end. `flex` has no fixed end and never goes stale.
 */
export function isStaleCheckIn(
	assignment: Pick<ShiftAssignment, 'status' | 'shift' | 'duty_window'>,
	nowMs: number
): boolean {
	if (assignment.status !== 'checked_in' || assignment.shift === 'flex') return false;
	const end = Date.parse(assignment.duty_window?.end_ts ?? '');
	return Number.isFinite(end) && nowMs >= end + STALE_CHECK_IN_AFTER_HOURS * 3_600_000;
}

/**
 * The check-out time an automatic close writes: the shift's end, or the check-in when that came
 * later (a row edited in the DB), so worked time is never negative (#1520).
 */
export function autoCheckOutAt(
	assignment: Pick<ShiftAssignment, 'duty_window' | 'check_in_at'>
): string {
	const end = assignment.duty_window.end_ts;
	const checkIn = assignment.check_in_at;
	return checkIn && Date.parse(checkIn) > Date.parse(end) ? checkIn : end;
}
