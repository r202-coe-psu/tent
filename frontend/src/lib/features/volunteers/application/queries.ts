/**
 * Application layer for the volunteers feature (00-foundation.md §00.4).
 *
 * TanStack Query hooks glueing the domain (pure logic) to the data layer
 * (repository interfaces / `*.remote.ts` factories). Style mirrors
 * `referrals/application/queries.ts`: a `getShelterCode()`-scoped key
 * factory, `createQuery(() => ({...}))` / `createMutation(() => ({...}))`
 * callback form, mutations take `queryClient: QueryClient` as a parameter
 * (the caller supplies it via `useQueryClient()`), and author context is
 * built the same way (`shelterCode: getShelterCode()`, `createdBy:
 * authStore.user?.name ?? 'unknown'`).
 *
 * `useHubMetrics` is the ONLY hook allowed to produce the 5 Control Hub
 * counters — it calls `domain/hub-metrics.ts#computeHubMetrics` and nothing
 * else here recomputes them (CR-094 FR-VOL-08.2 / AC-094-09).
 */

import {
	createMutation,
	createQuery,
	keepPreviousData,
	type QueryClient
} from '@tanstack/svelte-query';
import { getShelterCode, getShelterDb } from '$lib/db/shelter';
import {
	subscribeDataChanges,
	type SubscribeDataChangesHandle
} from '$lib/db/subscribe-data-changes';
import { deleteReasonError } from '$lib/features/users';
import { authStore } from '$lib/stores/auth.svelte';
import { useMasterData } from '$lib/features/master-data';
import { applicantSummary } from '../domain/applicant-board';
import { withdrawFromUpcoming } from './withdraw-volunteer';
import { bangkokDateString } from '../domain/duty-window';
import { computeHubMetrics } from '../domain/hub-metrics';
import { parseVolunteerScanCode } from '../domain/scan-code';
import {
	controlledSkillValues,
	skillOptionsFromMaster,
	type SkillOption
} from '../domain/skill-catalog';
import type { Job, JobInput } from '../domain/job.schema';
import type { JobApplicationInput, JobApplicationStatus } from '../domain/job-application.schema';
import type {
	CheckInMethod,
	ShiftAssignment,
	ShiftAssignmentInput
} from '../domain/shift-assignment.schema';
import type { Volunteer, VolunteerInput } from '../domain/volunteer.schema';
import type { AcceptedFrom, VerificationStatus } from '../domain/verification';
import { jobRepository } from '../data/job.remote';
import { jobApplicationRepository } from '../data/job-application.remote';
import { shiftAssignmentRepository } from '../data/shift-assignment.remote';
import { volunteerRepository, volunteerRepositoryFor } from '../data/volunteer.remote';
import { getVolunteerNamesByIds, uniqueVolunteerIds } from '../data/volunteer-names.remote';
import {
	deleteVolunteerAccount,
	fetchCrossShelterVerifications,
	fetchDeletedVolunteerAccount,
	fetchShelterVolunteerAccounts,
	fetchVolunteerGrants
} from './volunteer-access';
import type {
	JobApplicationFilter,
	JobFilter,
	ShiftAssignmentFilter,
	VolunteerFilter,
	VolunteerRepository
} from '../data/volunteer.repository';

/** Calendar date "today" is evaluated against, in **Asia/Bangkok** — the same
 * wall-clock convention `domain/duty-window.ts` uses to build `duty_window`.
 * Deriving it from UTC instead would query yesterday's roster between 00:00
 * and 07:00 local, i.e. for the whole of the `night` shift. */
export function todayDateString(now: Date = new Date()): string {
	// `.getTime()` (not `new Date(now)`) so a reactive `SvelteDate` clock is tracked.
	return bangkokDateString(new Date(now.getTime()));
}

// ---------------------------------------------------------------------------
// Query-key factory — every list/detail key is scoped by `getShelterCode()`
// so switching the active shelter invalidates + refetches against the newly
// selected shelter's database (mirrors `people/application/queries.ts`).
// ---------------------------------------------------------------------------

