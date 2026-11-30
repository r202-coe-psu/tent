/**
 * Repository INTERFACES for the volunteers feature (00-foundation.md §00.3).
 *
 * Interfaces only — no implementation. Concrete adapters live in the
 * co-located `*.remote.ts` files (`createRemoteRepository(getShelterDb())`,
 * mirroring `frontend/CONTRIBUTING.md` §4.2 / `people.remote.ts` /
 * `operations.remote.ts`). The application layer (00.4, not built here)
 * depends on these interfaces, never on CouchDB directly.
 */

import type { AuthorContext } from '$lib/db/model';
import type {
	Volunteer,
	VolunteerInput,
	VolunteerStatus,
	VolunteerSource
} from '../domain/volunteer.schema';
import type { AcceptedFrom, VerificationStatus } from '../domain/verification';
import type { Job, JobInput, JobStatus, JobTier } from '../domain/job.schema';
import type {
	JobApplication,
	JobApplicationInput,
	JobApplicationStatus
} from '../domain/job-application.schema';
import type {
	ShiftAssignment,
	ShiftAssignmentInput,
	ShiftAssignmentStatus,
	ShiftKind,
	CheckInMethod
} from '../domain/shift-assignment.schema';

// ---------------------------------------------------------------------------
// Mango indexes required by schema.md §2.8 / §2.9 / §2.17 / §2.18 / §2.20 and
// 00-foundation.md §00.3.
//
// The codebase's established mechanism for declaring + provisioning shelter-DB
// Mango indexes is `REFERRAL_MANGO_INDEXES` (`$lib/server/shelter-access-design.ts`)
// deployed via `deployReferralMangoIndexes` (`$lib/server/shelters.admin.ts`,
// admin-credentialed, server-only). This data layer must not import
// `$lib/server/**` (read-only queries here must not require admin credentials),
// so the definitions below are declared in the same `{index:{fields:[...]}, name, type:'json'}`
// shape for whoever wires shelter-DB provisioning to pick up — they are pure
// data, no I/O. `type` is always the leading field (matches the `referral-*-idx`
// convention) so each index also serves plain `{selector:{type:...}}` scans.
//
// job            → (shelter_code, status)
// job_application→ (job_id, status) · (tracking_token / tracking_token_hash) · (volunteer_id, status)
// shift_assignment→ (volunteer_id, date) · (date, shift) · (job_id, status) ·
//                   (duty_window.start_ts, duty_window.end_ts)
// volunteer      → (phone_hash) · (tracking_token / tracking_token_hash) · (status)
// ---------------------------------------------------------------------------
export const VOLUNTEER_MANGO_INDEXES = [
	{
		index: { fields: ['type', 'shelter_code', 'status'] },
		name: 'job-type-shelter-status-idx',
		type: 'json' as const
	},
	{
		index: { fields: ['type', 'job_id', 'status'] },
		name: 'job-application-type-job-status-idx',
		type: 'json' as const
	},
	{
		index: { fields: ['type', 'tracking_token'] },
		name: 'job-application-type-tracking-token-idx',
		type: 'json' as const
	},
	{
		index: { fields: ['type', 'tracking_token_hash'] },
		name: 'job-application-type-tracking-token-hash-idx',
		type: 'json' as const
	},
	{
		index: { fields: ['type', 'volunteer_id', 'status'] },
		name: 'job-application-type-volunteer-status-idx',
		type: 'json' as const
	},
	{
		index: { fields: ['type', 'volunteer_id', 'date'] },
		name: 'shift-assignment-type-volunteer-date-idx',
		type: 'json' as const
	},
	{
		index: { fields: ['type', 'date', 'shift'] },
		name: 'shift-assignment-type-date-shift-idx',
		type: 'json' as const
	},
	{
		index: { fields: ['type', 'job_id', 'status'] },
		name: 'shift-assignment-type-job-status-idx',
		type: 'json' as const
	},
	{
		index: { fields: ['type', 'duty_window.start_ts', 'duty_window.end_ts'] },
		name: 'shift-assignment-type-duty-window-idx',
		type: 'json' as const
	},
	{
		index: { fields: ['type', 'phone_hash'] },
		name: 'volunteer-type-phone-hash-idx',
		type: 'json' as const
	},
	{
		index: { fields: ['type', 'tracking_token'] },
		name: 'volunteer-type-tracking-token-idx',
		type: 'json' as const
	},
	{
		index: { fields: ['type', 'tracking_token_hash'] },
		name: 'volunteer-type-tracking-token-hash-idx',
		type: 'json' as const
	},
	{
		index: { fields: ['type', 'status'] },
		name: 'volunteer-type-status-idx',
		type: 'json' as const
	}
];

