import type {
	JobApplicationRepository,
	ShiftAssignmentRepository
} from '../data/volunteer.repository';

/** Reason recorded on a shift checked out because the volunteer's profile was closed (CR-272). */
export const DEACTIVATE_CHECK_OUT_REASON = 'เช็คเอาต์อัตโนมัติ: ปิดใช้งานโปรไฟล์อาสา';

/**
 * What closing a volunteer profile does to their work (CR-272): every shift of theirs that has
 * not started is taken back (seat released), a shift they are checked in to is checked out, and
 * every application still waiting for review is cancelled. A finished shift stays as the record
 * of it. Reopening the profile does not bring any of it back.
 */
export type WithdrawResult = {
	shifts: number;
	checkedOut: number;
	applications: number;
	failed: number;
};

export async function withdrawFromUpcoming(
	volunteerId: string,
	actor: string,
	nowMs: number,
	repos: {
		assignments: Pick<ShiftAssignmentRepository, 'list' | 'unassign' | 'checkOut'>;
		applications: Pick<JobApplicationRepository, 'list' | 'cancel'>;
	}
): Promise<WithdrawResult> {
	const result: WithdrawResult = { shifts: 0, checkedOut: 0, applications: 0, failed: 0 };
	const assignments = await repos.assignments.list({ volunteerId });
	for (const assignment of assignments) {
		if (assignment.status === 'checked_in') {
			// The hours stop when the profile is closed, or at the shift's end if that came first.
			const end = Date.parse(assignment.duty_window?.end_ts ?? '');
			const at = new Date(Number.isFinite(end) && end < nowMs ? end : nowMs).toISOString();
			try {
				await repos.assignments.checkOut(
					assignment._id,
					actor,
					'manual_override',
					DEACTIVATE_CHECK_OUT_REASON,
					at
				);
				result.checkedOut += 1;
			} catch {
				result.failed += 1;
			}
			continue;
		}
		const start = Date.parse(assignment.duty_window?.start_ts ?? '');
		const upcoming =
			(assignment.status === 'assigned' || assignment.status === 'standby') && !(start <= nowMs);
		if (!upcoming) continue;
		try {
			await repos.assignments.unassign(assignment._id);
			result.shifts += 1;
		} catch {
			result.failed += 1;
		}
	}
	const applications = await repos.applications.list({
		volunteerId,
		status: 'pending_review'
	});
	for (const application of applications) {
		try {
			await repos.applications.cancel(application._id, actor);
			result.applications += 1;
		} catch {
			result.failed += 1;
		}
	}
	return result;
}