export const volunteerKeys = {
	all: ['volunteers'] as const,

	hubMetrics: () => [...volunteerKeys.all, 'hubMetrics', getShelterCode()] as const,

	jobsAll: () => [...volunteerKeys.all, 'jobs', getShelterCode()] as const,
	jobsList: (filter?: JobFilter) => [...volunteerKeys.jobsAll(), 'list', filter] as const,
	jobsDetails: () => [...volunteerKeys.jobsAll(), 'detail'] as const,
	jobDetail: (id: string) => [...volunteerKeys.jobsDetails(), id] as const,

	jobApplicationsAll: () => [...volunteerKeys.all, 'jobApplications', getShelterCode()] as const,
	jobApplicationsList: (filter?: JobApplicationFilter) =>
		[...volunteerKeys.jobApplicationsAll(), 'list', filter] as const,
	jobApplicationByToken: (token: string) =>
		[...volunteerKeys.jobApplicationsAll(), 'token', token] as const,

	shiftAssignmentsAll: () => [...volunteerKeys.all, 'shiftAssignments', getShelterCode()] as const,
	shiftAssignmentsList: (filter?: ShiftAssignmentFilter) =>
		[...volunteerKeys.shiftAssignmentsAll(), 'list', filter] as const,
	/**
	 * Everything the job detail applicants tab reads. Invalidated by every write that touches an
	 * application or an assignment (see `invalidateApplicantBoard`).
	 */
	applicantBoardAll: () => [...volunteerKeys.all, 'applicantBoard', getShelterCode()] as const,
	applicantSummary: (jobId: string) =>
		[...volunteerKeys.applicantBoardAll(), 'summary', jobId] as const,
	staffPage: (ids: readonly string[]) =>
		[...volunteerKeys.applicantBoardAll(), 'staff', ids] as const,
	pageAssignments: (jobId: string, volunteerIds: readonly string[]) =>
		[...volunteerKeys.applicantBoardAll(), 'assignments', jobId, volunteerIds] as const,
	/** One job's assignments, read by `job_id`. Under `shiftAssignmentsAll()`, so writes bust it. */
	shiftAssignmentsForJob: (jobId: string) =>
		[...volunteerKeys.shiftAssignmentsAll(), 'job', jobId] as const,
	/** Only the given shifts of one job (the shifts tab's current page). */
	shiftAssignmentsForJobShifts: (jobId: string, shiftIds: readonly string[]) =>
		[...volunteerKeys.shiftAssignmentsAll(), 'job-shifts', jobId, shiftIds] as const,
	/** Nested under `shiftAssignmentsAll()` so invalidating that key also busts today's attendance. */
	todayAttendance: (date: string) =>
		[...volunteerKeys.shiftAssignmentsAll(), 'today', date] as const,

	/** `shelterCode` defaults to the active shelter; pass it only for a cross-shelter read. */
	volunteersAll: (shelterCode: string = getShelterCode()) =>
		[...volunteerKeys.all, 'volunteers', shelterCode] as const,
	volunteersList: (filter?: VolunteerFilter, shelterCode?: string) =>
		[...volunteerKeys.volunteersAll(shelterCode), 'list', filter] as const,
	/** Nested under `volunteersAll(shelterCode)` so volunteer mutations also refresh looked-up names. */
	volunteerNames: (ids: readonly string[], shelterCode?: string) =>
		[...volunteerKeys.volunteersAll(shelterCode), 'names', ids] as const,
	/** Nested under `volunteersAll()` so volunteer mutations refetch the rows on screen. */
	volunteersByIds: (ids: readonly string[]) =>
		[...volunteerKeys.volunteersAll(), 'by-ids', ids] as const,
	volunteersDetails: () => [...volunteerKeys.volunteersAll(), 'detail'] as const,
	volunteerDetail: (id: string) => [...volunteerKeys.volunteersDetails(), id] as const,

	/** Coordinator grants on the volunteer's account (#955); under `all` so a grant refetches it. */
	grants: (shelterCode: string, volunteerId: string) =>
		[...volunteerKeys.all, 'grants', shelterCode, volunteerId] as const,
	accounts: (shelterCode: string) => [...volunteerKeys.all, 'accounts', shelterCode] as const,
	crossShelter: (shelterCode: string, volunteerId: string) =>
		[...volunteerKeys.all, 'cross-shelter', shelterCode, volunteerId] as const
};