// ---------------------------------------------------------------------------
// volunteer
// ---------------------------------------------------------------------------

/** The fields a name/phone/code search reads, projected in CouchDB (#1520). */
export type VolunteerSearchRecord = Pick<
	Volunteer,
	'_id' | 'first_name' | 'last_name' | 'nickname' | 'phone' | 'volunteer_code'
> & { occupation?: string | null };

export type VolunteerFilter = {
	status?: VolunteerStatus;
	source?: VolunteerSource;
	checkedIn?: boolean;
	/** Free-text match against name/nickname/phone — filtered client-side. */
	search?: string;
};

export interface VolunteerRepository {
	list(filter?: VolunteerFilter): Promise<Volunteer[]>;
	get(id: string): Promise<Volunteer | null>;
	/**
	 * `identity_verified` of every active volunteer, projected in CouchDB — all the hub counters
	 * need (#1605), instead of every full profile.
	 */
	activeIdentityFlags(): Promise<Pick<Volunteer, 'status' | 'identity_verified'>[]>;
	/** Full documents of the given ids, read by `_id` (missing ids are omitted). */
	getMany(ids: readonly string[]): Promise<Volunteer[]>;
	/** Only the fields a name/phone search reads, of the given ids (#1520). */
	searchFieldsByIds(ids: readonly string[]): Promise<VolunteerSearchRecord[]>;
	getByTrackingToken(token: string): Promise<Volunteer | null>;
	listByPhoneHash(phoneHash: string): Promise<Volunteer[]>;
	/**
	 * Mint a volunteer from form input + author context. `volunteer_code` is
	 * assigned here (`domain/volunteer-code.ts#nextVolunteerCode` over the
	 * shelter's existing codes) — callers never pass one in.
	 */
	create(
		input: VolunteerInput,
		ctx: AuthorContext,
		fields?: { status?: VolunteerStatus }
	): Promise<Volunteer>;
	/** Read-modify-write an edited volunteer (LWW: bumps `updated_at`). */
	update(volunteer: Volunteer): Promise<Volunteer>;
	/** Soft-delete a volunteer profile by marking it inactive using the latest CouchDB `_rev`. */
	deactivate(id: string): Promise<Volunteer>;
	/** Undo `deactivate` (#882): marks the profile active again using the latest `_rev`. */
	reactivate(id: string): Promise<Volunteer>;
	/**
	 * Record the reusable identity decision without changing job applications.
	 * `acceptedFrom` marks a result accepted from another shelter (CR-228 FR-8);
	 * without it the record is a check made at this shelter, replacing any mark.
	 */
	reviewIdentity(
		id: string,
		status: VerificationStatus,
		actor: string,
		notes?: string | null,
		acceptedFrom?: AcceptedFrom
	): Promise<Volunteer>;
	/** Record a controlled-skill decision without changing the volunteer's skill list. */
	reviewSkill(
		id: string,
		skillCode: string,
		status: VerificationStatus,
		actor: string,
		notes?: string | null,
		credentialReference?: string | null,
		/** Another shelter's result this one accepts (CR-228 FR-10), as for identity. */
		acceptedFrom?: AcceptedFrom
	): Promise<Volunteer>;
	/**
	 * Flip `checked_in` + `current_shelter_code` (Time-Bound Write Access gate,
	 * FR-VOL-05R). Read-modify-write against the latest `_rev`.
	 */
	setCheckedIn(id: string, checkedIn: boolean, shelterCode: string | null): Promise<Volunteer>;
}

