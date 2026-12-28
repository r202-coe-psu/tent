import { describe, expect, it } from 'vitest';
import { shiftReadiness, upcomingShifts, upcomingWindowStart } from './shift-readiness';

describe('shiftReadiness (#1520)', () => {
	const v = (over: Record<string, unknown> = {}) =>
		({ status: 'active', checked_in: false, ...over }) as never;

	it('says on duty while checked in, available once verified, and why not otherwise', () => {
		expect(shiftReadiness(v({ checked_in: true }), 'verified')).toEqual({ kind: 'on_duty' });
		expect(shiftReadiness(v(), 'verified')).toEqual({ kind: 'available' });
		expect(shiftReadiness(v(), 'pending')).toMatchObject({
			kind: 'blocked',
			reason: 'ต้องให้เจ้าหน้าที่ตรวจบัตรประชาชนก่อน'
		});
		expect(shiftReadiness(v(), 'rejected').kind).toBe('blocked');
		expect(shiftReadiness(v({ status: 'inactive', checked_in: true }), 'verified')).toMatchObject({
			kind: 'blocked',
			reason: 'ปิดใช้งานอยู่ ต้องเปิดใช้งานก่อน'
		});
	});
});

describe('upcomingShifts (#1520)', () => {
	const NOW = Date.parse('2026-12-01T05:00:00.000Z');
	const a = (id: string, volunteer: string, status: string, start: string, end: string) =>
		({
			_id: id,
			volunteer_id: volunteer,
			status,
			duty_window: { start_ts: start, end_ts: end }
		}) as never;
	const rows = [
		a('later', 'v1', 'standby', '2026-12-03T01:00:00.000Z', '2026-12-03T09:00:00.000Z'),
		a('soon', 'v1', 'assigned', '2026-12-02T01:00:00.000Z', '2026-12-02T09:00:00.000Z'),
		a('past', 'v1', 'standby', '2026-11-29T01:00:00.000Z', '2026-11-29T09:00:00.000Z'),
		a('done', 'v1', 'completed', '2026-12-04T01:00:00.000Z', '2026-12-04T09:00:00.000Z'),
		a('other', 'v2', 'standby', '2026-12-02T00:00:00.000Z', '2026-12-02T09:00:00.000Z')
	];

	it('gives the earliest shift still to come and how many more', () => {
		const result = upcomingShifts(rows, 'v1', NOW);
		expect((result.next as { _id: string } | null)?._id).toBe('soon');
		expect(result.more).toBe(1);
	});

	it('has nothing for a volunteer without shifts to come', () => {
		expect(upcomingShifts(rows, 'v3', NOW)).toEqual({ next: null, more: 0 });
	});
});

describe('upcomingWindowStart (#1520)', () => {
	it('starts at the beginning of yesterday in Bangkok', () => {
		expect(upcomingWindowStart('2026-12-01')).toBe('2026-11-29T17:00:00.000Z');
	});
});
