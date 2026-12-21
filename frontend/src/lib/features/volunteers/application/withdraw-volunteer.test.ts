import { describe, expect, it, vi } from 'vitest';
import { DEACTIVATE_CHECK_OUT_REASON, withdrawFromUpcoming } from './withdraw-volunteer';

const NOW = Date.parse('2026-12-01T05:00:00.000Z');
const a = (id: string, status: string, start: string, end = start) =>
	({ _id: id, status, duty_window: { start_ts: start, end_ts: end } }) as never;

describe('withdrawFromUpcoming (#1520)', () => {
	it('takes back shifts not started yet and cancels pending applications only', async () => {
		const unassign = vi.fn<(id: string) => Promise<never>>(async () => ({}) as never);
		const cancel = vi.fn<(id: string, actor: string) => Promise<never>>(async () => ({}) as never);
		const checkOut = vi.fn(async () => ({}) as never);
		const result = await withdrawFromUpcoming('volunteer:1', 'admin', NOW, {
			assignments: {
				list: async () => [
					a('future', 'standby', '2026-12-02T01:00:00.000Z'),
					a('offer', 'assigned', '2026-12-03T01:00:00.000Z'),
					a('running', 'standby', '2026-12-01T01:00:00.000Z'),
					a('done', 'completed', '2026-11-20T01:00:00.000Z'),
					a('in', 'checked_in', '2026-12-01T01:00:00.000Z', '2026-12-01T09:00:00.000Z')
				],
				unassign,
				checkOut
			},
			applications: {
				list: async (filter) => {
					expect(filter).toEqual({ volunteerId: 'volunteer:1', status: 'pending_review' });
					return [{ _id: 'app1' }, { _id: 'app2' }] as never;
				},
				cancel
			}
		});
		expect(unassign.mock.calls.map((c) => c[0])).toEqual(['future', 'offer']);
		expect(cancel.mock.calls.map((c) => c[0])).toEqual(['app1', 'app2']);
		expect(checkOut).toHaveBeenCalledTimes(1);
		expect(result).toEqual({ shifts: 2, checkedOut: 1, applications: 2, failed: 0 });
	});

	it('checks out a running shift at the time the profile is closed (CR-272)', async () => {
		const checkOut = vi.fn(async () => ({}) as never);
		await withdrawFromUpcoming('volunteer:1', 'admin', NOW, {
			assignments: {
				list: async () => [
					a('in', 'checked_in', '2026-12-01T01:00:00.000Z', '2026-12-01T09:00:00.000Z')
				],
				unassign: vi.fn(),
				checkOut
			},
			applications: { list: async () => [], cancel: vi.fn() }
		});
		expect(checkOut).toHaveBeenCalledWith(
			'in',
			'admin',
			'manual_override',
			DEACTIVATE_CHECK_OUT_REASON,
			'2026-12-01T05:00:00.000Z'
		);
	});

	it('records the shift end when the shift is already over', async () => {
		const checkOut = vi.fn(async () => ({}) as never);
		await withdrawFromUpcoming('volunteer:1', 'admin', NOW, {
			assignments: {
				list: async () => [
					a('late', 'checked_in', '2026-11-30T20:00:00.000Z', '2026-12-01T02:00:00.000Z')
				],
				unassign: vi.fn(),
				checkOut
			},
			applications: { list: async () => [], cancel: vi.fn() }
		});
		expect(checkOut.mock.calls[0]).toContain('2026-12-01T02:00:00.000Z');
	});

	it('counts a check-out that fails and keeps going', async () => {
		const result = await withdrawFromUpcoming('volunteer:1', 'admin', NOW, {
			assignments: {
				list: async () => [
					a('in', 'checked_in', '2026-12-01T01:00:00.000Z', '2026-12-01T09:00:00.000Z'),
					a('x', 'standby', '2026-12-02T01:00:00.000Z')
				],
				unassign: vi.fn(async () => ({}) as never),
				checkOut: vi.fn(async () => {
					throw new Error('409');
				})
			},
			applications: { list: async () => [], cancel: vi.fn() }
		});
		expect(result).toEqual({ shifts: 1, checkedOut: 0, applications: 0, failed: 1 });
	});

	it('keeps going past one that fails and counts it', async () => {
		const result = await withdrawFromUpcoming('volunteer:1', 'admin', NOW, {
			assignments: {
				list: async () => [
					a('x', 'standby', '2026-12-02T01:00:00.000Z'),
					a('y', 'standby', '2026-12-03T01:00:00.000Z')
				],
				unassign: vi.fn(async (id: string) => {
					if (id === 'x') throw new Error('409');
					return {} as never;
				}),
				checkOut: vi.fn()
			},
			applications: { list: async () => [], cancel: vi.fn() }
		});
		expect(result).toEqual({ shifts: 1, checkedOut: 0, applications: 0, failed: 1 });
	});
});
