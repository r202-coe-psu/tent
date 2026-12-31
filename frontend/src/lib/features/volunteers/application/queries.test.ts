// @vitest-environment happy-dom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';

vi.mock('$lib/db/shelter', () => ({
	getShelterDb: () => 'shelter_sh001',
	getShelterCode: () => 'SH001'
}));

vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: { user: { name: 'sm_user' } }
}));

const jobRepo = {
	list: vi.fn(),
	get: vi.fn(),
	create: vi.fn(),
	update: vi.fn(),
	dispatch: vi.fn(),
	acceptDispatch: vi.fn(),
	declineDispatch: vi.fn(),
	confirmSlot: vi.fn()
};
vi.mock('../data/job.remote', () => ({
	jobRepository: () => jobRepo
}));

const jobApplicationRepo = {
	list: vi.fn(),
	get: vi.fn(),
	getByTrackingToken: vi.fn(),
	create: vi.fn(),
	review: vi.fn(),
	cancel: vi.fn()
};
vi.mock('../data/job-application.remote', () => ({
	jobApplicationRepository: () => jobApplicationRepo
}));

const shiftAssignmentRepo = {
	list: vi.fn(),
	get: vi.fn(),
	dispatch: vi.fn(),
	acceptDispatch: vi.fn(),
	declineDispatch: vi.fn(),
	checkIn: vi.fn(),
	checkOut: vi.fn()
};
vi.mock('../data/shift-assignment.remote', () => ({
	shiftAssignmentRepository: () => shiftAssignmentRepo
}));

const volunteerRepo = {
	list: vi.fn(),
	activeIdentityFlags: vi.fn(),
	getMany: vi.fn(),
	get: vi.fn(),
	getByTrackingToken: vi.fn(),
	listByPhoneHash: vi.fn(),
	create: vi.fn(),
	update: vi.fn(),
	deactivate: vi.fn(),
	reactivate: vi.fn(),
	setCheckedIn: vi.fn()
};
/** Shelter code the last `volunteerRepositoryFor()` call asked for — `undefined` = active shelter. */
let requestedVolunteerShelter: string | undefined;
vi.mock('../data/volunteer.remote', () => ({
	volunteerRepository: () => volunteerRepo,
	volunteerRepositoryFor: (shelterCode?: string) => {
		requestedVolunteerShelter = shelterCode;
		return volunteerRepo;
	}
}));

const deleteAccount = vi.fn();
vi.mock('./volunteer-access', async (importOriginal) => ({
	...(await importOriginal<typeof import('./volunteer-access')>()),
	deleteVolunteerAccount: (...args: unknown[]) => deleteAccount(...args)
}));

const computeHubMetrics = vi.fn<(input: unknown) => Record<string, number>>(() => ({
	ready: 0,
	assigned: 0,
	checkedInNow: 0,
	completed: 0,
	pendingApproval: 0,
	pendingIdentity: 0
}));
vi.mock('../domain/hub-metrics', () => ({
	computeHubMetrics: (input: unknown) => computeHubMetrics(input)
}));

const subscribeCalls: Array<{ keysForType: (t: string) => unknown }> = [];
vi.mock('$lib/db/subscribe-data-changes', () => ({
	subscribeDataChanges: (_qc: unknown, _db: unknown, keysForType: (t: string) => unknown) => {
		subscribeCalls.push({ keysForType });
		return { stop: vi.fn() };
	}
}));

// createMutation returns a real `.mutate` that runs mutationFn then onSuccess —
// mirrors `resource-calc/application/queries.test.ts` / `sop-ratios/application/queries.test.ts`
// so call sites never need to cast the statically-typed `CreateMutationResult`.
vi.mock('@tanstack/svelte-query', () => ({
	createQuery: (fn: () => unknown) => fn(),
	createMutation: (fn: () => Record<string, unknown>) => {
		const options = fn();
		return {
			mutate: async (variables: unknown) => {
				const mutationFn = options.mutationFn as (v: unknown) => Promise<unknown>;
				const onSuccess = options.onSuccess as ((d: unknown, v: unknown) => void) | undefined;
				const data = await mutationFn(variables);
				onSuccess?.(data, variables);
				return data;
			}
		};
	}
}));

