import { describe, expect, it } from 'vitest';
import { sortAttendance, sortStaffAssignments } from './attendance-order';
import type { ShiftAssignment } from './shift-assignment.schema';

const NOW = Date.parse('2026-11-29T05:00:00Z');

function row(
	id: string,
	status: ShiftAssignment['status'],
	startIso: string,
	extra: Partial<Pick<ShiftAssignment, 'check_in_at' | 'check_out_at'>> = {}
) {
	return {
		id,
		status,
		duty_window: { start_ts: startIso, end_ts: '2026-12-31T00:00:00Z' },
		check_in_at: extra.check_in_at ?? null,
		check_out_at: extra.check_out_at ?? null
	};
}

describe('sortAttendance', () => {
	it('puts checked-in and checked-out rows above everyone still expected', () => {
		const rows = [
			row('expected-now', 'assigned', '2026-11-29T05:00:00Z'),
			row('out', 'completed', '2026-11-28T01:00:00Z', {
				check_in_at: '2026-11-28T01:00:00Z',
				check_out_at: '2026-11-28T09:00:00Z'
			}),
			row('in', 'checked_in', '2026-11-29T01:00:00Z', { check_in_at: '2026-11-29T01:05:00Z' })
		];
		expect(sortAttendance(rows, NOW).map((r) => r.id)).toEqual(['in', 'out', 'expected-now']);
	});

	it('orders each group by the shift starting closest to now, before or after', () => {
		const rows = [
			row('far-future', 'standby', '2026-11-29T20:00:00Z'),
			row('just-past', 'assigned', '2026-11-29T04:00:00Z'),
			row('soon', 'assigned', '2026-11-29T05:30:00Z'),
			row('long-past', 'assigned', '2026-11-28T20:00:00Z')
		];
		expect(sortAttendance(rows, NOW).map((r) => r.id)).toEqual([
			'soon',
			'just-past',
			'long-past',
			'far-future'
		]);
	});

	it('keeps no-shows and cancellations last', () => {
		const rows = [
			row('cancelled', 'cancelled', '2026-11-29T05:00:00Z'),
			row('no-show', 'no_show', '2026-11-29T05:00:00Z'),
			row('expected', 'assigned', '2026-11-30T05:00:00Z')
		];
		expect(sortAttendance(rows, NOW)[0].id).toBe('expected');
	});

	it('breaks a tie by the latest check-in or check-out', () => {
		const start = '2026-11-29T01:00:00Z';
		const rows = [
			row('earlier', 'checked_in', start, { check_in_at: '2026-11-29T01:00:00Z' }),
			row('later', 'completed', start, {
				check_in_at: '2026-11-29T01:00:00Z',
				check_out_at: '2026-11-29T04:00:00Z'
			})
		];
		expect(sortAttendance(rows, NOW).map((r) => r.id)).toEqual(['later', 'earlier']);
	});
});

describe('sortStaffAssignments (#1520)', () => {
	const NOW = Date.parse('2026-12-01T05:00:00.000Z');
	const at = (id: string, start: string, end: string, extra: Record<string, unknown> = {}) =>
		({
			id,
			status: 'standby',
			duty_window: { start_ts: start, end_ts: end },
			check_in_at: null,
			check_out_at: null,
			...extra
		}) as never;

	it('orders needs check-in, needs check-out, upcoming soonest, then past newest', () => {
		const rows = [
			at('later', '2026-12-03T01:00:00.000Z', '2026-12-03T09:00:00.000Z'),
			at('cancelled', '2026-11-28T01:00:00.000Z', '2026-11-28T09:00:00.000Z', {
				status: 'cancelled'
			}),
			at('out', '2026-11-30T01:00:00.000Z', '2026-11-30T09:00:00.000Z', {
				status: 'completed',
				check_in_at: '2026-11-30T01:00:00.000Z',
				check_out_at: '2026-11-30T09:00:00.000Z'
			}),
			at('missed', '2026-11-29T01:00:00.000Z', '2026-11-29T09:00:00.000Z'),
			at('soon', '2026-12-02T01:00:00.000Z', '2026-12-02T09:00:00.000Z'),
			at('due-in', '2026-12-01T02:00:00.000Z', '2026-12-01T10:00:00.000Z'),
			at('due-out', '2026-12-01T01:00:00.000Z', '2026-12-01T09:00:00.000Z', {
				status: 'checked_in',
				check_in_at: '2026-12-01T01:05:00.000Z'
			})
		];
		expect(sortStaffAssignments(rows, NOW).map((r: { id: string }) => r.id)).toEqual([
			'due-in',
			'due-out',
			'soon',
			'later',
			'out',
			'missed',
			'cancelled'
		]);
	});
});
