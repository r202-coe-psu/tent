/**
 * shift-roster.ts — which volunteers hold a seat on ONE `job.shifts[]` row.
 *
 * Pure TypeScript — no I/O, no Svelte. New `shift_assignment` rows carry the
 * stable `shift_id`; legacy rows without it are matched by the exact
 * `duty_window` that `job-assign-page.svelte` writes for the selected row.
 */

import { sameDutyWindow, shiftDutyWindow } from './duty-window';
import type { JobShift } from './job.schema';
import type {
	DispatchStatus,
	ShiftAssignment,
	ShiftAssignmentStatus
} from './shift-assignment.schema';
import type { Volunteer } from './volunteer.schema';

export interface ShiftRosterEntry {
	assignmentId: string;
	volunteerId: string;
	volunteerName: string;
	volunteerCode: string;
	status: ShiftAssignmentStatus;
	dispatchStatus: DispatchStatus | null;
	phone: string | null;
	station: string;
	checkInAt: string | null;
	checkOutAt: string | null;
	/** The volunteer's profile is closed; the row still holds a seat until it is removed (#1520). */
	profileClosed: boolean;
}

/**
 * `cancelled`/`no_show` rows already gave their seat back (or never held
 * one) — they clutter the roster with people who are not actually on this
 * shift, so they are excluded here rather than left for the UI to filter.
 */
const ROSTER_STATUSES: ReadonlySet<ShiftAssignmentStatus> = new Set([
	'assigned',
	'standby',
	'checked_in',
	'completed'
]);

/** Statuses that still consume a current capacity seat. Completed shifts are
 * kept in the roster for history, but they must not block a later booking or
 * make the job's live quota look fuller than it is. */
const CAPACITY_STATUSES: ReadonlySet<ShiftAssignmentStatus> = new Set([
	'assigned',
	'standby',
	'checked_in'
]);

function matchesShift(
	shift: Pick<JobShift, 'id' | 'date' | 'end_date' | 'start_time' | 'end_time'> & {
		shift_id?: string;
	},
	jobId: string,
	assignment: ShiftAssignment,
	window: ReturnType<typeof shiftDutyWindow> | null
): boolean {
	return (
		assignment.job_id === jobId &&
		ROSTER_STATUSES.has(assignment.status) &&
		(assignment.shift_id
			? assignment.shift_id === (shift.shift_id ?? shift.id)
			: window
				? sameDutyWindow(assignment.duty_window, window)
				: false)
	);
}

function dutyWindowForShift(
	shift: Pick<JobShift, 'id' | 'date' | 'end_date' | 'start_time' | 'end_time'>
): ReturnType<typeof shiftDutyWindow> | null {
	try {
		return shiftDutyWindow(shift);
	} catch {
		// A stable shift_id can still match even when a legacy row has bad time data.
		return null;
	}
}

function matchesShiftWithStatuses(
	shift: Pick<JobShift, 'id' | 'date' | 'end_date' | 'start_time' | 'end_time'>,
	jobId: string,
	assignment: ShiftAssignment,
	statuses: ReadonlySet<ShiftAssignmentStatus>,
	window: ReturnType<typeof shiftDutyWindow> | null
): boolean {
	return (
		assignment.job_id === jobId &&
		statuses.has(assignment.status) &&
		(assignment.shift_id
			? assignment.shift_id === shift.id
			: window
				? sameDutyWindow(assignment.duty_window, window)
				: false)
	);
}

/** Count unique volunteers holding an active or completed assignment on a shift. */
export function assignmentCountForShift(
	shift: Pick<JobShift, 'id' | 'date' | 'end_date' | 'start_time' | 'end_time'> & {
		shift_id?: string;
	},
	jobId: string,
	assignments: readonly ShiftAssignment[]
): number {
	let window: ReturnType<typeof shiftDutyWindow> | null = null;
	try {
		window = shiftDutyWindow(shift);
	} catch {
		// A stable shift_id can still match even when a legacy row has bad time data.
	}
	return new Set(
		assignments
			.filter((assignment) => matchesShift(shift, jobId, assignment, window))
			.map((assignment) => assignment.volunteer_id)
	).size;
}

/** Count unique volunteers who currently consume a seat on one concrete shift. */
export function activeAssignmentCountForShift(
	shift: Pick<JobShift, 'id' | 'date' | 'end_date' | 'start_time' | 'end_time'>,
	jobId: string,
	assignments: readonly ShiftAssignment[]
): number {
	const window = dutyWindowForShift(shift);
	return new Set(
		assignments
			.filter((assignment) =>
				matchesShiftWithStatuses(shift, jobId, assignment, CAPACITY_STATUSES, window)
			)
			.map((assignment) => assignment.volunteer_id)
	).size;
}