/** Build the `{shelterCode, createdBy}` author context the same way every mutation does. */
function authorContext() {
	return { shelterCode: getShelterCode(), createdBy: authStore.user?.name ?? 'unknown' };
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

/**
 * The 5 Control Hub counters (CR-094 FR-VOL-08.2). Fetches today's
 * shift_assignments (so `assigned`/`checkedInNow` mean "today", not "ever"),
 * all volunteers, and all job_applications, then hands them to the single
 * domain function that computes the counters — this hook must never
 * recompute them inline (AC-094-09).
 */
export const useHubMetrics = () =>
	createQuery(() => ({
		queryKey: volunteerKeys.hubMetrics(),
		queryFn: async () => {
			const today = todayDateString();
			// Only what the counters read (#1605): active volunteers' identity flag, today's
			// assignments and the applications awaiting review — not every document of each type.
			const [volunteers, assignments, applications] = await Promise.all([
				volunteerRepository().activeIdentityFlags(),
				shiftAssignmentRepository().list({ date: today }),
				jobApplicationRepository().list({ status: 'pending_review' })
			]);
			return computeHubMetrics({ volunteers, assignments, applications, today });
		}
	}));

/** The coordinator's view of a volunteer's grants (#955); off until `enabled`. */
/** The shelter's volunteer accounts and their roles there, for SA / SM / coordinator (#1044). */
export const useShelterVolunteerAccounts = (
	shelterCode: () => string | null | undefined,
	enabled: () => boolean
) =>
	createQuery(() => ({
		queryKey: volunteerKeys.accounts(shelterCode() ?? ''),
		queryFn: () => fetchShelterVolunteerAccounts(shelterCode() as string),
		enabled: enabled() && Boolean(shelterCode())
	}));

export const useVolunteerGrants = (
	volunteer: () => Pick<Volunteer, '_id' | 'shelter_code'>,
	enabled: () => boolean
) =>
	createQuery(() => ({
		queryKey: volunteerKeys.grants(volunteer().shelter_code, volunteer()._id),
		queryFn: () => fetchVolunteerGrants(volunteer()),
		enabled: enabled()
	}));

/**
 * The deleted account the profile's `user_name` still names, when the caller (SA / SM) may restore
 * it (#1681 FR-14); `null` otherwise. Keyed under `users` so a save's refresh reads it again.
 */
export const useDeletedVolunteerAccount = (
	volunteer: () => Pick<Volunteer, 'user_name' | 'shelter_code'>,
	enabled: () => boolean
) =>
	createQuery(() => ({
		queryKey: ['users', 'deleted', volunteer().shelter_code, volunteer().user_name ?? ''] as const,
		queryFn: () => fetchDeletedVolunteerAccount(volunteer()),
		enabled: enabled() && Boolean(volunteer().user_name)
	}));

/** Other shelters' in-person results for this profile (CR-228). Not retried: a 503 hides the panel. */
export const useCrossShelterVerifications = (
	volunteer: () => Pick<Volunteer, '_id' | 'shelter_code'>,
	enabled: () => boolean
) =>
	createQuery(() => ({
		queryKey: volunteerKeys.crossShelter(volunteer().shelter_code, volunteer()._id),
		queryFn: () => fetchCrossShelterVerifications(volunteer()),
		enabled: enabled(),
		retry: false
	}));

export const useJobs = (filter?: JobFilter) =>
	createQuery(() => ({
		queryKey: volunteerKeys.jobsList(filter),
		queryFn: () => jobRepository().list(filter)
	}));

export const useJob = (id: () => string, enabled: () => boolean = () => true) =>
	createQuery(() => ({
		queryKey: volunteerKeys.jobDetail(id()),
		queryFn: () => jobRepository().get(id()),
		enabled: enabled() && !!id()
	}));

export const useJobApplications = (filter?: JobApplicationFilter) =>
	createQuery(() => ({
		queryKey: volunteerKeys.jobApplicationsList(filter),
		queryFn: () => jobApplicationRepository().list(filter)
	}));

/** Applications matching a live filter, read in CouchDB (#1605). See `useShiftAssignmentsWhere`. */
export const useJobApplicationsWhere = (
	filter: () => JobApplicationFilter,
	enabled: () => boolean = () => true
) =>
	createQuery(() => {
		const current = filter();
		return {
			queryKey: volunteerKeys.jobApplicationsList(current),
			queryFn: () => jobApplicationRepository().list(current),
			enabled: enabled(),
			placeholderData: keepPreviousData
		};
	});

export const useJobApplicationByToken = (
	token: () => string,
	enabled: () => boolean = () => true
) =>
	createQuery(() => ({
		queryKey: volunteerKeys.jobApplicationByToken(token()),
		queryFn: () => jobApplicationRepository().getByTrackingToken(token()),
		enabled: enabled() && !!token()
	}));

/**
 * Imperative counterpart to the on-site check-in scanner's local-match pass: a
 * scan is a discrete action, not something to bind a reactive query to.
 * Resolves the volunteer's permanent role-card token (`TKT-VOL-{...}`,
 * `volunteer.tracking_token_hash`, schema.md §2.8 — minted once per volunteer,
 * never per application) straight against the `volunteer` doc via a plain
 * CouchDB Mango lookup (`VolunteerRepository#getByTrackingToken`). No FastAPI
 * BFF hop — check-in is staff-plane, same as every other query here.
 */
export const findVolunteerByTrackingToken = (token: string): Promise<Volunteer | null> =>
	volunteerRepository().getByTrackingToken(token);

/**
 * Resolve any volunteer credential a scanner can hand over — the QR on a digital pass /
 * role card (pass URL or bare `TKT-VOL-…`), a `volunteer:…` id, or a printed `V-{NNN}` code.
 * `null` when the scan is not a volunteer credential, matches no volunteer, or carries a
 * `V-{NNN}` code shared by more than one volunteer. Pair with `parseVolunteerScanCode` to
 * route a mixed scanner (e.g. the distribution desk) before calling it.
 */
export async function lookupVolunteerByScanCode(
	raw: string,
	repo: Pick<VolunteerRepository, 'get' | 'list' | 'getByTrackingToken'> = volunteerRepository()
): Promise<Volunteer | null> {
	const parsed = parseVolunteerScanCode(raw);
	if (!parsed) return null;
	switch (parsed.kind) {
		case 'id':
			return repo.get(parsed.id);
		case 'code': {
			// `volunteer_code` has no unique index (volunteer-code.ts F14), so an ambiguous code
			// resolves to nobody rather than to whichever duplicate happens to come first.
			const all = await repo.list();
			const hits = all.filter((v) => v.volunteer_code.toUpperCase() === parsed.code);
			return hits.length === 1 ? hits[0] : null;
		}
		case 'token':
			return repo.getByTrackingToken(parsed.token);
	}
}

/** Assignments of the shifts on screen, from a DB `_find` (re-keys when the page changes). */
export const useJobShiftAssignments = (jobId: () => string, shiftIds: () => readonly string[]) =>
	createQuery(() => ({
		queryKey: volunteerKeys.shiftAssignmentsForJobShifts(jobId(), shiftIds()),
		queryFn: () => shiftAssignmentRepository().listForJobShifts(jobId(), shiftIds()),
		enabled: !!jobId() && shiftIds().length > 0
	}));

/** Every assignment of one job; `enabled` keeps it lazy for the rare delete-overflow case. */
export const useJobAssignments = (jobId: () => string, enabled: () => boolean = () => true) =>
	createQuery(() => ({
		queryKey: volunteerKeys.shiftAssignmentsForJob(jobId()),
		queryFn: () => shiftAssignmentRepository().listForJob(jobId()),
		enabled: enabled() && !!jobId()
	}));

/** Tiles and staff-assigned rows of one job, from slim DB projections (no full documents). */
export const useApplicantSummary = (jobId: () => string) =>
	createQuery(() => ({
		queryKey: volunteerKeys.applicantSummary(jobId()),
		queryFn: async () => {
			const [applications, assignments] = await Promise.all([
				jobApplicationRepository().summaryForJob(jobId()),
				shiftAssignmentRepository().summaryForJob(jobId())
			]);
			return applicantSummary({ jobId: jobId(), applications, assignments });
		},
		enabled: !!jobId()
	}));

/** Full documents of one page of pending applications (the people on it, #1520). */
export const useApplicationsByIds = (ids: () => readonly string[]) =>
	createQuery(() => ({
		queryKey: [...volunteerKeys.applicantBoardAll(), 'applications', ids()] as const,
		queryFn: () => jobApplicationRepository().getMany(ids()),
		enabled: ids().length > 0,
		placeholderData: keepPreviousData
	}));

/** Full documents of one page of staff-assigned rows. */
export const useStaffAssignmentPage = (ids: () => readonly string[]) =>
	createQuery(() => ({
		queryKey: volunteerKeys.staffPage(ids()),
		queryFn: () => shiftAssignmentRepository().getMany(ids()),
		enabled: ids().length > 0
	}));

/** The assignments of the volunteers on screen, for the check-in actions on their rows. */
export const useVolunteerPageAssignments = (
	jobId: () => string,
	volunteerIds: () => readonly string[]
) =>
	createQuery(() => ({
		queryKey: volunteerKeys.pageAssignments(jobId(), volunteerIds()),
		queryFn: () => shiftAssignmentRepository().listForJobVolunteers(jobId(), volunteerIds()),
		enabled: !!jobId() && volunteerIds().length > 0
	}));

export const useShiftAssignments = (
	filter?: ShiftAssignmentFilter,
	enabled: () => boolean = () => true
) =>
	createQuery(() => ({
		queryKey: volunteerKeys.shiftAssignmentsList(filter),
		queryFn: () => shiftAssignmentRepository().list(filter),
		enabled: enabled()
	}));

/**
 * Assignments matching a live filter, read in CouchDB (#1605). `filter` is a getter, so a filter
 * built from the jobs or shift on screen re-keys when they change; the previous rows stay visible
 * while the new ones load. Use it instead of the unfiltered `useShiftAssignments()`.
 */
export const useShiftAssignmentsWhere = (
	filter: () => ShiftAssignmentFilter,
	enabled: () => boolean = () => true
) =>
	createQuery(() => {
		const current = filter();
		return {
			queryKey: volunteerKeys.shiftAssignmentsList(current),
			queryFn: () => shiftAssignmentRepository().list(current),
			enabled: enabled(),
			placeholderData: keepPreviousData
		};
	});

/**
 * Roster & attendance for one calendar date — defaults to "today" in
 * Asia/Bangkok (the convention `todayDateString()` documents).
 *
 * `date` is a getter, not a value, so the roster tab's date picker re-keys and
 * refetches when the operator moves off today (CR-094 FR-VOL-11.3 / plan step
 * 02.1 "ตัวกรอง: วันที่ (default วันนี้)") instead of showing a stale day.
 * Callers that only ever mean today (`people-tab.svelte`) omit it.
 */
export const useTodayAttendance = (date: () => string = todayDateString) =>
	createQuery(() => ({
		queryKey: volunteerKeys.todayAttendance(date()),
		queryFn: () => shiftAssignmentRepository().list({ date: date() })
	}));

/**
 * `shelterCode` is a getter, not a value, so a caller that lets an operator pick the shelter
 * (user management: an SA may create an account for any shelter) re-keys and refetches when the
 * pick changes instead of showing the active shelter's roster — CR-096 §2.4. Omit it and the
 * list follows the active shelter as every other caller expects.
 */
export const useVolunteers = (
	filter?: VolunteerFilter,
	shelterCode?: () => string | undefined,
	enabled: () => boolean = () => true
) =>
	createQuery(() => ({
		queryKey: volunteerKeys.volunteersList(filter, shelterCode?.()),
		queryFn: () => volunteerRepositoryFor(shelterCode?.()).list(filter),
		enabled: enabled()
	}));

/**
 * Names (only `_id` + name fields) of the given `volunteer:` ids in one shelter, read by id —
 * never the whole roster. The key is the sorted unique id list + shelter code; the query is
 * disabled for an empty list, and the previous names stay visible while a changed id list loads.
 */
export const useVolunteerNames = (ids: () => string[], shelterCode: () => string | undefined) =>
	createQuery(() => {
		const wanted = uniqueVolunteerIds(ids());
		const code = shelterCode();
		return {
			queryKey: volunteerKeys.volunteerNames(wanted, code),
			queryFn: () => getVolunteerNamesByIds(wanted, code),
			enabled: wanted.length > 0,
			placeholderData: keepPreviousData
		};
	});

/**
 * Name, nickname, phone and code of the given volunteers (#1520), for a search over a whole job.
 * Off until `enabled` (something is typed), so an idle tab reads nothing extra.
 */
export const useVolunteerSearchFields = (ids: () => readonly string[], enabled: () => boolean) =>
	createQuery(() => {
		const wanted = [...new Set(ids())].sort();
		return {
			queryKey: [...volunteerKeys.volunteersAll(), 'search-fields', wanted] as const,
			queryFn: () => volunteerRepository().searchFieldsByIds(wanted),
			enabled: enabled() && wanted.length > 0,
			placeholderData: keepPreviousData
		};
	});

/**
 * Full documents of the given volunteers, read by `_id` — for tabs that show only the people on
 * their rows instead of the whole roster (#1605). Disabled for an empty list; the previous rows
 * stay visible while a changed id list loads.
 */
export const useVolunteersByIds = (ids: () => readonly string[]) =>
	createQuery(() => {
		const wanted = [...new Set(ids())].sort();
		return {
			queryKey: volunteerKeys.volunteersByIds(wanted),
			queryFn: () => volunteerRepository().getMany(wanted),
			enabled: wanted.length > 0,
			placeholderData: keepPreviousData
		};
	});

export const useVolunteer = (id: () => string, enabled: () => boolean = () => true) =>
	createQuery(() => ({
		queryKey: volunteerKeys.volunteerDetail(id()),
		queryFn: () => volunteerRepository().get(id()),
		enabled: enabled() && !!id()
	}));

/**
 * One-off read of a volunteer by id for UI that swaps profiles imperatively (opening the holder of
 * a taken phone). `staleTime: 0` always refetches so a profile reviewed a moment ago is not served
 * from cache; the result still lands under `volunteerDetail(id)` for `useVolunteer` readers.
 */
export const fetchVolunteer = (queryClient: QueryClient, id: string): Promise<Volunteer | null> =>
	queryClient.fetchQuery({
		queryKey: volunteerKeys.volunteerDetail(id),
		queryFn: () => volunteerRepository().get(id),
		staleTime: 0
	});

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

/** New jobs always start `draft` with the full quota unclaimed — no quota move, so hub metrics are unaffected. */
export const useCreateJob = (queryClient: QueryClient) =>
	createMutation(() => ({
		mutationFn: (input: JobInput) => jobRepository().create(input, authorContext()),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: volunteerKeys.jobsAll() });
		}
	}));

