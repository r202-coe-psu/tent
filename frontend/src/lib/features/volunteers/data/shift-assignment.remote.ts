import { createRemoteRepository, type Repository } from '$lib/db/repository';
import { getShelterDb } from '$lib/db/shelter';
import { touch, type AuthorContext } from '$lib/db/model';
import { sameDutyWindow } from '../domain/duty-window';
import {
	isShiftAssignment,
	normalizeLegacyShiftAssignment,
	shiftAssignmentSchema,
	makeShiftAssignment,
	type CheckInMethod,
	type ShiftAssignment,
	type ShiftAssignmentInput
} from '../domain/shift-assignment.schema';
import {
	AUTO_CHECK_OUT_ACTOR,
	AUTO_CHECK_OUT_REASON,
	isStaleCheckIn,
	autoCheckOutAt
} from '../domain/stale-check-in';
import {
	activeAssignmentCountForShift,
	jobQuotaUsageFromAssignments
} from '../domain/shift-roster';
import { QuotaError } from '../domain/quota';
import type { Job as VolunteerJob } from '../domain/job.schema';
import { jobRepository } from './job.remote';
import { volunteerRepository } from './volunteer.remote';
import type { ShiftAssignmentFilter, ShiftAssignmentRepository } from './volunteer.repository';

/**
 * Remote CouchDB repository for the volunteers feature (`shift_assignment` doc
 * type — the SM-initiated "dispatch an existing volunteer to a job" flow,
 * distinct from the job-board self-apply flow in `job-application.remote.ts`).
 *
 * `dispatch`/`acceptDispatch`/`declineDispatch` each write the
 * `shift_assignment` doc first (the easy side to compensate — a single `put`)
 * and only then mutate the job's quota (`jobRepository()`, retried on 409 +
 * invariant-asserted — see `job.remote.ts`); if the quota mutation fails, the
 * assignment write is reverted. See `job-application.remote.ts` for why this
 * order is deliberate (no inverse quota transition exists to "give back" a
 * consumed slot).
 */
/** One `_find` page; Mango's default of 25 would silently truncate a roster. */
const FIND_PAGE_SIZE = 200;
/** The fields `applicantSummary` reads from an assignment. */
const SUMMARY_FIELDS = [
	'_id',
	'job_id',
	'volunteer_id',
	'shift_id',
	'date',
	'status',
	'created_at',
	'updated_at',
	// For the staff-assigned list order (#1520): checked in, checked out, then upcoming.
	'duty_window',
	'check_in_at',
	'check_out_at',
	// The attendance filter over the whole job (#1520).
	'shift',
	'dispatch_status'
];

export class ShiftAssignmentRemoteRepository implements ShiftAssignmentRepository {
	private readonly repo: Repository;

	constructor(private readonly dbName: string) {
		this.repo = createRemoteRepository(dbName);
	}

	/**
	 * Validate before every write — `createRemoteRepository.put` validates
	 * nothing, so without this an invalid document shape persists and is then
	 * trusted on read by the rest of the slice.
	 */
	private save(doc: ShiftAssignment): Promise<ShiftAssignment> {
		return this.repo.put(shiftAssignmentSchema.parse(doc) as ShiftAssignment);
	}

	/** A shift assignment must point at a real child row of its parent job. */
	private async assertShiftReference(
		input: ShiftAssignmentInput
	): Promise<{ job: VolunteerJob; shift: VolunteerJob['shifts'][number] }> {
		const job = await jobRepository().get(input.job_id);
		if (!job) throw new Error(`ไม่พบงาน: ${input.job_id}`);
		const shift = job.shifts.find((candidate) => candidate.id === input.shift_id);
		if (!shift) {
			throw new Error(`ไม่พบกะ ${input.shift_id} ในงาน ${input.job_id}`);
		}
		return { job, shift };
	}