/**
 * Rebuild the job-level live quota from concrete shift assignments.
 *
 * This is intentionally based on active assignment statuses only. Completed
 * rows remain visible as history, while cancelled/no-show rows have released
 * their seats. A volunteer is counted once per shift, with a confirmed row
 * taking precedence over a dispatched duplicate from legacy data.
 */
export function jobQuotaUsageFromAssignments(
	job: {
		_id: string;
		shifts: readonly Pick<JobShift, 'id' | 'date' | 'end_date' | 'start_time' | 'end_time'>[];
	},
	assignments: readonly ShiftAssignment[]
): { confirmed: number; dispatched: number } {
	let confirmed = 0;
	let dispatched = 0;

	for (const shift of job.shifts) {
		const window = dutyWindowForShift(shift);
		const byVolunteer = new Map<string, boolean>();
		for (const assignment of assignments) {
			if (!matchesShiftWithStatuses(shift, job._id, assignment, CAPACITY_STATUSES, window))
				continue;
			const isDispatched = assignment.dispatch_status === 'dispatched';
			const previous = byVolunteer.get(assignment.volunteer_id);
			// A confirmed row wins if corrupt/legacy data has both states for one seat.
			byVolunteer.set(
				assignment.volunteer_id,
				previous === undefined ? isDispatched : previous && isDispatched
			);
		}

		for (const isDispatched of byVolunteer.values()) {
			if (isDispatched) dispatched++;
			else confirmed++;
		}
	}

	return { confirmed, dispatched };
}

/** Count seats held across every concrete shift of one job. */
export function assignmentCountForJob(
	job: {
		_id: string;
		shifts: readonly (Pick<JobShift, 'id' | 'date' | 'end_date' | 'start_time' | 'end_time'> & {
			shift_id?: string;
		})[];
	},
	assignments: readonly ShiftAssignment[]
): number {
	return job.shifts.reduce(
		(total, shift) => total + assignmentCountForShift(shift, job._id, assignments),
		0
	);
}

/**
 * Volunteers assigned to `shift` (one row of `job.shifts[]`), across every
 * `assignments` doc for `jobId`. Completed rows remain visible so the detail
 * modal is also useful for shift history; cancelled/no-show rows do not.
 *
 * A shift with a malformed date/time (should not happen — `job.shifts[]` is
 * schema-validated on every write — but this is read code, not a write path)
 * falls back to `shift_id`-only matching instead of throwing: rows with a
 * `shift_id` still resolve correctly, and only the legacy duty-window
 * fallback for rows without one comes up empty.
 */
export function shiftRoster(
	shift: Pick<JobShift, 'id' | 'date' | 'end_date' | 'start_time' | 'end_time'> & {
		shift_id?: string;
	},
	jobId: string,
	assignments: readonly ShiftAssignment[],
	volunteersById: ReadonlyMap<
		string,
		Pick<Volunteer, 'first_name' | 'last_name' | 'volunteer_code' | 'phone'> &
			Partial<Pick<Volunteer, 'status'>>
	>
): ShiftRosterEntry[] {
	let window: ReturnType<typeof shiftDutyWindow> | null = null;
	try {
		window = shiftDutyWindow(shift);
	} catch {
		window = null;
	}

	const matched = assignments.filter((a) => matchesShift(shift, jobId, a, window));
	return [...new Map(matched.map((a) => [a.volunteer_id, a])).values()].map((a) => {
		const volunteer = volunteersById.get(a.volunteer_id);
		return {
			assignmentId: a._id,
			volunteerId: a.volunteer_id,
			volunteerName: volunteer
				? `${volunteer.first_name} ${volunteer.last_name}`
				: 'ไม่พบข้อมูลอาสาสมัคร',
			volunteerCode: volunteer?.volunteer_code ?? '—',
			status: a.status,
			dispatchStatus: a.dispatch_status ?? null,
			phone: volunteer?.phone ?? null,
			station: a.station,
			checkInAt: a.check_in_at ?? null,
			checkOutAt: a.check_out_at ?? null,
			profileClosed: volunteer?.status === 'inactive'
		};
	});
}

/** Thai label for a roster entry's `status` — used by the shift card's roster list. */
export const SHIFT_ASSIGNMENT_STATUS_LABEL: Record<ShiftAssignmentStatus, string> = {
	assigned: 'มอบหมายแล้ว',
	standby: 'รอเข้ากะ',
	checked_in: 'เช็คอินแล้ว',
	completed: 'ปฏิบัติงานเสร็จแล้ว',
	no_show: 'ไม่มาตามนัด',
	cancelled: 'ยกเลิกแล้ว'
};

/** Thai label for a roster entry's `dispatchStatus` — an outstanding dispatch offer's state. */
export const DISPATCH_STATUS_LABEL: Record<DispatchStatus, string> = {
	dispatched: 'เสนองานแล้ว รอตอบรับ',
	accepted: 'ตอบรับแล้ว',
	declined: 'ปฏิเสธแล้ว'
};