/** Metadata-only edit (title/description/status/etc) — never touches `slots_*`, so hub metrics are unaffected. */
export const useUpdateJob = (queryClient: QueryClient) =>
	createMutation(() => ({
		mutationFn: (job: Job) => jobRepository().update(job),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: volunteerKeys.jobsAll() });
		}
	}));

/**
 * SM dispatches a volunteer to a job: creates a `shift_assignment` AND moves
 * `job.slots_remaining -> slots_dispatched` (`ShiftAssignmentRepository#dispatch`).
 * Quota-changing — invalidate jobs (slots moved), shift assignments (new doc,
 * covers today's attendance too), and the hub metrics `assigned` counter.
 */
export const useDispatchVolunteers = (queryClient: QueryClient) =>
	createMutation(() => ({
		mutationFn: (input: ShiftAssignmentInput) =>
			shiftAssignmentRepository().dispatch(input, authorContext()),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: volunteerKeys.jobsAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.shiftAssignmentsAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.applicantBoardAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.hubMetrics() });
		}
	}));

/**
 * SM assigns volunteers outright — no offer, no waiting for them to accept
 * (owner decision 2026-08-29). `ShiftAssignmentRepository#assign` creates the
 * `shift_assignment` already accepted AND moves `job.slots_remaining ->
 * slots_confirmed`. Quota-changing, and it makes the volunteer count as booked
 * for today — invalidate jobs, shift assignments (covers today's attendance)
 * and the hub metrics.
 */