	/**
	 * Prevent the same volunteer from occupying the same concrete shift twice.
	 * Legacy rows written before `shift_id` existed on this schema carry no
	 * `shift_id` at all, so `a.shift_id === input.shift_id` never matches them —
	 * fall back to comparing `duty_window` for those rows, same as
	 * `capacity.ts`/`shift-roster.ts` do on read.
	 */
	private assertNoDuplicate(
		input: ShiftAssignmentInput,
		existing: readonly ShiftAssignment[]
	): void {
		if (
			existing.some(
				(a) =>
					a.volunteer_id === input.volunteer_id &&
					a.status !== 'cancelled' &&
					a.status !== 'no_show' &&
					(a.shift_id
						? a.shift_id === input.shift_id
						: sameDutyWindow(a.duty_window, input.duty_window))
			)
		) {
			throw new Error('อาสาสมัครคนนี้ถูกมอบหมายในกะนี้แล้ว');
		}
	}

	private assertShiftCapacity(
		job: VolunteerJob,
		shift: VolunteerJob['shifts'][number],
		existing: readonly ShiftAssignment[]
	): void {
		const used = activeAssignmentCountForShift(shift, job._id, existing);
		if (used >= shift.quota) {
			throw new QuotaError(`กะนี้เต็มแล้ว (${used}/${shift.quota} คน)`);
		}
	}

	async list(filter?: ShiftAssignmentFilter): Promise<ShiftAssignment[]> {
		if (
			filter?.jobIds?.length === 0 ||
			filter?.dates?.length === 0 ||
			filter?.volunteerIds?.length === 0
		) {
			return [];
		}
		const selector = shiftAssignmentSelector(filter);
		// No filter: the whole history is what the caller asked for (#1605 moves those callers).
		if (!selector) {
			return (await this.repo.allByType('shift_assignment', isShiftAssignment)).map(
				normalizeLegacyShiftAssignment
			);
		}
		// Filtered in CouchDB (#1605): only the matching rows leave the server.
		return this.findAll(selector);
	}

	/** Read every page of a `_find` (bookmark paging; a short page is the last one). */
	private async findAll(selector: Record<string, unknown>): Promise<ShiftAssignment[]> {
		const out: ShiftAssignment[] = [];
		let bookmark: string | undefined;
		for (;;) {
			const page = await this.repo.findPage<unknown>({
				selector,
				limit: FIND_PAGE_SIZE,
				...(bookmark ? { bookmark } : {})
			});
			for (const doc of page.docs) {
				const normalized = normalizeLegacyShiftAssignment(doc);
				if (isShiftAssignment(normalized)) out.push(normalized);
			}
			if (page.docs.length < FIND_PAGE_SIZE || !page.bookmark) return out;
			bookmark = page.bookmark;
		}
	}

	async closeStaleCheckIns(nowMs: number = Date.now()): Promise<ShiftAssignment[]> {
		const open = await this.findAll({ type: 'shift_assignment', status: 'checked_in' });
		const closed: ShiftAssignment[] = [];
		for (const assignment of open.filter((a) => isStaleCheckIn(a, nowMs))) {
			try {
				closed.push(
					await this.checkOut(
						assignment._id,
						AUTO_CHECK_OUT_ACTOR,
						'manual_override',
						AUTO_CHECK_OUT_REASON,
						// The shift's end, not now: the volunteer did not work a day past it.
						autoCheckOutAt(assignment)
					)
				);
			} catch {
				// Someone checked them out meanwhile (or a 409): the next open retries what is left.
			}
		}
		return closed;
	}

	async listForJob(jobId: string): Promise<ShiftAssignment[]> {
		return this.findAll({ type: 'shift_assignment', job_id: jobId });
	}

	async listForJobShifts(jobId: string, shiftIds: readonly string[]): Promise<ShiftAssignment[]> {
		if (shiftIds.length === 0) return [];
		const [onShifts, legacy] = await Promise.all([
			this.findAll({ type: 'shift_assignment', job_id: jobId, shift_id: { $in: [...shiftIds] } }),
			this.findAll({ type: 'shift_assignment', job_id: jobId, shift_id: { $exists: false } })
		]);
		return [...new Map([...onShifts, ...legacy].map((a) => [a._id, a])).values()];
	}

