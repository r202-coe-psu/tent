import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createInMemoryRepository } from '$lib/db/in-memory-repository';

let memoryRepo = createInMemoryRepository();
vi.mock('$lib/db/repository', async (importOriginal) => {
	const actual = await importOriginal<typeof import('$lib/db/repository')>();
	return { ...actual, createRemoteRepository: () => memoryRepo };
});
vi.mock('$lib/db/shelter', () => ({ getShelterDb: () => 'shelter_sh001' }));

import { createJobApplicationRepositoryForTest } from './job-application.remote';
import { createShiftAssignmentRepositoryForTest } from './shift-assignment.remote';
import type { JobApplication } from '../domain/job-application.schema';
import type { ShiftAssignment } from '../domain/shift-assignment.schema';

const JOB = 'job:A';

function assignment(n: number, overrides: Partial<ShiftAssignment> = {}): ShiftAssignment {
	return {
		_id: `shift_assignment:${n}`,
		type: 'shift_assignment',
		schema_v: 5,
		shelter_code: 'SH001',
		created_at: `2026-08-01T12:00:0${n}.000Z`,
		updated_at: `2026-08-01T12:00:0${n}.000Z`,
		created_by: 'staff1',
		job_id: JOB,
		shift_id: 's1',
		volunteer_id: `volunteer:${n}`,
		date: '2026-08-10',
		shift: 'morning',
		station: 'ครัวกลาง',
		duty_window: { start_ts: '2026-08-10T01:00:00.000Z', end_ts: '2026-08-10T09:00:00.000Z' },
		status: 'assigned',
		check_in_method: 'qr',
		check_in_reason: null,
		check_out_method: 'qr',
		check_out_reason: null,
		...overrides
	} as ShiftAssignment;
}

function application(n: number, overrides: Partial<JobApplication> = {}): JobApplication {
	return {
		_id: `job_application:${String(n).padStart(3, '0')}`,
		type: 'job_application',
		schema_v: 2,
		shelter_code: 'SH001',
		created_at: '2026-08-01T00:00:00.000Z',
		updated_at: '2026-08-01T00:00:00.000Z',
		created_by: 'tester',
		job_id: JOB,
		shift_id: 's1',
		volunteer_id: `volunteer:${n}`,
		applicant: {
			first_name: 'สมชาย',
			last_name: 'ใจดี',
			phone: '0812345678',
			phone_hash: `hash-${n}`,
			email: null,
			skills: [],
			national_id: null
		},
		selected_shift: { shift_id: 's1', date: '2026-08-10', start_time: '08:00', end_time: '16:00' },
		tracking_token: `tok-${n}`,
		status: 'pending_review',
		...overrides
	} as JobApplication;
}

describe('assignment reads by job (DB _find)', () => {
	beforeEach(() => {
		memoryRepo = createInMemoryRepository();
	});

	it('listForJobShifts returns only the given shifts of this job, plus legacy rows without a shift', async () => {
		const legacy = assignment(4);
		delete (legacy as { shift_id?: string }).shift_id;
		for (const doc of [
			assignment(1, { shift_id: 's1' }),
			assignment(2, { shift_id: 's2' }),
			assignment(3, { shift_id: 's1', job_id: 'job:B' }),
			legacy
		]) {
			await memoryRepo.put(doc);
		}
		const repo = createShiftAssignmentRepositoryForTest('shelter_sh001');

		const rows = await repo.listForJobShifts(JOB, ['s1']);

		expect(rows.map((a) => a._id).sort()).toEqual(['shift_assignment:1', 'shift_assignment:4']);
		expect(await repo.listForJobShifts(JOB, [])).toEqual([]);
	});

	it('listForJob and listForJobVolunteers stay inside the job', async () => {
		for (const doc of [assignment(1), assignment(2), assignment(3, { job_id: 'job:B' })]) {
			await memoryRepo.put(doc);
		}
		const repo = createShiftAssignmentRepositoryForTest('shelter_sh001');

		expect((await repo.listForJob(JOB)).map((a) => a._id).sort()).toEqual([
			'shift_assignment:1',
			'shift_assignment:2'
		]);
		expect(
			(await repo.listForJobVolunteers(JOB, ['volunteer:2', 'volunteer:3'])).map((a) => a._id)
		).toEqual(['shift_assignment:2']);
	});

	it('getMany reads the named documents', async () => {
		for (const doc of [assignment(1), assignment(2), assignment(3)]) await memoryRepo.put(doc);
		const repo = createShiftAssignmentRepositoryForTest('shelter_sh001');

		const rows = await repo.getMany(['shift_assignment:1', 'shift_assignment:3']);

		expect(rows.map((a) => a._id).sort()).toEqual(['shift_assignment:1', 'shift_assignment:3']);
		expect(await repo.getMany([])).toEqual([]);
	});
});

describe('JobApplicationRemoteRepository.getMany (#1520)', () => {
	beforeEach(() => {
		memoryRepo = createInMemoryRepository();
	});

	it('reads only the asked applications, by id, and nothing for an empty list', async () => {
		await memoryRepo.bulkDocs([application(1), application(2), application(3)]);
		const repo = createJobApplicationRepositoryForTest('shelter_sh001');
		const rows = await repo.getMany([
			'job_application:001',
			'job_application:003',
			'job_application:404'
		]);
		expect(rows.map((a) => a._id).sort()).toEqual(['job_application:001', 'job_application:003']);
		expect(await repo.getMany([])).toEqual([]);
	});
});