import type { QueryClient } from '@tanstack/svelte-query';
import {
	volunteerKeys,
	useHubMetrics,
	useJobs,
	useJob,
	useJobApplications,
	useShiftAssignments,
	useTodayAttendance,
	useVolunteers,
	useVolunteer,
	useCreateJob,
	useUpdateJob,
	useDeactivateVolunteer,
	useReactivateVolunteer,
	useDispatchVolunteers,
	useReviewApplication,
	useCheckIn,
	useCheckOut,
	useCreateWalkInVolunteer,
	useSetVolunteerAccountLink,
	startVolunteersLiveQuery,
	findVolunteerByTrackingToken,
	lookupVolunteerByScanCode
} from './queries';

function fakeQueryClient(): QueryClient {
	return { invalidateQueries: vi.fn() } as unknown as QueryClient;
}

beforeEach(() => {
	vi.clearAllMocks();
	subscribeCalls.length = 0;
	jobRepo.list.mockResolvedValue([]);
	jobApplicationRepo.list.mockResolvedValue([]);
	shiftAssignmentRepo.list.mockResolvedValue([]);
	volunteerRepo.list.mockResolvedValue([]);
});

describe('volunteerKeys', () => {
	it('scopes every list/detail key by getShelterCode()', () => {
		expect(volunteerKeys.hubMetrics()).toEqual(['volunteers', 'hubMetrics', 'SH001']);
		expect(volunteerKeys.jobsList({ status: 'open' })).toEqual([
			'volunteers',
			'jobs',
			'SH001',
			'list',
			{ status: 'open' }
		]);
		expect(volunteerKeys.jobDetail('job:1')).toEqual([
			'volunteers',
			'jobs',
			'SH001',
			'detail',
			'job:1'
		]);
		expect(volunteerKeys.volunteerDetail('volunteer:1')).toEqual([
			'volunteers',
			'volunteers',
			'SH001',
			'detail',
			'volunteer:1'
		]);
	});

	it('nests todayAttendance under shiftAssignmentsAll so invalidating the parent busts it too', () => {
		const today = volunteerKeys.todayAttendance('2026-08-26');
		const parent = volunteerKeys.shiftAssignmentsAll();
		expect(today.slice(0, parent.length)).toEqual(parent);
	});
});

describe('useHubMetrics', () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it('fetches volunteers, today shift_assignments, and applications, then delegates to computeHubMetrics with an explicit today (F6 — never new Date() inside the domain function)', async () => {
		const volunteers = [{ status: 'active', identity_verified: true }];
		const applications = [{ status: 'pending_review' }];
		const assignments = [{ volunteer_id: 'volunteer:1', date: '2026-08-26', status: 'checked_in' }];
		volunteerRepo.activeIdentityFlags.mockResolvedValue(volunteers);
		jobApplicationRepo.list.mockResolvedValue(applications);
		shiftAssignmentRepo.list.mockResolvedValue(assignments);
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-08-26T05:00:00.000Z')); // 12:00 Bangkok — same date either way

		const result = useHubMetrics() as unknown as { queryFn: () => Promise<unknown> };
		await result.queryFn();

		expect(shiftAssignmentRepo.list).toHaveBeenCalledWith({ date: '2026-08-26' });
		// Only what the counters read (#1605), never every volunteer or application.
		expect(volunteerRepo.list).not.toHaveBeenCalled();
		expect(jobApplicationRepo.list).toHaveBeenCalledWith({ status: 'pending_review' });
		expect(computeHubMetrics).toHaveBeenCalledWith({
			volunteers,
			assignments,
			applications,
			today: '2026-08-26'
		});
	});

	it('resolves "today" in Asia/Bangkok, not UTC (D1)', async () => {
		volunteerRepo.activeIdentityFlags.mockResolvedValue([]);
		jobApplicationRepo.list.mockResolvedValue([]);
		shiftAssignmentRepo.list.mockResolvedValue([]);
		vi.useFakeTimers();
		// 02:00 Bangkok on the 27th — the UTC date is still the 26th. A
		// UTC-derived "today" queries yesterday's roster for the whole of the
		// night shift (00:00–08:00 local).
		vi.setSystemTime(new Date('2026-08-26T19:00:00.000Z'));

		const result = useHubMetrics() as unknown as { queryFn: () => Promise<unknown> };
		await result.queryFn();

		expect(shiftAssignmentRepo.list).toHaveBeenCalledWith({ date: '2026-08-27' });
		expect(computeHubMetrics).toHaveBeenCalledWith(
			expect.objectContaining({ today: '2026-08-27' })
		);
	});
});

