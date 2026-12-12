import { beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_REQUIREMENT_GROUPS } from '../domain/requirement-group.fixture';
import type { RequirementGroupConfiguration } from '../domain/requirement-group-configuration';

const store = vi.hoisted(() => ({ current: null as unknown, revision: 0 }));
vi.mock('$lib/server/couch-admin', () => ({
	ServiceError: class extends Error {
		constructor(
			readonly code: string,
			message: string
		) {
			super(message);
		}
	},
	adminRaw: async (_path: string, method: string, body?: unknown) => {
		if (method === 'GET') return { status: 200, data: structuredClone(store.current) };
		const next = body as RequirementGroupConfiguration;
		if (next._rev !== String(store.revision)) return { status: 409, data: null };
		store.revision++;
		store.current = { ...next, _rev: String(store.revision) };
		return { status: 201, data: null };
	}
}));
import {
	saveRequirementGroupConfiguration,
	setRequirementGroupConfigurationStatus
} from './requirement-group-configuration.server';

beforeEach(() => {
	store.revision = 1;
	store.current = {
		_id: 'requirement_group_configuration:central',
		_rev: '1',
		type: 'requirement_group_configuration',
		schema_v: 1,
		baseline: [],
		overrides: {}
	};
});

it('rechecks uniqueness after a concurrent revision conflict', async () => {
	const group = DEFAULT_REQUIREMENT_GROUPS[0];
	const results = await Promise.allSettled([
		saveRequirementGroupConfiguration({ ...group, _id: 'requirement_group:a' }),
		saveRequirementGroupConfiguration({ ...group, _id: 'requirement_group:b' }, 'SH001')
	]);
	expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
	expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
});

it('a shelter-scoped status change never falls back to the baseline group', async () => {
	const group = { ...DEFAULT_REQUIREMENT_GROUPS[0], _id: 'requirement_group:a' };
	await saveRequirementGroupConfiguration(group);
	await expect(
		setRequirementGroupConfigurationStatus(group._id, 'inactive', 'SH001', true, 'sa')
	).rejects.toMatchObject({ code: 'VALIDATION' });
	const stored = store.current as RequirementGroupConfiguration;
	expect(stored.baseline[0].status ?? 'active').toBe('active');
	expect(stored.overrides).toEqual({});
});