export const useAssignVolunteers = (queryClient: QueryClient) =>
	createMutation(() => ({
		mutationFn: (input: ShiftAssignmentInput) =>
			shiftAssignmentRepository().assign(input, authorContext()),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: volunteerKeys.jobsAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.shiftAssignmentsAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.applicantBoardAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.hubMetrics() });
		}
	}));

/**
 * Effective `volunteer_skills` master data for the current shelter, mapped to
 * selectable options (CR-100).
 *
 * ONE place resolves the list, so the job form, the walk-in form and every
 * screen that renders a stored skill agree on labels and on which skills are
 * controlled. `useMasterData` already resolves `scope: 'effective'` for
 * `getShelterCode()` — global items merged with the shelter's own, with the
 * ones this shelter disabled coming back `inactive` — and TanStack dedupes the
 * shared query key, so calling this from several components costs one request.
 *
 * An empty result means the registry has no active skills yet. The UI must not
 * manufacture labels from implementation codes when Master Data is unavailable.
 */
export function useSkillOptions() {
	const masterQuery = useMasterData(() => 'volunteer_skills');
	return {
		get isPending() {
			return masterQuery.isPending;
		},
		get options(): readonly SkillOption[] {
			const items = masterQuery.data?.items ?? [];
			return skillOptionsFromMaster(items);
		},
		/** Values that force `pending_review` — pass straight to `initialStatusForSkills`. */
		get controlledValues(): string[] {
			return controlledSkillValues(this.options);
		}
	};
}

