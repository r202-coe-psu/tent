import { beforeEach, describe, expect, it } from 'vitest';
import type { AuthorContext } from '$lib/db/model';
import { homeStaff, HOME } from '$lib/testing/contract/accounts';
import { storedDoc } from '$lib/testing/contract/couch';
import { randomPhone } from '$lib/testing/contract/fixtures';
import { signIn } from '$lib/testing/contract/session';
import type { Job } from '../domain/job.schema';
import type { ShiftAssignmentInput } from '../domain/shift-assignment.schema';
import { createJobRepositoryForTest } from './job.remote';
import { createShiftAssignmentRepositoryForTest } from './shift-assignment.remote';
import { createVolunteerRepositoryForTest } from './volunteer.remote';

/**
 * Volunteers are the first records planned to leave CouchDB for MongoDB, where nothing refuses a
 * stale `_rev` by itself. The quota cases are what that store has to keep true.
 */
const manager = homeStaff.shelter_manager;
const ctx: AuthorContext = { shelterCode: HOME.code, createdBy: manager.name };

describe('volunteer jobs', () => {
	const jobs = createJobRepositoryForTest(HOME.db);
	const volunteers = createVolunteerRepositoryForTest(HOME.db);
	const shifts = createShiftAssignmentRepositoryForTest(HOME.db);

	const openJob = (quota: number) =>
		jobs.create(
			{
				title: 'ผู้ช่วยครัว',
				description: 'จัดเตรียมอาหาร',
				tier: 'operational',
				required_roles: [],
				skills_required: [],
				shifts: [
					{
						id: 's1',
						date: '2027-01-15',
						end_date: '2027-01-15',
						start_time: '08:00',
						end_time: '12:00',
						quota
					}
				],
				auto_accept: false,
				is_urgent: false
			},
			ctx
		);
	const signUp = (first_name = 'สมชาย') =>
		volunteers.create(
			{
				first_name,
				last_name: 'ใจดี',
				phone: randomPhone(),
				skills: [],
				source: 'walk_in',
				national_id: null
			},
			ctx
		);
	const duty = (job: Job, volunteer: { _id: string }): ShiftAssignmentInput => ({
		job_id: job._id,
		shift_id: 's1',
		volunteer_id: volunteer._id,
		date: '2027-01-15',
		shift: 'morning',
		station: 'ครัว',
		duty_window: { start_ts: '2027-01-15T01:00:00.000Z', end_ts: '2027-01-15T05:00:00.000Z' }
	});
	const slots = async (job: Job) => {
		const { slots_confirmed, slots_dispatched, slots_remaining, status } = (await storedDoc<Job>(
			HOME.db,
			job._id
		))!;
		return { slots_confirmed, slots_dispatched, slots_remaining, status };
	};

	beforeEach(() => signIn(manager));

	it('stores jobs and volunteers as returned', async () => {
		const [job, volunteer] = [await openJob(2), await signUp()];
		expect(await storedDoc(HOME.db, job._id)).toEqual({ ...job, updated_by: manager.name });
		expect(await storedDoc(HOME.db, volunteer._id)).toEqual({
			...volunteer,
			updated_by: manager.name
		});
		expect((await jobs.list()).map((j) => j._id)).toContain(job._id);
	});

	it('confirms no more people than the quota when they apply at the same time', async () => {
		const job = await openJob(3);
		const outcomes = await Promise.allSettled([1, 2, 3, 4].map(() => jobs.confirmSlot(job._id)));
		expect(outcomes.filter((o) => o.status === 'fulfilled')).toHaveLength(3);
		expect(outcomes.find((o) => o.status === 'rejected')?.reason).toMatchObject({
			name: 'QuotaError'
		});
		expect(await slots(job)).toEqual({
			slots_confirmed: 3,
			slots_dispatched: 0,
			slots_remaining: 0,
			status: 'full'
		});
	});

	it('moves the quota with the offer: sent, accepted, declined, removed', async () => {
		const job = await openJob(2);
		const [a, b] = [await signUp('ก'), await signUp('ข')];
		const [offerA, offerB] = [
			await shifts.dispatch(duty(job, a), ctx),
			await shifts.dispatch(duty(job, b), ctx)
		];
		expect(await slots(job)).toMatchObject({ slots_dispatched: 2, slots_remaining: 0 });
		await shifts.acceptDispatch(offerA._id);
		await shifts.declineDispatch(offerB._id);
		expect(await slots(job)).toMatchObject({
			slots_confirmed: 1,
			slots_dispatched: 0,
			slots_remaining: 1
		});
		await shifts.unassign(offerA._id);
		expect(await slots(job)).toMatchObject({ slots_confirmed: 0, slots_remaining: 2 });
	});

	it('leaves no booking behind when the job is already full', async () => {
		const job = await openJob(1);
		await shifts.dispatch(duty(job, await signUp('ก')), ctx);
		await expect(shifts.dispatch(duty(job, await signUp('ข')), ctx)).rejects.toThrow();
		expect(await shifts.listForJob(job._id)).toHaveLength(1);
	});

	it('checks a volunteer in once and out again', async () => {
		const [job, volunteer] = [await openJob(1), await signUp()];
		const booked = await shifts.assign(duty(job, volunteer), ctx);
		await shifts.checkIn(booked._id, manager.name);
		await expect(shifts.checkIn(booked._id, manager.name)).rejects.toThrow('เช็คอินไปแล้ว');
		expect(await storedDoc(HOME.db, volunteer._id)).toMatchObject({ checked_in: true });

		await shifts.checkOut(booked._id, manager.name);
		expect(await storedDoc(HOME.db, booked._id)).toMatchObject({ status: 'completed' });
		expect(await storedDoc(HOME.db, volunteer._id)).toMatchObject({ checked_in: false });
	});
});
