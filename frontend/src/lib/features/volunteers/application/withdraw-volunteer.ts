import type {
	JobApplicationRepository,
	ShiftAssignmentRepository
} from '../data/volunteer.repository';

/**
 * What closing a volunteer profile does to their work (#1520, draft CR "ปิดใช้งานอาสา"): every
 * shift of theirs that has not started is taken back (seat released) and every application still
 * waiting for review is cancelled. A shift already running or over stays as the record of it.
 * Reopening the profile does not bring any of it back.
 */
export type WithdrawResult = { shifts: number; applications: number; failed: number };

export async function withdrawFromUpcoming(
	volunteerId: string,
	actor: string,
	nowMs: number,
	repos: {
		assignments: Pick<ShiftAssignmentRepository, 'list' | 'unassign'>;
		applications: Pick<JobApplicationRepository, 'list' | 'cancel'>;
	}
): Promise<WithdrawResult> {
	const result: WithdrawResult = { shifts: 0, applications: 0, failed: 0 };
	const assignments = await repos.assignments.list({ volunteerId });
	for (const assignment of assignments) {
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