/**
 * Submits a volunteer job application (CR-041 D-APP / Story 3.3).
 * Defaults to `pending_review` and increments pending approvals.
 */
export const useCreateJobApplication = (queryClient: QueryClient) =>
	createMutation(() => ({
		mutationFn: ({
			controlledSkills,
			...input
		}: JobApplicationInput & { controlledSkills?: readonly string[] }) =>
			jobApplicationRepository().create(input, authorContext(), { controlledSkills }),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: volunteerKeys.jobApplicationsAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.applicantBoardAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.jobsAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.hubMetrics() });
		}
	}));

/**
 * SM reviews a `pending_review` application. `confirmed` consumes one job
 * slot (`job.slots_remaining -> slots_confirmed`); either decision moves the
 * application out of `pending_review`, changing the hub metrics
 * `pendingApproval` counter, and approving creates the shift assignment.
 * Quota-changing — invalidate applications, jobs, shift assignments, and hub metrics.
 */
export const useReviewApplication = (queryClient: QueryClient) =>
	createMutation(() => ({
		mutationFn: ({
			id,
			decision,
			notes
		}: {
			id: string;
			decision: Extract<JobApplicationStatus, 'confirmed' | 'rejected'>;
			notes?: string | null;
		}) => jobApplicationRepository().review(id, decision, authStore.user?.name ?? 'unknown', notes),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: volunteerKeys.jobApplicationsAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.applicantBoardAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.jobsAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.shiftAssignmentsAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.hubMetrics() });
		}
	}));

/**
 * Cancels a pending volunteer job application.
 */
export const useCancelApplication = (queryClient: QueryClient) =>
	createMutation(() => ({
		mutationFn: (id: string) =>
			jobApplicationRepository().cancel(id, authStore.user?.name ?? 'unknown'),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: volunteerKeys.jobApplicationsAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.applicantBoardAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.jobsAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.hubMetrics() });
		}
	}));

/**
 * Records check-in: `shift_assignment.status -> checked_in` +
 * `volunteer.checked_in -> true`. No `job.slots_*` move, but both the
 * assignment status and the volunteer's `checked_in` flag feed the hub
 * metrics `ready`/`assigned`/`checkedInNow` counters — invalidate shift
 * assignments, volunteers, and hub metrics.
 */
export const useCheckIn = (queryClient: QueryClient) =>
	createMutation(() => ({
		mutationFn: ({
			id,
			method,
			reason
		}: {
			id: string;
			method?: CheckInMethod;
			reason?: string | null;
		}) =>
			shiftAssignmentRepository().checkIn(id, authStore.user?.name ?? 'unknown', method, reason),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: volunteerKeys.shiftAssignmentsAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.applicantBoardAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.volunteersAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.hubMetrics() });
		}
	}));

/** Records check-out: `shift_assignment.status -> completed` + `volunteer.checked_in -> false`. Same fan-out as check-in. */
export const useCheckOut = (queryClient: QueryClient) =>
	createMutation(() => ({
		mutationFn: ({
			id,
			method,
			reason
		}: {
			id: string;
			method?: CheckInMethod;
			reason?: string | null;
		}) =>
			shiftAssignmentRepository().checkOut(id, authStore.user?.name ?? 'unknown', method, reason),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: volunteerKeys.shiftAssignmentsAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.applicantBoardAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.volunteersAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.hubMetrics() });
		}
	}));

/**
 * Closes check-ins left open a day past the shift's end (`closeStaleCheckIns`, draft CR).
 * Run by the back-office hub when it opens; same fan-out as a check-out when anything closed.
 */
export const useCloseStaleCheckIns = (queryClient: QueryClient) =>
	createMutation(() => ({
		mutationFn: () => shiftAssignmentRepository().closeStaleCheckIns(),
		onSuccess: (closed: ShiftAssignment[]) => {
			if (closed.length === 0) return;
			queryClient.invalidateQueries({ queryKey: volunteerKeys.shiftAssignmentsAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.applicantBoardAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.volunteersAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.hubMetrics() });
		}
	}));

