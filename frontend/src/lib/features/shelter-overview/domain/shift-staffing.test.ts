import { describe, expect, it } from 'vitest';
import type { Job, ShiftAssignment } from '$lib/features/volunteers';
import { assignmentDays, shiftStaffing, volunteerCard } from './shift-staffing';

const TODAY = '2026-12-26';
const NOW = Date.parse('2026-12-26T12:00:00+07:00');

const shift = (id: string, quota: number, start: string, end: string, over = {}) => ({
	id,
	date: TODAY,
	end_date: TODAY,
	start_time: start,
	end_time: end,
	quota,
	...over
});
const job = (id: string, shifts: unknown[], status = 'open') =>
	({ _id: `job:${id}`, title: id, status, shifts }) as unknown as Job;

let seq = 0;
const assign = (jobId: string, shiftId: string, over = {}) =>
	({
		_id: `shift_assignment:${++seq}`,
		job_id: `job:${jobId}`,
		shift_id: shiftId,
		volunteer_id: `volunteer:${seq}`,
		status: 'assigned',
		dispatch_status: null,
		...over
	}) as unknown as ShiftAssignment;
const many = (n: number, make: () => ShiftAssignment) => Array.from({ length: n }, make);

describe('days of assignments to read', () => {
	const near = ['2026-12-25', '2026-12-26', '2026-12-27'];

	it('adds the start day of a shift longer than a day while it runs, and not after', () => {
		const long = (end_date: string) => [
			job('เวร', [shift('a', 2, '08:00', '20:00', { date: '2026-12-22', end_date })])
		];
		expect(assignmentDays(long('2026-12-27'), NOW)).toEqual(['2026-12-22', ...near]);
		expect(assignmentDays(long('2026-12-25'), NOW)).toEqual(near);
	});
});

describe('volunteer card (FR-MCR-80, FR-MCR-81)', () => {
	it('counts people who already finished a shift, and not those who cancelled or never confirmed', () => {
		const jobs = [job('ครัว', [shift('a', 8, '06:00', '10:00')])];
		const assignments = [
			...many(5, () => assign('ครัว', 'a', { status: 'completed' })),
			assign('ครัว', 'a', { status: 'cancelled' }),
			assign('ครัว', 'a', { status: 'no_show' }),
			assign('ครัว', 'a', { dispatch_status: 'dispatched' })
		];
		const card = volunteerCard(shiftStaffing(jobs, assignments), TODAY, NOW);
		expect(card).toMatchObject({ have: 5, need: 8, short: 3 });
		expect(card.gaps).toMatchObject([
			{ jobTitle: 'ครัว', have: 5, quota: 8, short: 3, ended: true }
		]);
	});

	it('does not let an overfilled shift hide a short one', () => {
		const jobs = [job('คลัง', [shift('a', 2, '13:00', '17:00'), shift('b', 4, '13:00', '17:00')])];
		const assignments = [
			...many(5, () => assign('คลัง', 'a')),
			...many(1, () => assign('คลัง', 'b'))
		];
		expect(volunteerCard(shiftStaffing(jobs, assignments), TODAY, NOW)).toMatchObject({
			have: 3,
			need: 6,
			short: 3
		});
	});

	it('counts one volunteer once per shift', () => {
		const jobs = [job('คลัง', [shift('a', 2, '13:00', '17:00')])];
		const twice = many(2, () => assign('คลัง', 'a', { volunteer_id: 'volunteer:same' }));
		expect(volunteerCard(shiftStaffing(jobs, twice), TODAY, NOW).have).toBe(1);
	});

	it('leaves out other days and jobs that are not open or full', () => {
		const jobs = [
			job('พรุ่งนี้', [
				shift('a', 3, '08:00', '12:00', { date: '2026-12-27', end_date: '2026-12-27' })
			]),
			job('ร่าง', [shift('b', 3, '08:00', '12:00')], 'draft'),
			job('เต็ม', [shift('c', 1, '08:00', '12:00')], 'full')
		];
		expect(volunteerCard(shiftStaffing(jobs, []), TODAY, NOW).need).toBe(1);
	});

	it('lists short shifts by start time with the ended ones last', () => {
		const jobs = [
			job('บ่าย', [shift('a', 1, '13:00', '17:00')]),
			job('เช้า', [shift('b', 1, '06:00', '10:00')]),
			job('สาย', [shift('c', 1, '10:00', '14:00')])
		];
		const { gaps } = volunteerCard(shiftStaffing(jobs, []), TODAY, NOW);
		expect(gaps.map((g) => [g.jobTitle, g.ended])).toEqual([
			['สาย', false],
			['บ่าย', false],
			['เช้า', true]
		]);
	});
});