describe('list/detail query hooks', () => {
	it('useJobs wires the filter into both the key and the repository call', () => {
		const filter = { status: 'open' as const };
		const result = useJobs(filter);
		expect(result).toMatchObject({ queryKey: volunteerKeys.jobsList(filter) });
		(result as unknown as { queryFn: () => unknown }).queryFn();
		expect(jobRepo.list).toHaveBeenCalledWith(filter);
	});

	it('useJob is keyed/enabled off the id accessor', () => {
		const result = useJob(() => 'job:1');
		expect(result).toMatchObject({ queryKey: volunteerKeys.jobDetail('job:1'), enabled: true });
		(result as unknown as { queryFn: () => unknown }).queryFn();
		expect(jobRepo.get).toHaveBeenCalledWith('job:1');
	});

	it('useJob disables when id is empty', () => {
		expect(useJob(() => '')).toMatchObject({ enabled: false });
	});

	it.each([
		{
			hook: 'useJobApplications',
			run: () => useJobApplications({ jobId: 'job:1' }),
			repo: () => jobApplicationRepo.list,
			filter: { jobId: 'job:1' }
		},
		{
			hook: 'useShiftAssignments',
			run: () => useShiftAssignments({ volunteerId: 'volunteer:1' }),
			repo: () => shiftAssignmentRepo.list,
			filter: { volunteerId: 'volunteer:1' }
		},
		{
			hook: 'useVolunteers',
			run: () => useVolunteers({ status: 'active' }),
			repo: () => volunteerRepo.list,
			filter: { status: 'active' }
		}
	])('$hook filters through to the repository', ({ run, repo, filter }) => {
		(run() as unknown as { queryFn: () => unknown }).queryFn();
		expect(repo()).toHaveBeenCalledWith(filter);
	});

	it("useTodayAttendance defaults to today's date", () => {
		(useTodayAttendance() as unknown as { queryFn: () => unknown }).queryFn();
		expect(shiftAssignmentRepo.list).toHaveBeenCalledWith({
			date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/)
		});
	});

	it('useTodayAttendance queries (and keys by) the date the caller picks', () => {
		const hook = useTodayAttendance(() => '2026-08-01');
		expect((hook as unknown as { queryKey: readonly unknown[] }).queryKey).toContain('2026-08-01');
		(hook as unknown as { queryFn: () => unknown }).queryFn();
		expect(shiftAssignmentRepo.list).toHaveBeenCalledWith({ date: '2026-08-01' });
	});

	it('useVolunteers reads the shelter the caller names, not the active one', () => {
		const hook = useVolunteers({ status: 'active' as const }, () => 'SH009');
		expect((hook as unknown as { queryKey: readonly unknown[] }).queryKey).toContain('SH009');
		(hook as unknown as { queryFn: () => unknown }).queryFn();
		expect(requestedVolunteerShelter).toBe('SH009');
	});

	it('useVolunteer is keyed/enabled off the id accessor', () => {
		const result = useVolunteer(() => 'volunteer:1');
		expect(result).toMatchObject({ enabled: true });
		(result as unknown as { queryFn: () => unknown }).queryFn();
		expect(volunteerRepo.get).toHaveBeenCalledWith('volunteer:1');
	});
});

describe('mutation author context', () => {
	it('useCreateJob passes shelterCode/createdBy from getShelterCode()/authStore', async () => {
		jobRepo.create.mockResolvedValue({});
		await useCreateJob(fakeQueryClient()).mutate({ title: 'x' } as never);
		expect(jobRepo.create).toHaveBeenCalledWith(
			{ title: 'x' },
			{ shelterCode: 'SH001', createdBy: 'sm_user' }
		);
	});

	it('useCreateWalkInVolunteer passes shelterCode/createdBy from getShelterCode()/authStore', async () => {
		volunteerRepo.create.mockResolvedValue({});
		await useCreateWalkInVolunteer(fakeQueryClient()).mutate({ first_name: 'a' } as never);
		expect(volunteerRepo.create).toHaveBeenCalledWith(
			{ first_name: 'a' },
			{ shelterCode: 'SH001', createdBy: 'sm_user' }
		);
	});
});

