import type { ShiftAssignment, ShiftAssignmentStatus } from './shift-assignment.schema';

type OrderFields = Pick<ShiftAssignment, 'status' | 'duty_window' | 'check_in_at' | 'check_out_at'>;

/**
 * Attendance tab order: whoever has checked in or out sits on top, then the rest who are still
 * expected, then no-shows and cancellations. Inside each group the shift that starts closest to
 * `nowMs` (before or after) comes first; a tie goes to the most recent check-in/out.
 */
function attendanceGroup(a: OrderFields): number {
	if (a.check_in_at || a.check_out_at || a.status === 'checked_in' || a.status === 'completed')
		return 0;
	const late: ReadonlySet<ShiftAssignmentStatus> = new Set(['no_show', 'cancelled']);
	return late.has(a.status) ? 2 : 1;
}

function msOrNaN(iso: string | null | undefined): number {
	return iso ? new Date(iso).getTime() : Number.NaN;
}

function distanceFromNow(a: OrderFields, nowMs: number): number {
	const start = msOrNaN(a.duty_window?.start_ts);
	return Number.isNaN(start) ? Number.POSITIVE_INFINITY : Math.abs(start - nowMs);
}

function lastCheckEvent(a: OrderFields): number {
	const t = Math.max(msOrNaN(a.check_in_at) || 0, msOrNaN(a.check_out_at) || 0);
	return Number.isNaN(t) ? 0 : t;
}

export function compareAttendance(a: OrderFields, b: OrderFields, nowMs: number): number {
	return (
		attendanceGroup(a) - attendanceGroup(b) ||
		distanceFromNow(a, nowMs) - distanceFromNow(b, nowMs) ||
		lastCheckEvent(b) - lastCheckEvent(a)
	);
}

export function sortAttendance<T extends OrderFields>(rows: readonly T[], nowMs: number): T[] {
	return [...rows].sort((a, b) => compareAttendance(a, b, nowMs));
}

/**
 * Staff-assigned rows of a job's applicants tab (#1520), in the order staff act on them:
 * 0 needs check-in (the shift has started, nobody checked in), 1 needs check-out (checked in,
 * not out), 2 upcoming (soonest first), 3 past — checked out, missed, no-show or cancelled
 * (newest first).
 */
function staffGroup(a: OrderFields, nowMs: number): number {
	const start = msOrNaN(a.duty_window?.start_ts);
	const end = msOrNaN(a.duty_window?.end_ts);
	if (a.status === 'no_show' || a.status === 'cancelled') return 3;
	if (a.status === 'completed' || a.check_out_at) return 3;
	if (a.status === 'checked_in' || a.check_in_at) return 1;
	if (!Number.isNaN(end) && end <= nowMs) return 3;
	if (!Number.isNaN(start) && start <= nowMs) return 0;
	return 2;
}

export function sortStaffAssignments<T extends OrderFields>(
	rows: readonly T[],
	nowMs: number
): T[] {
	const start = (a: OrderFields) => {
		const ms = msOrNaN(a.duty_window?.start_ts);
		return Number.isNaN(ms) ? Number.POSITIVE_INFINITY : ms;
	};
	return [...rows].sort((a, b) => {
		const ga = staffGroup(a, nowMs);
		const gb = staffGroup(b, nowMs);
		if (ga !== gb) return ga - gb;
		return ga === 3 ? start(b) - start(a) : start(a) - start(b);
	});
}