	async listForJobVolunteers(
		jobId: string,
		volunteerIds: readonly string[]
	): Promise<ShiftAssignment[]> {
		if (volunteerIds.length === 0) return [];
		return this.findAll({
			type: 'shift_assignment',
			job_id: jobId,
			volunteer_id: { $in: [...volunteerIds] }
		});
	}

	async summaryForJob(jobId: string): Promise<ShiftAssignment[]> {
		const out: ShiftAssignment[] = [];
		let bookmark: string | undefined;
		for (;;) {
			const page = await this.repo.findPage<ShiftAssignment>({
				selector: { type: 'shift_assignment', job_id: jobId },
				fields: SUMMARY_FIELDS,
				limit: FIND_PAGE_SIZE,
				...(bookmark ? { bookmark } : {})
			});
			out.push(...page.docs);
			if (page.docs.length < FIND_PAGE_SIZE || !page.bookmark) return out;
			bookmark = page.bookmark;
		}
	}

	async getMany(ids: readonly string[]): Promise<ShiftAssignment[]> {
		if (ids.length === 0) return [];
		const found = await this.repo.find<unknown>({
			selector: { _id: { $in: [...ids] } },
			limit: ids.length
		});
		return found.map(normalizeLegacyShiftAssignment).filter(isShiftAssignment);
	}

	async get(id: string): Promise<ShiftAssignment | null> {
		const doc = await this.repo.get<ShiftAssignment>(id);
		if (doc === null) return null;
		return isShiftAssignment(doc) ? normalizeLegacyShiftAssignment(doc) : null;
	}

	async dispatch(input: ShiftAssignmentInput, ctx: AuthorContext): Promise<ShiftAssignment> {
		const { job, shift } = await this.assertShiftReference(input);
		const existing = await this.list({ jobId: input.job_id });
		this.assertNoDuplicate(input, existing);
		this.assertShiftCapacity(job, shift, existing);
		const doc = makeShiftAssignment(input, ctx, {
			status: input.shift === 'flex' ? 'standby' : 'assigned',
			dispatch_status: 'dispatched'
		});
		const saved = await this.save(doc);
		try {
			await jobRepository().dispatch(input.job_id);
		} catch (err) {
			await this.repo.remove(saved).catch(() => {
				/* best-effort; original error still surfaces below */
			});
			throw err;
		}
		return saved;
	}

	/**
	 * Direct assignment — the back-office roster screen's only write path
	 * (owner decision 2026-08-29: "ไม่มีการรออนุมัติ ให้ assign ให้เลย").
	 *
	 * Same write order and compensation as {@link dispatch}: the assignment doc
	 * first, then the quota move. The difference is only which quota transition
	 * runs — the parent job is reconciled from active assignments, with this row
	 * counted as confirmed instead of dispatched — so `slots_dispatched` stays 0
	 * for work booked this way and the shift's 3-colour bar shows it as filled.
	 */
	async assign(input: ShiftAssignmentInput, ctx: AuthorContext): Promise<ShiftAssignment> {
		const { job, shift } = await this.assertShiftReference(input);
		const existing = await this.list({ jobId: input.job_id });
		this.assertNoDuplicate(input, existing);
		this.assertShiftCapacity(job, shift, existing);
		const doc = makeShiftAssignment(input, ctx, {
			status: 'standby',
			dispatch_status: 'accepted'
		});
		const saved = await this.save(doc);
		try {
			await jobRepository().reconcileQuota(input.job_id, async (latestJob) =>
				jobQuotaUsageFromAssignments(latestJob, await this.list({ jobId: latestJob._id }))
			);
		} catch (err) {
			await this.repo.remove(saved).catch(() => {
				/* best-effort; original error still surfaces below */
			});
			throw err;
		}
		return saved;
	}

	async acceptDispatch(id: string): Promise<ShiftAssignment> {
		const latest = await this.getDispatched(id);
		const saved = await this.save(touch({ ...latest, dispatch_status: 'accepted' as const }));
		try {
			await jobRepository().acceptDispatch(saved.job_id);
		} catch (err) {
			await this.save(touch({ ...saved, dispatch_status: 'dispatched' as const })).catch(() => {
				/* best-effort; original error still surfaces below */
			});
			throw err;
		}
		return saved;
	}