describe('mutation invalidation map', () => {
	const cases: Array<{
		name: string;
		seed: () => void;
		run: (qc: QueryClient) => unknown;
		keys: () => ReadonlyArray<readonly unknown[]>;
		afterRun?: () => void;
	}> = [
		{
			name: 'useCreateJob invalidates only jobs (no quota move yet)',
			seed: () => jobRepo.create.mockResolvedValue({}),
			run: (qc) => useCreateJob(qc).mutate({} as never),
			keys: () => [volunteerKeys.jobsAll()]
		},
		{
			name: 'useUpdateJob invalidates only jobs (metadata-only edit)',
			seed: () => jobRepo.update.mockResolvedValue({}),
			run: (qc) => useUpdateJob(qc).mutate({} as never),
			keys: () => [volunteerKeys.jobsAll()]
		},
		{
			name: 'useDeactivateVolunteer withdraws upcoming work and invalidates what it touched (#1520)',
			seed: () => {
				volunteerRepo.deactivate.mockResolvedValue({ status: 'inactive' });
				shiftAssignmentRepo.list.mockResolvedValue([]);
				jobApplicationRepo.list.mockResolvedValue([]);
			},
			run: (qc) =>
				useDeactivateVolunteer(qc).mutate({
					volunteer: { _id: 'volunteer:1' } as never,
					reason: 'จบภารกิจแล้ว'
				}),
			afterRun: () => {
				expect(volunteerRepo.deactivate).toHaveBeenCalledWith('volunteer:1', 'จบภารกิจแล้ว');
				expect(shiftAssignmentRepo.list).toHaveBeenCalledWith({ volunteerId: 'volunteer:1' });
			},
			keys: () => [
				volunteerKeys.volunteersAll(),
				volunteerKeys.hubMetrics(),
				volunteerKeys.shiftAssignmentsAll(),
				volunteerKeys.jobApplicationsAll(),
				volunteerKeys.applicantBoardAll(),
				volunteerKeys.jobsAll()
			]
		},
		{
			name: 'useReactivateVolunteer invalidates volunteers + hubMetrics',
			seed: () => volunteerRepo.reactivate.mockResolvedValue({ status: 'active' }),
			run: (qc) => useReactivateVolunteer(qc).mutate('volunteer:1'),
			afterRun: () => expect(volunteerRepo.reactivate).toHaveBeenCalledWith('volunteer:1'),
			keys: () => [volunteerKeys.volunteersAll(), volunteerKeys.hubMetrics()]
		},
		{
			name: 'useDispatchVolunteers invalidates jobs + shiftAssignments + hubMetrics (quota-changing)',
			seed: () => shiftAssignmentRepo.dispatch.mockResolvedValue({}),
			run: (qc) => useDispatchVolunteers(qc).mutate({} as never),
			keys: () => [
				volunteerKeys.jobsAll(),
				volunteerKeys.shiftAssignmentsAll(),
				volunteerKeys.hubMetrics(),
				volunteerKeys.applicantBoardAll()
			]
		},
		{
			name: 'useReviewApplication invalidates applications + jobs + shiftAssignments + hubMetrics (quota-changing)',
			seed: () => jobApplicationRepo.review.mockResolvedValue({}),
			run: (qc) =>
				useReviewApplication(qc).mutate({ id: 'job_application:1', decision: 'confirmed' }),
			keys: () => [
				volunteerKeys.jobApplicationsAll(),
				volunteerKeys.jobsAll(),
				volunteerKeys.shiftAssignmentsAll(),
				volunteerKeys.hubMetrics(),
				volunteerKeys.applicantBoardAll()
			]
		},
		{
			name: 'useCheckIn invalidates shiftAssignments + volunteers + hubMetrics',
			seed: () => shiftAssignmentRepo.checkIn.mockResolvedValue({}),
			run: (qc) => useCheckIn(qc).mutate({ id: 'shift_assignment:1' }),
			keys: () => [
				volunteerKeys.shiftAssignmentsAll(),
				volunteerKeys.volunteersAll(),
				volunteerKeys.hubMetrics(),
				volunteerKeys.applicantBoardAll()
			]
		},
		{
			name: 'useCheckOut invalidates shiftAssignments + volunteers + hubMetrics',
			seed: () => shiftAssignmentRepo.checkOut.mockResolvedValue({}),
			run: (qc) => useCheckOut(qc).mutate({ id: 'shift_assignment:1' }),
			keys: () => [
				volunteerKeys.shiftAssignmentsAll(),
				volunteerKeys.volunteersAll(),
				volunteerKeys.hubMetrics(),
				volunteerKeys.applicantBoardAll()
			]
		},
		{
			name: 'useCreateWalkInVolunteer invalidates volunteers + hubMetrics',
			seed: () => volunteerRepo.create.mockResolvedValue({}),
			run: (qc) => useCreateWalkInVolunteer(qc).mutate({} as never),
			keys: () => [volunteerKeys.volunteersAll(), volunteerKeys.hubMetrics()]
		}
	];

	it.each(cases)('$name', async ({ seed, run, keys, afterRun }) => {
		seed();
		const qc = fakeQueryClient();
		await run(qc);
		afterRun?.();
		const expected = keys();
		expect(qc.invalidateQueries).toHaveBeenCalledTimes(expected.length);
		for (const queryKey of expected) {
			expect(qc.invalidateQueries).toHaveBeenCalledWith({ queryKey });
		}
	});
});

