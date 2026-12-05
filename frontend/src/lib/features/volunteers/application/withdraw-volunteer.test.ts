import { describe, expect, it, vi } from 'vitest';
import { withdrawFromUpcoming } from './withdraw-volunteer';

const NOW = Date.parse('2026-12-01T05:00:00.000Z');
const a = (id: string, status: string, start: string) =>
	({ _id: id, status, duty_window: { start_ts: start, end_ts: start } }) as never;

describe('withdrawFromUpcoming (#1520)', () => {
	it('takes back shifts not started yet and cancels pending applications only', async () => {
		const unassign = vi.fn<(id: string) => Promise<never>>(async () => ({}) as never);
		const cancel = vi.fn<(id: string, actor: string) => Promise<never>>(async () => ({}) as never);
		const result = await withdrawFromUpcoming('volunteer:1', 'admin', NOW, {
			assignments: {
				list: async () => [
					a('future', 'standby', '2026-12-02T01:00:00.000Z'),
					a('offer', 'assigned', '2026-12-03T01:00:00.000Z'),
					a('running', 'standby', '2026-12-01T01:00:00.000Z'),
					a('done', 'completed', '2026-11-20T01:00:00.000Z'),
					a('in', 'checked_in', '2026-12-02T01:00:00.000Z')
				],
				unassign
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
		expect(result).toEqual({ shifts: 2, applications: 2, failed: 0 });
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
				})
			},
			applications: { list: async () => [], cancel: vi.fn() }
		});
		expect(result).toEqual({ shifts: 1, applications: 0, failed: 1 });
	});
});