// ---------------------------------------------------------------------------
// job
// ---------------------------------------------------------------------------

export type JobFilter = {
	status?: JobStatus;
	tier?: JobTier;
	isUrgent?: boolean;
};

/** Live seat usage rebuilt from concrete shift_assignment documents. */
export interface JobQuotaUsage {
	confirmed: number;
	dispatched: number;
}

export interface JobRepository {
	list(filter?: JobFilter): Promise<Job[]>;
	get(id: string): Promise<Job | null>;
	create(input: JobInput, ctx: AuthorContext): Promise<Job>;
	/**
	 * Read-modify-write metadata-only edits (title/description/quota template/
	 * status/etc). Callers must never hand-edit `slots_confirmed` /
	 * `slots_dispatched` / `slots_remaining` through this method — those move
	 * only through the quota-transition methods below, which retry on 409 and
	 * assert `assertQuotaInvariant` before every `put`.
	 */
	update(job: Job): Promise<Job>;
	/**
	 * SM dispatches `count` volunteer(s): `slots_remaining -1, slots_dispatched
	 * +1` (per unit) via `domain/quota.ts#applyDispatch`. Read-modify-write with
	 * retry on CouchDB 409.
	 */
	dispatch(jobId: string, count?: number): Promise<Job>;
	/** Dispatched offer accepted: `slots_dispatched -1, slots_confirmed +1` (`applyAccept`). */
	acceptDispatch(jobId: string, count?: number): Promise<Job>;
	/** Dispatched offer declined: `slots_dispatched -1, slots_remaining +1` (`applyDecline`). */
	declineDispatch(jobId: string, count?: number): Promise<Job>;
	/**
	 * Direct `slots_remaining -1, slots_confirmed +1` — the job-board
	 * self-service path (an application that resolves straight to `confirmed`,
	 * CR-094 FR-VOL-10.3, never passed through an SM dispatch offer). Composed
	 * from `applyDispatch` + `applyAccept` (both pure `domain/quota.ts`
	 * transitions) so no new domain logic is introduced here.
	 */
	confirmSlot(jobId: string, count?: number): Promise<Job>;
	/**
	 * Reconcile the job-level counters from concrete shift assignments and
	 * persist the result with the same conflict retry guarantees as quota
	 * mutations. The loader runs again after a CouchDB conflict.
	 */
	reconcileQuota(jobId: string, loadUsage: (job: Job) => Promise<JobQuotaUsage>): Promise<Job>;
	/**
	 * Direct `slots_confirmed -1, slots_remaining +1` (`applyRelease`) — the
	 * inverse of {@link confirmSlot}. Backs
	 * `ShiftAssignmentRepository#unassign`: an SM removing a volunteer who was
	 * outright-assigned (never went through an offer, so nothing sits in
	 * `slots_dispatched` for them) gives the seat straight back to `open`.
	 */
	releaseSlot(jobId: string, count?: number): Promise<Job>;
}

// ---------------------------------------------------------------------------
// job_application
// ---------------------------------------------------------------------------

export type JobApplicationFilter = {
	jobId?: string;
	/** Any of these jobs (`job_id $in`). An empty list matches nothing. */
	jobIds?: readonly string[];
	status?: JobApplicationStatus;
	volunteerId?: string;
};

/** One page of a job's applications read with `_find` (bookmark paging, never `skip`). */
export type JobApplicationPageQuery = {
	jobId: string;
	/** Omit for every status. */
	statuses?: readonly JobApplicationStatus[];
	/** The applicant board's shift/date choice; matched on the application's chosen shift. */
	shift?: { id: string | null; date: string } | null;
	bookmark?: string | null;
	limit: number;
};
export type JobApplicationPage = { items: JobApplication[]; bookmark: string | null };

