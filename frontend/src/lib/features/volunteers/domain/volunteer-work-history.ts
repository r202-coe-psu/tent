/**
 * Filters and attendance figures of the volunteer profile's work topic (#1743). Pure: every
 * figure comes from the volunteer's own `shift_assignment` documents.
 */
import type { ShiftAssignment, ShiftAssignmentStatus, ShiftKind } from './shift-assignment.schema';
import { isUpcomingAssignment, sortAssignmentsForProfile } from './volunteer-profile-summary';

export type WorkView = 'all' | 'upcoming' | 'past';

export type WorkFilters = {
	view: WorkView;
	status: ShiftAssignmentStatus | 'all';
	jobId: string;
	kind: ShiftKind | 'all';
	/** `YYYY-MM-DD`, inclusive; empty leaves that end open. */
	from: string;
	to: string;
};

export const DEFAULT_WORK_FILTERS: WorkFilters = {
	view: 'all',
	status: 'all',
	jobId: 'all',
	kind: 'all',
	from: '',
	to: ''
};

export function filterWorkAssignments(
	assignments: readonly ShiftAssignment[],
	filters: WorkFilters,
	today: string
): ShiftAssignment[] {
	const matching = assignments.filter((a) => {
		if (filters.view !== 'all') {
			if (isUpcomingAssignment(a, today) !== (filters.view === 'upcoming')) return false;
		}
		if (filters.status !== 'all' && a.status !== filters.status) return false;
		if (filters.jobId !== 'all' && a.job_id !== filters.jobId) return false;
		if (filters.kind !== 'all' && a.shift !== filters.kind) return false;
		if (filters.from && a.date < filters.from) return false;
		if (filters.to && a.date > filters.to) return false;
		return true;
	});
	return sortAssignmentsForProfile(matching, today);
}

/** Hours between check-in and check-out; null until both are recorded and in order. */
export function workedHours(
	assignment: Pick<ShiftAssignment, 'check_in_at' | 'check_out_at'>
): number | null {
	if (!assignment.check_in_at || !assignment.check_out_at) return null;
	const ms = Date.parse(assignment.check_out_at) - Date.parse(assignment.check_in_at);
	return Number.isFinite(ms) && ms >= 0 ? ms / 3_600_000 : null;
}

export type WorkStats = {
	hours: number;
	completed: number;
	noShow: number;
	/** Percent of shifts that ended as attended; null while none has ended either way. */
	rate: number | null;
};

export function workStats(assignments: readonly ShiftAssignment[]): WorkStats {
	const completed = assignments.filter((a) => a.status === 'completed').length;
	const noShow = assignments.filter((a) => a.status === 'no_show').length;
	const ended = completed + noShow;
	return {
		hours: assignments.reduce((total, a) => total + (workedHours(a) ?? 0), 0),
		completed,
		noShow,
		rate: ended > 0 ? Math.round((completed / ended) * 100) : null
	};
}

/** `YYYY-MM-DD` `days` before `date` (calendar arithmetic, no timezone involved). */
export function daysBefore(date: string, days: number): string {
	const at = new Date(`${date}T00:00:00Z`);
	at.setUTCDate(at.getUTCDate() - days);
	return at.toISOString().slice(0, 10);
}

/**
 * Shifts of the last 30 days (today included) that ended, attended or not — the same rule as the
 * attendance rate, so a shift still being worked counts in neither.
 */
export function recentAttendance(
	assignments: readonly ShiftAssignment[],
	today: string
): { attended: number; due: number } {
	const from = daysBefore(today, 29);
	const recent = assignments.filter((a) => a.date >= from && a.date <= today);
	const { completed, noShow } = workStats(recent);
	return { attended: completed, due: completed + noShow };
}

/** The soonest shift still ahead of the volunteer that is not already being worked. */
export function nextShift(
	assignments: readonly ShiftAssignment[],
	today: string
): ShiftAssignment | null {
	const ahead = assignments.filter(
		(a) => a.status !== 'checked_in' && isUpcomingAssignment(a, today)
	);
	return sortAssignmentsForProfile(ahead, today)[0] ?? null;
}
