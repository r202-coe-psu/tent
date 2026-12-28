import { describe, expect, it } from 'vitest';
import type { ShelterIncident } from '$lib/features/incidents';
import { incidentOverview } from './incidents';

const incident = (id: string, over: Partial<ShelterIncident> = {}) =>
	({
		_id: `shelter_incident:${id}`,
		title: id,
		location_detail: 'โซน A',
		category: 'dispute',
		severity: 'medium',
		current_status: 'reported',
		occurred_at: '2026-12-26T01:00:00.000Z',
		created_at: '2026-12-26T02:00:00.000Z',
		assigned_to: 'staff_a',
		...over
	}) as ShelterIncident;

describe('incidentOverview (CR-267 §11)', () => {
	it('counts the three statuses that are not over, and only those', () => {
		const { open, counts } = incidentOverview([
			incident('a'),
			incident('b'),
			incident('c', { current_status: 'action_in_progress' }),
			incident('d', { current_status: 'resolved' }),
			incident('e', { current_status: 'closed' }),
			incident('f', { current_status: 'cancelled' })
		]);
		expect(counts).toEqual({ reported: 2, action_in_progress: 1, resolved: 1 });
		expect(open).toBe(4);
	});

	it('lists the 4 most severe open cases, the newest first within one severity', () => {
		const { top } = incidentOverview([
			incident('low', { severity: 'low' }),
			incident('medium'),
			incident('high-old', { severity: 'high', occurred_at: '2026-12-25T01:00:00.000Z' }),
			incident('high-new', { severity: 'high' }),
			incident('critical', { severity: 'critical', current_status: 'resolved' }),
			incident('closed', { severity: 'critical', current_status: 'closed' })
		]);
		expect(top.map((row) => row.title)).toEqual(['critical', 'high-new', 'high-old', 'medium']);
	});

	it('names the owner, or shows the account name when the staff list has no such person', () => {
		const { top } = incidentOverview(
			[incident('a'), incident('b', { assigned_to: 'gone' })],
			[{ name: 'staff_a', display_name: 'วิชัย น.' }]
		);
		expect(top.map((row) => row.owner)).toEqual(['วิชัย น.', 'gone']);
	});

	it('counts the open time from when the record was created', () => {
		const [row] = incidentOverview([incident('a')]).top;
		expect(row.openedAt).toBe(Date.parse('2026-12-26T02:00:00.000Z'));
	});

	it('carries nothing about the reporter or the respondent', () => {
		const [row] = incidentOverview([incident('a', { reported_by: 'secret' })]).top;
		expect(Object.keys(row).sort()).toEqual(
			['id', 'openedAt', 'owner', 'place', 'severity', 'status', 'title'].sort()
		);
	});
});