describe('findVolunteerByTrackingToken', () => {
	it('delegates straight to VolunteerRepository#getByTrackingToken — no FastAPI/BFF hop', async () => {
		const volunteer = { _id: 'volunteer:1' };
		volunteerRepo.getByTrackingToken.mockResolvedValue(volunteer);

		await expect(findVolunteerByTrackingToken('TKT-VOL-ABC123')).resolves.toBe(volunteer);
		expect(volunteerRepo.getByTrackingToken).toHaveBeenCalledWith('TKT-VOL-ABC123');
	});

	it('resolves null when the token matches no volunteer', async () => {
		volunteerRepo.getByTrackingToken.mockResolvedValue(null);

		await expect(findVolunteerByTrackingToken('missing')).resolves.toBeNull();
	});
});

describe('lookupVolunteerByScanCode', () => {
	it('resolves the digital-pass QR URL through the role-card token', async () => {
		const volunteer = { _id: 'volunteer:1' };
		volunteerRepo.getByTrackingToken.mockResolvedValue(volunteer);

		await expect(
			lookupVolunteerByScanCode('https://shelter.example/volunteer/ticket/TKT-VOL-ABC123')
		).resolves.toBe(volunteer);
		expect(volunteerRepo.getByTrackingToken).toHaveBeenCalledWith('TKT-VOL-ABC123');
	});

	it('fetches a scanned volunteer id directly', async () => {
		const volunteer = { _id: 'volunteer:01HZX' };
		volunteerRepo.get.mockResolvedValue(volunteer);

		await expect(lookupVolunteerByScanCode('volunteer:01HZX')).resolves.toBe(volunteer);
		expect(volunteerRepo.get).toHaveBeenCalledWith('volunteer:01HZX');
	});

	it('matches a printed volunteer code case-insensitively', async () => {
		const match = { _id: 'volunteer:2', volunteer_code: 'V-002' };
		volunteerRepo.list.mockResolvedValue([{ _id: 'volunteer:1', volunteer_code: 'V-001' }, match]);

		await expect(lookupVolunteerByScanCode('v-002')).resolves.toBe(match);
	});

	it('resolves null when a printed code is shared by two volunteers', async () => {
		volunteerRepo.list.mockResolvedValue([
			{ _id: 'volunteer:1', volunteer_code: 'V-003' },
			{ _id: 'volunteer:2', volunteer_code: 'v-003' }
		]);

		await expect(lookupVolunteerByScanCode('V-003')).resolves.toBeNull();
	});

	it('resolves null without a lookup for a non-volunteer scan', async () => {
		await expect(lookupVolunteerByScanCode('evacuee:01HZX')).resolves.toBeNull();
		expect(volunteerRepo.get).not.toHaveBeenCalled();
		expect(volunteerRepo.list).not.toHaveBeenCalled();
		expect(volunteerRepo.getByTrackingToken).not.toHaveBeenCalled();
	});
});

