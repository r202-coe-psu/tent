import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { IncidentCreateInput, IncidentStatus, ShelterIncident } from '$lib/features/incidents';

/** `status` to `cancelled` has a rule of its own, so the permission table names it apart. */
export type PermissionAction = 'note' | 'status' | 'cancel' | 'reassign' | 'identify';

/** An action as `POST /api/v1/incidents/{id}/actions` takes it. */
export type ActionBody = { action: 'status' | 'reassign' | 'note' | 'identify'; note: string } & {
	[field: string]: unknown;
};

interface ActionCase {
	by?: string;
	state?: Partial<ShelterIncident>;
	action: ActionBody;
}

interface IncidentCases {
	permissions: {
		accounts: {
			name: string;
			roles: string[];
			read: boolean;
			create: boolean;
			own: PermissionAction[];
			other: PermissionAction[];
		}[];
	};
	transitions: Record<IncidentStatus, IncidentStatus[]>;
	numbers: { existing: string[]; at: string; next: string }[];
	create: {
		base: IncidentCreateInput;
		accepted: { input: Partial<IncidentCreateInput>; stored: Partial<ShelterIncident> }[];
		refused: { input: Record<string, unknown>; message: string }[];
	};
	actions: {
		base: Partial<ShelterIncident>;
		accepted: (ActionCase & {
			entry: Record<string, unknown>;
			changes: Partial<ShelterIncident>;
		})[];
		refused: (ActionCase & { message: string })[];
	};
}

/** `{ repeat, times }` stands for a long text. */
function expand(_key: string, value: unknown): unknown {
	const { repeat, times } = (value ?? {}) as { repeat?: string; times?: number };
	return typeof repeat === 'string' && times ? repeat.repeat(times) : value;
}

/** The rules of an incident as cases, asserted in Python too (`backend/tests/test_incidents.py`). */
export const INCIDENT_CASES = JSON.parse(
	readFileSync(resolve(process.cwd(), '..', 'packages/incident-fixtures/cases.json'), 'utf8'),
	expand
) as IncidentCases;