/**
 * SM removes a volunteer from a shift before they've worked it
 * (`ShiftAssignmentRepository#unassign`). Quota-changing either way (gives
 * back a confirmed or a dispatched slot) — invalidate shift assignments,
 * jobs, and hub metrics, same set as `useReviewApplication`.
 */
export const useUnassignVolunteer = (queryClient: QueryClient) =>
	createMutation(() => ({
		mutationFn: (id: string) => shiftAssignmentRepository().unassign(id),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: volunteerKeys.shiftAssignmentsAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.applicantBoardAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.jobsAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.hubMetrics() });
		}
	}));

/**
 * Mints a volunteer profile from the SM-facing walk-in form
 * (`input.source` carries `'walk_in'`). A newly active volunteer changes the
 * hub metrics `ready`/`pendingIdentity` counters — invalidate volunteers and
 * hub metrics.
 */
export const useCreateWalkInVolunteer = (queryClient: QueryClient) =>
	createMutation(() => ({
		mutationFn: (input: VolunteerInput) => volunteerRepository().create(input, authorContext()),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: volunteerKeys.volunteersAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.hubMetrics() });
		}
	}));

/**
 * Read-modify-write edit of an existing volunteer profile (name/phone/skills
 * from the People roster's "จัดการข้อมูล" dialog). A skill edit can move the
 * `hasControlledSkill` badge and (via `computeHubMetrics`) the pending-review
 * mix, so invalidate volunteers and hub metrics.
 */
export const useUpdateVolunteer = (queryClient: QueryClient) =>
	createMutation(() => ({
		mutationFn: (volunteer: Volunteer) => volunteerRepository().update(volunteer),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: volunteerKeys.volunteersAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.hubMetrics() });
		}
	}));

/** Deletes the account behind a volunteer profile; the profile stays open. */
export const useDeleteVolunteerAccount = (queryClient: QueryClient) =>
	createMutation(() => ({
		mutationFn: ({ volunteer, reason }: { volunteer: Volunteer; reason: string }) =>
			deleteVolunteerAccount(volunteer, reason),
		onSettled: () => refreshAccounts(queryClient)
	}));

/** Every place a volunteer's account shows: the volunteer pages and the users pages. */
function refreshAccounts(queryClient: QueryClient): void {
	queryClient.invalidateQueries({ queryKey: [...volunteerKeys.all, 'accounts'] });
	queryClient.invalidateQueries({ queryKey: [...volunteerKeys.all, 'grants'] });
	queryClient.invalidateQueries({ queryKey: ['users'] });
}

/**
 * Closes a volunteer profile: its account goes first (CR-221 decision log 2026-12-23), so a refused
 * delete leaves the profile open and a retry finishes the rest. Then it takes back every shift of
 * theirs that has not started and cancels their pending applications (#1520). Returns how many
 * were withdrawn and what became of the account.
 */
export const useDeactivateVolunteer = (queryClient: QueryClient) =>
	createMutation(() => ({
		mutationFn: async ({ volunteer, reason }: { volunteer: Volunteer; reason: string }) => {
			const reasonError = deleteReasonError(reason);
			if (reasonError) throw new Error(reasonError);
			const account = volunteer.user_name
				? await deleteVolunteerAccount(volunteer, reason, { closingProfile: true })
				: 'none';
			await volunteerRepository().deactivate(volunteer._id, reason);
			const withdrawn = await withdrawFromUpcoming(
				volunteer._id,
				authStore.user?.name ?? 'unknown',
				Date.now(),
				{ assignments: shiftAssignmentRepository(), applications: jobApplicationRepository() }
			);
			return { ...withdrawn, account };
		},
		// Also after a failure: the account may be gone while the profile is still open.
		onSettled: () => refreshAccounts(queryClient),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: volunteerKeys.volunteersAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.hubMetrics() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.shiftAssignmentsAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.jobApplicationsAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.applicantBoardAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.jobsAll() });
		}
	}));

/** Re-activates a deactivated volunteer profile (#882) and refreshes roster-derived metrics. */
export const useReactivateVolunteer = (queryClient: QueryClient) =>
	createMutation(() => ({
		mutationFn: (id: string) => volunteerRepository().reactivate(id),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: volunteerKeys.volunteersAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.hubMetrics() });
		}
	}));

/** Records the reusable volunteer identity decision, separate from any job application. */
export const useReviewVolunteerIdentity = (queryClient: QueryClient) =>
	createMutation(() => ({
		mutationFn: ({
			id,
			shelterCode,
			status,
			notes,
			acceptedFrom
		}: {
			id: string;
			/** The profile's shelter; the active one when omitted. */
			shelterCode?: string;
			status: VerificationStatus;
			notes?: string | null;
			/** Accepting another shelter's result (CR-228 FR-8). */
			acceptedFrom?: AcceptedFrom;
		}) =>
			volunteerRepositoryFor(shelterCode).reviewIdentity(
				id,
				status,
				authStore.user?.name ?? 'unknown',
				notes,
				acceptedFrom
			),
		onSuccess: (_result, { shelterCode }) => {
			queryClient.invalidateQueries({ queryKey: volunteerKeys.volunteersAll(shelterCode) });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.jobApplicationsAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.applicantBoardAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.hubMetrics() });
		}
	}));