export interface JobApplicationRepository {
	list(filter?: JobApplicationFilter): Promise<JobApplication[]>;
	/** A page of one job's applications, filtered by status and shift in the DB selector. */
	pageForJob(query: JobApplicationPageQuery): Promise<JobApplicationPage>;
	/**
	 * Slim projection of every application of one job (just the fields `applicantSummary` reads),
	 * for the tiles and staff rows. Not for display: the documents are partial.
	 */
	summaryForJob(jobId: string): Promise<JobApplication[]>;
	/** Full documents of the given ids, read by `_id` (missing ids are omitted). */
	getMany(ids: readonly string[]): Promise<JobApplication[]>;
	get(id: string): Promise<JobApplication | null>;
	getByTrackingToken(token: string): Promise<JobApplication | null>;
	/**
	 * Mint a `job_application`. Initial status is decided here via
	 * `domain/skills.ts#initialStatusForSkills` — controlled skills always land
	 * on `pending_review` regardless of `job.auto_accept`; otherwise
	 * `confirmed` only when the job has `auto_accept === true`, and
	 * `pending_review` otherwise (schema.md §2.18 default). A `confirmed`
	 * outcome atomically consumes one job slot (`JobRepository#confirmSlot`) in
	 * the same call, so the application doc and `job.slots_*` never disagree.
	 */
	create(
		input: JobApplicationInput,
		ctx: AuthorContext,
		options?: { controlledSkills?: readonly string[] }
	): Promise<JobApplication>;
	/**
	 * SM reviews a `pending_review` application. `confirmed` consumes one job
	 * slot (`JobRepository#confirmSlot`, retried on 409) before the application
	 * doc is saved; `rejected` only updates the application (a pending
	 * application never held a slot — schema.md §2.17 migration note).
	 */
	review(
		id: string,
		decision: Extract<JobApplicationStatus, 'confirmed' | 'rejected'>,
		actor: string,
		notes?: string | null
	): Promise<JobApplication>;
	/** Applicant/staff withdraws a still-`pending_review` application. */
	cancel(id: string, actor: string): Promise<JobApplication>;
}

// ---------------------------------------------------------------------------
// shift_assignment
// ---------------------------------------------------------------------------

export type ShiftAssignmentFilter = {
	volunteerId?: string;
	jobId?: string;
	date?: string;
	shift?: ShiftKind;
	status?: ShiftAssignmentStatus;
	/**
	 * Client-side refinement after the indexed `date`/`job_id`/`volunteer_id`
	 * fetch (the in-memory + Mango `find()` primitive only matches equality —
	 * see `$lib/db/in-memory-repository.ts`). Inclusive bounds, ISO timestamps.
	 */
	dutyWindowStart?: string;
	dutyWindowEnd?: string;
	/** Any of these jobs (`job_id $in`). An empty list matches nothing. */
	jobIds?: readonly string[];
	/** Any of these calendar dates (`date $in`). An empty list matches nothing. */
	dates?: readonly string[];
};

