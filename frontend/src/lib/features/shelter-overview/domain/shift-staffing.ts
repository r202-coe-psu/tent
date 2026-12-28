import {
	CONFIRMED_ASSIGNMENT_STATUSES,
	confirmedAssignmentsForShift,
	isCapacityTrackedJobStatus,
	shiftDutyWindow,
	type Job,
	type JobShift,
	type ShiftAssignment
} from '$lib/features/volunteers';
import { bangkokDay, DAY_MS } from './thresholds';

/** How full one shift is. Staff have no shifts in the system, so this is volunteers only. */
export interface ShiftStaffing {
	/** `${job_id}#${shift_id}` */
	key: string;
	jobId: string;
	shiftId: string;
	jobTitle: string;
	/** Start day, `YYYY-MM-DD` (Asia/Bangkok). */
	date: string;
	startTime: string;
	endTime: string;
	startsAt: number;
	endsAt: number;
	quota: number;
	/** Volunteers on the shift, never more than `quota` (FR-MCR-80). */
	have: number;
	short: number;
}

/** Unlike the job board, a volunteer who already finished the shift still counts. */
const COUNTED_STATUSES = [...CONFIRMED_ASSIGNMENT_STATUSES, 'completed'] as const;

/** `null` when the times are not real clock times (the schema lets "24:00" through). */
function dutyWindowOf(shift: JobShift) {
	try {
		return shiftDutyWindow(shift);
	} catch {
		return null;
	}
}

/** Every shift of the jobs that are open or full. */
export function shiftStaffing(
	jobs: readonly Job[],
	assignments: readonly ShiftAssignment[]
): ShiftStaffing[] {
	return jobs
		.filter((job) => isCapacityTrackedJobStatus(job.status))
		.flatMap((job) =>
			job.shifts.flatMap((shift) => {
				const window = dutyWindowOf(shift);
				if (!window) return [];
				const booked = confirmedAssignmentsForShift(job._id, shift, assignments, COUNTED_STATUSES);
				const have = Math.min(booked, shift.quota);
				return [
					{
						key: `${job._id}#${shift.id}`,
						jobId: job._id,
						shiftId: shift.id,
						jobTitle: job.title,
						date: shift.date,
						startTime: shift.start_time,
						endTime: shift.end_time,
						startsAt: Date.parse(window.start_ts),
						endsAt: Date.parse(window.end_ts),
						quota: shift.quota,
						have,
						short: shift.quota - have
					}
				];
			})
		);
}

/**
 * Start days whose assignments the page needs: yesterday to tomorrow, plus the start day of any
 * longer shift still running, whose people are filed under that day.
 */
export function assignmentDays(jobs: readonly Job[], now: number): string[] {
	const running = shiftStaffing(jobs, [])
		.filter((shift) => shift.startsAt <= now && shift.endsAt > now)
		.map((shift) => shift.date);
	const near = [-1, 0, 1].map((offset) => bangkokDay(now + offset * DAY_MS));
	return [...new Set([...near, ...running])].sort();
}

export interface VolunteerCard {
	have: number;
	need: number;
	short: number;
	/** Shifts still short, by start time; ended ones last (FR-MCR-81). */
	gaps: (ShiftStaffing & { ended: boolean })[];
}

export function volunteerCard(
	staffing: readonly ShiftStaffing[],
	today: string,
	now: number
): VolunteerCard {
	const shifts = staffing.filter((shift) => shift.date === today);
	const have = shifts.reduce((sum, shift) => sum + shift.have, 0);
	const need = shifts.reduce((sum, shift) => sum + shift.quota, 0);
	return {
		have,
		need,
		short: need - have,
		gaps: shifts
			.filter((shift) => shift.short > 0)
			.map((shift) => ({ ...shift, ended: shift.endsAt <= now }))
			.sort((a, b) => Number(a.ended) - Number(b.ended) || a.startsAt - b.startsAt)
	};
}
