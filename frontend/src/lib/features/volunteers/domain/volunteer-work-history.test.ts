import { describe, expect, it } from 'vitest';
import type { ShiftAssignment } from './shift-assignment.schema';
import {
	DEFAULT_WORK_FILTERS,
	daysBefore,
	filterWorkAssignments,
	nextShift,
	recentAttendance,
	workStats,
	workedHours
} from './volunteer-work-history';

const TODAY = '2026-12-18';

function shift(id: string, overrides: Partial<ShiftAssignment> = {}) {
	return {
		_id: id,
		job_id: 'job:1',
		date: TODAY,
		shift: 'morning',
		status: 'assigned',
		check_in_at: null,
		check_out_at: null,
		...overrides
	} as ShiftAssignment;
}

const rows = [
	shift('past-done', {
		date: '2026-12-10',
		status: 'completed',
		check_in_at: '2026-12-10T01:00:00.000Z',
		check_out_at: '2026-12-10T09:30:00.000Z'
	}),
	shift('past-missed', { date: '2026-12-12', status: 'no_show', job_id: 'job:2' }),
	shift('now', { status: 'checked_in', check_in_at: '2026-12-18T01:00:00.000Z' }),
	shift('next', { date: '2026-12-20', shift: 'night' })
];
const ids = (list: ShiftAssignment[]) => list.map((a) => a._id);

describe('filterWorkAssignments', () => {
	it('keeps everything by default, upcoming first', () => {
		expect(ids(filterWorkAssignments(rows, DEFAULT_WORK_FILTERS, TODAY))).toEqual([
			'now',
			'next',
			'past-missed',
			'past-done'
		]);
	});

	it.each([
		[{ view: 'upcoming' as const }, ['now', 'next']],
		[{ view: 'past' as const }, ['past-missed', 'past-done']],
		[{ status: 'no_show' as const }, ['past-missed']],
		[{ jobId: 'job:2' }, ['past-missed']],
		[{ kind: 'night' as const }, ['next']],
		[{ from: '2026-12-12', to: '2026-12-18' }, ['now', 'past-missed']]
	])('filters by %o', (patch, expected) => {
		expect(ids(filterWorkAssignments(rows, { ...DEFAULT_WORK_FILTERS, ...patch }, TODAY))).toEqual(
			expected
		);
	});
});

describe('attendance figures', () => {
	it('adds hours only where both ends are recorded', () => {
		expect(workedHours(rows[0])).toBe(8.5);
		expect(workedHours(rows[2])).toBeNull();
		expect(workStats(rows)).toEqual({ hours: 8.5, completed: 1, noShow: 1, rate: 50 });
	});

	it('gives no rate before any shift has ended', () => {
		expect(workStats([shift('next')]).rate).toBeNull();
	});

	it('looks back 30 days including today', () => {
		expect(daysBefore(TODAY, 29)).toBe('2026-11-19');
		const old = shift('old', { date: '2026-11-18', status: 'completed' });
		// The shift being worked has not ended, so it counts in neither number.
		expect(recentAttendance([...rows, old], TODAY)).toEqual({ attended: 1, due: 2 });
	});

	it('names the soonest shift still ahead, not the one being worked', () => {
		expect(nextShift(rows, TODAY)?._id).toBe('next');
		expect(nextShift([rows[0]], TODAY)).toBeNull();
	});
});
