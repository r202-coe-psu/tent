import { describe, expect, it } from 'vitest';
import { cancelledList, onShiftList } from './applicant-lists';

const NOW = Date.parse('2026-12-01T05:00:00.000Z');
const window = (start: string, end: string) => ({ start_ts: start, end_ts: end });

const app = (id: string, status: string, shiftId: string, extra: Record<string, unknown> = {}) =>
	({
		_id: id,
		job_id: 'job:1',
		status,
		volunteer_id: `volunteer:${id}`,
		shift_id: shiftId,
		selected_shift: { shift_id: shiftId, date: '2026-12-01' },
		...extra
	}) as never;
const asg = (id: string, volunteer: string, shiftId: string, extra: Record<string, unknown>) =>
	({
		_id: id,
		job_id: 'job:1',
		volunteer_id: volunteer,
		shift_id: shiftId,
		date: '2026-12-01',
		status: 'standby',
		...extra
	}) as never;

describe('onShiftList (#1520)', () => {
	it('puts approved applications and staff assignments in one list by what needs doing', () => {
		const items = onShiftList(
			{
				reviewed: [
					app('later', 'confirmed', 's2'),
					app('no', 'rejected', 's1'),
					app('lost', 'confirmed', 's9')
				],
				staff: [
					asg('staff-in', 'volunteer:x', 's1', {
						status: 'checked_in',
						check_in_at: '2026-12-01T01:00:00.000Z',
						duty_window: window('2026-12-01T01:00:00.000Z', '2026-12-01T09:00:00.000Z')
					})
				],
				assignments: [
					asg('a-later', 'volunteer:later', 's2', {
						duty_window: window('2026-12-03T01:00:00.000Z', '2026-12-03T09:00:00.000Z')
					})
				]
			},
			NOW
		);
		expect(items.map((i) => i.id)).toEqual(['staff-in', 'later', 'lost']);
		expect(items.map((i) => i.kind)).toEqual(['staff', 'application', 'application']);
	});
});

describe('cancelledList (#1520)', () => {
	it('lists rejected and cancelled applications with cancelled staff assignments, newest first', () => {
		const items = cancelledList({
			reviewed: [
				app('old', 'rejected', 's1', { reviewed_at: '2026-11-01T00:00:00.000Z' }),
				app('ok', 'confirmed', 's1'),
				app('new', 'cancelled', 's1', { reviewed_at: '2026-11-20T00:00:00.000Z' })
			],
			staff: [
				asg('staff-x', 'volunteer:x', 's1', {
					status: 'cancelled',
					created_at: '2026-11-10T00:00:00.000Z'
				})
			]
		});
		expect(items.map((i) => i.id)).toEqual(['new', 'staff-x', 'old']);
	});
});

describe('an approved application whose shift was taken back (#1520)', () => {
	it('leaves the on-shift list and shows as cancelled', () => {
		const rows = {
			reviewed: [app('gone', 'confirmed', 's1')],
			staff: [],
			assignments: [
				asg('a-gone', 'volunteer:gone', 's1', {
					status: 'cancelled',
					duty_window: window('2026-12-03T01:00:00.000Z', '2026-12-03T09:00:00.000Z')
				})
			]
		};
		expect(onShiftList(rows, NOW)).toEqual([]);
		expect(cancelledList(rows).map((i) => i.id)).toEqual(['gone']);
	});
});