export interface ShiftAssignmentRepository {
	list(filter?: ShiftAssignmentFilter): Promise<ShiftAssignment[]>;
	/** Every assignment of one job, read with a Mango `_find` on `job_id` (not the whole shelter). */
	listForJob(jobId: string): Promise<ShiftAssignment[]>;
	/**
	 * The assignments of the given shifts of one job, read with `_find` (`job_id` + `shift_id $in`),
	 * plus the job's legacy rows that carry no `shift_id` (`shiftRoster` matches those by duty
	 * window). Lets the shifts tab load only the shifts on screen.
	 */
	listForJobShifts(jobId: string, shiftIds: readonly string[]): Promise<ShiftAssignment[]>;
	/** The assignments of the given volunteers within one job (the rows on screen). */
	listForJobVolunteers(jobId: string, volunteerIds: readonly string[]): Promise<ShiftAssignment[]>;
	/** Slim projection of one job's assignments for `applicantSummary`; documents are partial. */
	summaryForJob(jobId: string): Promise<ShiftAssignment[]>;
	/** Full documents for known ids (a page of the staff-assigned rows). */
	getMany(ids: readonly string[]): Promise<ShiftAssignment[]>;
	get(id: string): Promise<ShiftAssignment | null>;
	/**
	 * SM dispatches a volunteer to a job: creates the `shift_assignment`
	 * (`status: 'assigned'` or `'standby'` for `flex`, `dispatch_status:
	 * 'dispatched'`) and calls `JobRepository#dispatch` in the same call.
	 */
	dispatch(input: ShiftAssignmentInput, ctx: AuthorContext): Promise<ShiftAssignment>;
	/**
	 * SM assigns a volunteer outright — no offer, no waiting for the volunteer
	 * to accept (owner decision 2026-08-29). The `shift_assignment` is minted
	 * already `dispatch_status: 'accepted'` and the parent job counters are
	 * reconciled from the concrete shift assignments, so a stale aggregate
	 * `slots_remaining` cannot reject a shift that still has capacity.
	 *
	 * Distinct from `dispatch()`, which is kept for the offer/accept flow the
	 * volunteer-facing side still uses.
	 */
	assign(input: ShiftAssignmentInput, ctx: AuthorContext): Promise<ShiftAssignment>;
	/** Volunteer accepts the offer: `dispatch_status → accepted` + `JobRepository#acceptDispatch`. */
	acceptDispatch(id: string): Promise<ShiftAssignment>;
	/** Volunteer declines: `dispatch_status → declined`, `status → cancelled` + `JobRepository#declineDispatch`. */
	declineDispatch(id: string): Promise<ShiftAssignment>;
	/**
	 * Record check-in (`status → checked_in`). `method` defaults to `qr`;
	 * `manual_override` requires `reason` (schema.md §2.9 refine).
	 */
	checkIn(
		id: string,
		actor: string,
		method?: CheckInMethod,
		reason?: string | null
	): Promise<ShiftAssignment>;
	/**
	 * Record check-out (`status → completed`). `method` defaults to `qr`;
	 * `manual_override` requires `reason` (schema.md §2.9 refine, CR-108).
	 */
	checkOut(
		id: string,
		actor: string,
		method?: CheckInMethod,
		reason?: string | null,
		/** ISO time to record as `check_out_at`; defaults to now. */
		at?: string
	): Promise<ShiftAssignment>;
	/**
	 * Check out every row still `checked_in` a day after its shift ended (`isStaleCheckIn`),
	 * recording the shift's end as `check_out_at`, `manual_override` and `AUTO_CHECK_OUT_REASON`.
	 * Returns the rows it closed; a row someone else closed meanwhile is skipped.
	 */
	closeStaleCheckIns(nowMs?: number): Promise<ShiftAssignment[]>;
	/**
	 * SM removes a volunteer from a shift before they've worked it — the
	 * "ลบออกจากกะ" affordance on the job detail shifts tab.
	 *
	 * Refuses `checked_in`/`completed` (use check-out instead; erasing a
	 * worked shift destroys attendance history) and an already
	 * `cancelled`/`no_show` row (nothing to undo). For a `standby`/`assigned`
	 * row: an outstanding offer (`dispatch_status: 'dispatched'`) is removed
	 * via the existing {@link declineDispatch} transition (`slots_dispatched
	 * -1, slots_remaining +1`); an outright assignment (`dispatch_status:
	 * 'accepted'`, the roster page's only write path) releases a CONFIRMED
	 * slot instead (`JobRepository#releaseSlot`, `slots_confirmed -1,
	 * slots_remaining +1`) — picking the wrong one would either under- or
	 * over-credit the job's quota.
	 */
	unassign(id: string): Promise<ShiftAssignment>;
}