	async declineDispatch(id: string): Promise<ShiftAssignment> {
		const latest = await this.getDispatched(id);
		const saved = await this.save(
			touch({ ...latest, dispatch_status: 'declined' as const, status: 'cancelled' as const })
		);
		try {
			await jobRepository().declineDispatch(saved.job_id);
		} catch (err) {
			await this.save(
				touch({ ...saved, dispatch_status: 'dispatched' as const, status: latest.status })
			).catch(() => {
				/* best-effort; original error still surfaces below */
			});
			throw err;
		}
		return saved;
	}

	private async getDispatched(id: string): Promise<ShiftAssignment> {
		const latest = await this.repo.get<ShiftAssignment>(id);
		if (!latest) throw new Error(`ไม่พบตารางเข้าเวร: ${id}`);
		if (latest.dispatch_status !== 'dispatched') {
			throw new Error(
				`ตารางเข้าเวร ${id} ไม่ได้อยู่ในสถานะรอตอบรับ (dispatch_status ปัจจุบัน: ${latest.dispatch_status ?? 'null'})`
			);
		}
		return latest;
	}

	async checkIn(
		id: string,
		actor: string,
		method: CheckInMethod = 'qr',
		reason?: string | null
	): Promise<ShiftAssignment> {
		const latest = await this.repo.get<ShiftAssignment>(id);
		if (!latest) throw new Error(`ไม่พบตารางเข้าเวร: ${id}`);
		// Another staff device may have moved this assignment since the screen loaded; never
		// overwrite their check-in/out (and its actor/method audit) with a stale click.
		if (latest.status === 'checked_in') throw new Error('อาสาสมัครเช็คอินไปแล้ว');
		if (latest.status !== 'assigned' && latest.status !== 'standby') {
			throw new Error('ตารางเข้าเวรนี้ไม่อยู่ในสถานะที่เช็คอินได้');
		}
		if (method === 'manual_override' && !reason) {
			throw new Error('กรุณาระบุเหตุผลเมื่อเช็คอินแทน (Manual Override)');
		}
		const saved = await this.save(
			touch({
				...latest,
				status: 'checked_in' as const,
				check_in_at: new Date().toISOString(),
				check_in_by: actor,
				check_in_method: method,
				check_in_reason: method === 'manual_override' ? (reason ?? null) : null
			})
		);
		await volunteerRepository().setCheckedIn(saved.volunteer_id, true, saved.shelter_code);
		return saved;
	}

	async checkOut(
		id: string,
		actor: string,
		method: CheckInMethod = 'qr',
		reason?: string | null,
		at?: string
	): Promise<ShiftAssignment> {
		const latest = await this.repo.get<ShiftAssignment>(id);
		if (!latest) throw new Error(`ไม่พบตารางเข้าเวร: ${id}`);
		// Same stale-screen guard as `checkIn`: a second check-out must not replace the first
		// one's `check_out_by/at/method`.
		if (latest.status === 'completed') throw new Error('อาสาสมัครเช็คเอาต์ไปแล้ว');
		if (latest.status !== 'checked_in') throw new Error('ยังไม่ได้เช็คอิน');
		if (method === 'manual_override' && !reason) {
			throw new Error('กรุณาระบุเหตุผลเมื่อเช็คเอาต์แทน (Manual Override)');
		}
		const saved = await this.save(
			touch({
				...latest,
				status: 'completed' as const,
				check_out_at: at ?? new Date().toISOString(),
				check_out_by: actor,
				check_out_method: method,
				check_out_reason: method === 'manual_override' ? (reason ?? null) : null
			})
		);
		const otherCheckedIn = (
			await this.list({
				volunteerId: saved.volunteer_id,
				status: 'checked_in'
			})
		).find((assignment) => assignment._id !== saved._id);
		await volunteerRepository().setCheckedIn(
			saved.volunteer_id,
			Boolean(otherCheckedIn),
			otherCheckedIn?.shelter_code ?? null
		);
		return saved;
	}

