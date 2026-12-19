import { assignmentMatchesApplication } from './applicant-attendance';
import { sortStaffAssignments } from './attendance-order';
import type { JobApplication } from './job-application.schema';
import type { ShiftAssignment } from './shift-assignment.schema';

/**
 * The two decided lists of a job's applicants tab (#1520), on the summary's slim rows. Approved
 * applications and staff assignments are both people on a shift, so they share one list; what
 * was rejected or cancelled has its own.
 */
export type ApplicantListItem =
	| { kind: 'application'; id: string; application: JobApplication }
	| { kind: 'staff'; id: string; assignment: ShiftAssignment };

/**
 * Approved and staff-assigned, in the order staff act on them: needs check-in, needs check-out,
 * upcoming, then past (`sortStaffAssignments`). An approved application is placed by its shift
 * assignment; one without an assignment goes last.
 */
export function onShiftList(
	rows: {
		reviewed: readonly JobApplication[];
		staff: readonly ShiftAssignment[];
		assignments: readonly ShiftAssignment[];
	},
	nowMs: number
): ApplicantListItem[] {
	const byAssignment = new Map<string, ApplicantListItem>();
	const unplaced: ApplicantListItem[] = [];
	const ordered: ShiftAssignment[] = [];
	for (const application of rows.reviewed) {
		if (application.status !== 'confirmed') continue;
		const item: ApplicantListItem = { kind: 'application', id: application._id, application };
		const assignment = rows.assignments.find(
			(a) => a.status !== 'cancelled' && assignmentMatchesApplication(application, a)
		);
		// Approved but its shift was taken back (e.g. the profile was closed): it is cancelled.
		if (!assignment && shiftCancelled(application, rows.assignments)) continue;
		if (assignment && !byAssignment.has(assignment._id)) {
			byAssignment.set(assignment._id, item);
			ordered.push(assignment);
		} else {
			unplaced.push(item);
		}
	}
	for (const assignment of rows.staff) {
		if (assignment.status === 'cancelled' || byAssignment.has(assignment._id)) continue;
		byAssignment.set(assignment._id, { kind: 'staff', id: assignment._id, assignment });
		ordered.push(assignment);
	}
	return [
		...sortStaffAssignments(ordered, nowMs).map((a) => byAssignment.get(a._id)!),
		...unplaced
	];
}

/** An approved application whose only assignments were cancelled. */
function shiftCancelled(
	application: JobApplication,
	assignments: readonly ShiftAssignment[]
): boolean {
	const mine = assignments.filter((a) => assignmentMatchesApplication(application, a));
	return mine.length > 0 && mine.every((a) => a.status === 'cancelled');
}

/**
 * Rejected or cancelled applications, approved ones whose shift was taken back, and cancelled
 * staff assignments, newest first.
 */
export function cancelledList(rows: {
	reviewed: readonly JobApplication[];
	staff: readonly ShiftAssignment[];
	assignments?: readonly ShiftAssignment[];
}): ApplicantListItem[] {
	const at = (item: ApplicantListItem) =>
		item.kind === 'application'
			? (item.application.reviewed_at ?? item.application.updated_at ?? '')
			: (item.assignment.updated_at ?? item.assignment.created_at ?? '');
	return [
		...rows.reviewed
			.filter(
				(a) =>
					a.status === 'rejected' ||
					a.status === 'cancelled' ||
					(a.status === 'confirmed' && shiftCancelled(a, rows.assignments ?? []))
			)
			.map((application): ApplicantListItem => ({
				kind: 'application',
				id: application._id,
				application
			})),
		...rows.staff
			.filter((a) => a.status === 'cancelled')
			.map((assignment): ApplicantListItem => ({ kind: 'staff', id: assignment._id, assignment }))
	].sort((a, b) => at(b).localeCompare(at(a)) || a.id.localeCompare(b.id));
}