/** Records one controlled-skill decision, separate from job application review. */
export const useReviewVolunteerSkill = (queryClient: QueryClient) =>
	createMutation(() => ({
		mutationFn: ({
			id,
			shelterCode,
			skillCode,
			status,
			notes,
			credentialReference,
			acceptedFrom
		}: {
			id: string;
			/** The profile's shelter; the active one when omitted. */
			shelterCode?: string;
			skillCode: string;
			status: VerificationStatus;
			notes?: string | null;
			credentialReference?: string | null;
			/** Accepting another shelter's result (CR-228 FR-10). */
			acceptedFrom?: AcceptedFrom;
		}) =>
			volunteerRepositoryFor(shelterCode).reviewSkill(
				id,
				skillCode,
				status,
				authStore.user?.name ?? 'unknown',
				notes,
				credentialReference,
				acceptedFrom
			),
		onSuccess: (_result, { shelterCode }) => {
			queryClient.invalidateQueries({ queryKey: volunteerKeys.volunteersAll(shelterCode) });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.jobApplicationsAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.applicantBoardAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.hubMetrics() });
		}
	}));

/**
 * The volunteer half of the two-way account link (CR-096 §2.3): `_users.volunteer_id` points at
 * the profile and `volunteer.user_name` points back, which is what the roster reads to show
 * "มีบัญชีหลังบ้าน". User management calls this after the `_users` write — once to claim the new
 * profile and once per profile it stopped pointing at, so unlinking, re-linking, switching an
 * account back to staff and deleting an account all leave the registry clean.
 *
 * `expectUserName` makes the clearing half safe against a race: the profile is only cleared while
 * it still names the account being edited, so a link someone else made meanwhile survives.
 * A profile that no longer exists is not an error — there is nothing left to point back.
 */
export const useSetVolunteerAccountLink = (queryClient: QueryClient) =>
	createMutation(() => ({
		mutationFn: async ({
			volunteerId,
			userName,
			shelterCode,
			expectUserName
		}: {
			volunteerId: string;
			/** `null` clears the link. */
			userName: string | null;
			/** Shelter DB the profile lives in; omit for the active shelter. */
			shelterCode?: string;
			expectUserName?: string;
		}): Promise<Volunteer | null> => {
			const repo = volunteerRepositoryFor(shelterCode);
			const profile = await repo.get(volunteerId);
			if (!profile) return null;
			if (expectUserName !== undefined && profile.user_name !== expectUserName) return null;
			if ((profile.user_name ?? null) === userName) return profile;
			return repo.update({ ...profile, user_name: userName });
		},
		// Cross-shelter by nature, so invalidate the whole slice rather than one shelter's key.
		onSuccess: () => queryClient.invalidateQueries({ queryKey: volunteerKeys.all })
	}));

/**
 * Flips `volunteer.checked_in` + `current_shelter_code` directly (no
 * `shift_assignment`) — the walk-in registration form's "เช็คอินเข้ากะและ
 * เริ่มปฏิบัติงานทันที" checkbox uses this, since a walk-in volunteer is not
 * necessarily dispatched to a `job` (`ShiftAssignmentRepository#dispatch`
 * requires a `job_id`). `checked_in` feeds hub metrics only via
 * `shift_assignment.status` (see `domain/hub-metrics.ts`), not this field, but
 * invalidate both volunteers and hub metrics anyway since the roster/people
 * tab reads `volunteer.checked_in` directly.
 */
export const useSetVolunteerCheckedIn = (queryClient: QueryClient) =>
	createMutation(() => ({
		mutationFn: ({
			id,
			checkedIn,
			shelterCode
		}: {
			id: string;
			checkedIn: boolean;
			shelterCode: string | null;
		}) => volunteerRepository().setCheckedIn(id, checkedIn, shelterCode),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: volunteerKeys.volunteersAll() });
			queryClient.invalidateQueries({ queryKey: volunteerKeys.hubMetrics() });
		}
	}));

// ---------------------------------------------------------------------------
// Live updates — one shared wiring for the whole feature (mirrors
// `referrals/application/queries.ts#startReferralsLiveQuery`).
// ---------------------------------------------------------------------------

export function startVolunteersLiveQuery(queryClient: QueryClient): SubscribeDataChangesHandle {
	return subscribeDataChanges(queryClient, getShelterDb, (type) => {
		if (type === 'job') {
			return [volunteerKeys.jobsAll(), volunteerKeys.hubMetrics()];
		}
		if (type === 'job_application') {
			return [
				volunteerKeys.jobApplicationsAll(),
				volunteerKeys.applicantBoardAll(),
				volunteerKeys.hubMetrics()
			];
		}
		if (type === 'shift_assignment') {
			return [
				volunteerKeys.shiftAssignmentsAll(),
				volunteerKeys.applicantBoardAll(),
				volunteerKeys.hubMetrics()
			];
		}
		if (type === 'volunteer') {
			return [volunteerKeys.volunteersAll(), volunteerKeys.hubMetrics()];
		}
		return [];
	});
}