	/**
	 * SM removes a volunteer from a shift — the job detail shifts tab's
	 * "ลบออกจากกะ". See the interface doc (`volunteer.repository.ts`) for why
	 * an outstanding offer and an outright assignment take different quota
	 * paths.
	 *
	 * Same write order and compensation as every other mutation here: the
	 * assignment doc is set to `cancelled` first, and only then is the job's
	 * quota given back; if that fails, the doc is reverted to its prior state.
	 */
	async unassign(id: string): Promise<ShiftAssignment> {
		const latest = await this.repo.get<ShiftAssignment>(id);
		if (!latest) throw new Error(`ไม่พบตารางเข้าเวร: ${id}`);
		if (latest.status === 'checked_in' || latest.status === 'completed') {
			throw new Error(
				`ถอดอาสาออกจากกะนี้ไม่ได้ — เช็คอินไปแล้ว (สถานะ: ${latest.status}) กรุณาเช็คเอาต์แทน`
			);
		}
		if (latest.status === 'cancelled' || latest.status === 'no_show') {
			throw new Error(`ตารางเข้าเวรนี้ถูกยกเลิกไปแล้ว (สถานะ: ${latest.status})`);
		}

		// An unanswered offer never touched `slots_confirmed` — removing it is
		// exactly what declining already does, so reuse that transition rather
		// than duplicate it.
		if (latest.dispatch_status === 'dispatched') {
			return this.declineDispatch(id);
		}

		const saved = await this.save(touch({ ...latest, status: 'cancelled' as const }));
		try {
			await jobRepository().releaseSlot(saved.job_id);
		} catch (err) {
			await this.save(touch({ ...saved, status: latest.status })).catch(() => {
				/* best-effort; original error still surfaces below */
			});
			throw err;
		}
		return saved;
	}
}

let singleton: ShiftAssignmentRepository | null = null;
let singletonDbName: string | null = null;

export function shiftAssignmentRepository(): ShiftAssignmentRepository {
	const currentDb = getShelterDb();
	if (!singleton || singletonDbName !== currentDb) {
		singleton = new ShiftAssignmentRemoteRepository(currentDb);
		singletonDbName = currentDb;
	}
	return singleton;
}

/** Test-only constructor that bypasses the `getShelterDb()` singleton. */
export function createShiftAssignmentRepositoryForTest(
	dbName: string
): ShiftAssignmentRemoteRepository {
	return new ShiftAssignmentRemoteRepository(dbName);
}

/**
 * The `_find` selector for a `list()` filter, or `null` when nothing is filtered. Every filter
 * field is stored as-is (`normalizeLegacyShiftAssignment` only fills check-out defaults), so the
 * DB match equals the in-memory match it replaces.
 */
export function shiftAssignmentSelector(
	filter?: ShiftAssignmentFilter
): Record<string, unknown> | null {
	const selector: Record<string, unknown> = {};
	if (filter?.volunteerId) selector.volunteer_id = filter.volunteerId;
	if (filter?.jobId) selector.job_id = filter.jobId;
	if (filter?.date) selector.date = filter.date;
	if (filter?.shift) selector.shift = filter.shift;
	if (filter?.status) selector.status = filter.status;
	if (filter?.dutyWindowStart) selector['duty_window.start_ts'] = { $gte: filter.dutyWindowStart };
	if (filter?.dutyWindowEnd) selector['duty_window.end_ts'] = { $lte: filter.dutyWindowEnd };
	if (filter?.jobIds) selector.job_id = { $in: [...new Set(filter.jobIds)] };
	if (filter?.dates) selector.date = { $in: [...new Set(filter.dates)] };
	if (filter?.volunteerIds) selector.volunteer_id = { $in: [...new Set(filter.volunteerIds)] };
	return Object.keys(selector).length === 0 ? null : { type: 'shift_assignment', ...selector };
}
