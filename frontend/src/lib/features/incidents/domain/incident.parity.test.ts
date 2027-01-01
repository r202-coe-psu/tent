import { describe, expect, it } from 'vitest';
import { INCIDENT_CASES } from '$lib/testing/incident-cases';
import { incidentCreateSchema, nextIncidentNo, type ShelterIncident } from './incident';
import { applyIncidentAction, createIncident, type IncidentAction } from './incident.operations';
import { INCIDENT_TRANSITIONS, type IncidentActor } from './incident.policy';

/** The same cases run against the Python port: `packages/incident-fixtures/cases.json`. */
const { permissions, transitions, numbers, create, actions } = INCIDENT_CASES;

const actor = (name = 'inc_officer'): IncidentActor => ({
	name,
	roles: permissions.accounts.find((account) => account.name === name)!.roles,
	shelterCode: 'SH001'
});
const incident = (state: Partial<ShelterIncident> = {}): ShelterIncident => ({
	...createIncident(incidentCreateSchema.parse(create.base), actor(), 'INC-20260922-001'),
	...actions.base,
	...state
});
const asAction = ({ action, ...fields }: Record<string, unknown>) =>
	({ kind: action, ...fields }) as IncidentAction;

it('moves through the same statuses', () => expect(INCIDENT_TRANSITIONS).toEqual(transitions));

it.each(numbers)('$next follows $existing at $at', ({ existing, at, next }) => {
	expect(nextIncidentNo(existing, new Date(at))).toBe(next);
});

describe('create', () => {
	it.each(create.accepted)('stores $stored', ({ input, stored }) => {
		const data = incidentCreateSchema.parse({ ...create.base, ...input });
		expect(createIncident(data, actor(), 'INC-20260922-001')).toMatchObject(stored);
	});

	it.each(create.refused)('refuses $input', ({ input, message }) => {
		const { error } = incidentCreateSchema.safeParse({ ...create.base, ...input });
		expect(error?.issues[0].message).toBe(message);
	});
});

describe('actions', () => {
	it.each(actions.accepted)('$action', ({ by, state, action, entry, changes }) => {
		const before = incident(state);
		const after = applyIncidentAction(before, asAction(action), actor(by));
		expect(after).toEqual({
			...before,
			...changes,
			updated_at: after.timeline[0].timestamp,
			timeline: [{ timestamp: expect.any(String), actor_id: actor(by).name, ...entry }]
		});
	});

	it.each(actions.refused)('$action is refused: $message', ({ by, state, action, message }) => {
		expect(() => applyIncidentAction(incident(state), asAction(action), actor(by))).toThrow(
			expect.objectContaining({ name: 'IncidentRuleError', message })
		);
	});
});