describe('startVolunteersLiveQuery', () => {
	it('maps each doc type to the keys it feeds, including hubMetrics wherever it is an input', () => {
		startVolunteersLiveQuery(fakeQueryClient());

		expect(subscribeCalls).toHaveLength(1);
		const { keysForType } = subscribeCalls[0]!;

		expect(keysForType('job')).toEqual([volunteerKeys.jobsAll(), volunteerKeys.hubMetrics()]);
		expect(keysForType('job_application')).toEqual([
			volunteerKeys.jobApplicationsAll(),
			volunteerKeys.applicantBoardAll(),
			volunteerKeys.hubMetrics()
		]);
		expect(keysForType('shift_assignment')).toEqual([
			volunteerKeys.shiftAssignmentsAll(),
			volunteerKeys.applicantBoardAll(),
			volunteerKeys.hubMetrics()
		]);
		expect(keysForType('volunteer')).toEqual([
			volunteerKeys.volunteersAll(),
			volunteerKeys.hubMetrics()
		]);
		expect(keysForType('evacuee')).toEqual([]);
	});
});

describe('useSetVolunteerAccountLink', () => {
	const profile = { _id: 'volunteer:1', user_name: 'somchai' };

	it('clears the link in the shelter the caller names', async () => {
		volunteerRepo.get.mockResolvedValue({ ...profile });
		volunteerRepo.update.mockImplementation(async (v: unknown) => v);
		const client = fakeQueryClient();

		await useSetVolunteerAccountLink(client).mutate({
			volunteerId: 'volunteer:1',
			userName: null,
			shelterCode: 'SH009',
			expectUserName: 'somchai'
		});

		expect(requestedVolunteerShelter).toBe('SH009');
		expect(volunteerRepo.update).toHaveBeenCalledWith({ ...profile, user_name: null });
		expect(client.invalidateQueries).toHaveBeenCalledWith({ queryKey: volunteerKeys.all });
	});

	it('leaves a profile alone once someone else has claimed it', async () => {
		volunteerRepo.get.mockResolvedValue({ ...profile, user_name: 'malee' });

		await useSetVolunteerAccountLink(fakeQueryClient()).mutate({
			volunteerId: 'volunteer:1',
			userName: null,
			expectUserName: 'somchai'
		});

		expect(volunteerRepo.update).not.toHaveBeenCalled();
	});

	it('is a no-op when the profile is already gone', async () => {
		volunteerRepo.get.mockResolvedValue(null);

		await useSetVolunteerAccountLink(fakeQueryClient()).mutate({
			volunteerId: 'volunteer:1',
			userName: 'somchai'
		});

		expect(volunteerRepo.update).not.toHaveBeenCalled();
	});
});

describe('useDeactivateVolunteer deletes the account first (CR-221 2026-12-23)', () => {
	const qc = { invalidateQueries: vi.fn() } as unknown as QueryClient;
	const close = () =>
		(useDeactivateVolunteer(qc) as unknown as { mutate: (v: unknown) => Promise<unknown> }).mutate({
			volunteer,
			reason: 'จบภารกิจแล้ว'
		});
	const volunteer = { _id: 'volunteer:1', shelter_code: 'SH001', user_name: 'vol@example.com' };

	beforeEach(() => {
		deleteAccount.mockReset();
		volunteerRepo.deactivate.mockReset().mockResolvedValue({ status: 'inactive' });
		shiftAssignmentRepo.list.mockResolvedValue([]);
		jobApplicationRepo.list.mockResolvedValue([]);
	});

	it('then closes the profile and reports what became of the account', async () => {
		deleteAccount.mockResolvedValue('deleted');
		expect(await close()).toMatchObject({ account: 'deleted' });
		expect(deleteAccount).toHaveBeenCalledWith(volunteer, 'จบภารกิจแล้ว', {
			closingProfile: true
		});
		expect(deleteAccount.mock.invocationCallOrder[0]).toBeLessThan(
			volunteerRepo.deactivate.mock.invocationCallOrder[0]
		);
	});

	it('touches nothing without a reason, even when there is no account', async () => {
		const run = (
			useDeactivateVolunteer(qc) as unknown as { mutate: (v: unknown) => Promise<unknown> }
		).mutate({ volunteer: { ...volunteer, user_name: null }, reason: '  ' });
		await expect(run).rejects.toThrow('กรุณาระบุเหตุผล');
		expect(deleteAccount).not.toHaveBeenCalled();
		expect(volunteerRepo.deactivate).not.toHaveBeenCalled();
	});

	it('leaves the profile open when the delete is refused', async () => {
		deleteAccount.mockRejectedValue(new Error('refused'));
		await expect(close()).rejects.toThrow('refused');
		expect(volunteerRepo.deactivate).not.toHaveBeenCalled();
	});
});
