import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RequirementGroup } from '../domain/requirement-group';
import type { RequirementGroupConfiguration } from '../domain/requirement-group-configuration';

/**
 * Server-side integrity of the central requirement-group document (draft CR + decision sync
 * #1282, schema.md §4.7): an item is in at most one active group of every effective shelter
 * configuration; inactive groups do not count; shelters may differ; failed writes change nothing.
 * `central_ops` has no VDU, so these rules are enforced only by this server code.
 */
const store = vi.hoisted(() => ({
	current: null as unknown,
	revision: 0,
	puts: 0,
	failNextPut: false,
	tick: 0
}));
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
		if (store.failNextPut) {
			store.failNextPut = false;
			return { status: 409, data: null };
		}
		const next = body as RequirementGroupConfiguration;
		if (next._rev !== String(store.revision)) return { status: 409, data: null };
		store.puts++;
		store.revision++;
		store.current = { ...next, _rev: String(store.revision) };
		return { status: 201, data: null };
	}
}));
// every call to now() yields a new, past, increasing timestamp so attempts can be told apart
vi.mock('$lib/db/model', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/db/model')>()),
	now: () => `2026-01-01T00:00:${String(++store.tick).padStart(2, '0')}.000Z`
}));
import {
	getRequirementGroupConfiguration,
	saveRequirementGroupConfiguration,
	setRequirementGroupConfigurationStatus
} from './requirement-group-configuration.server';

function group(
	key: string,
	items: string[],
	extra: Partial<RequirementGroup> = {}
): RequirementGroup {
	return {
		_id: `requirement_group:${key}`,
		type: 'requirement_group',
		schema_v: 2,
		name: `กลุ่ม ${key}`,
		standard_uom: 'kcal',
		status: 'active',
		item_maps: items.map((item) => ({
			item_id: `item_master:${item}`,
			base_uom: 'kg',
			conversion_factor: '1',
			share_percent: '100'
		})),
		source: 'SPHERE_BASELINE',
		created_at: '2026-07-16T00:00:00.000Z',
		updated_at: '2026-07-16T00:00:00.000Z',
		created_by: 'system',
		...extra
	} as RequirementGroup;
}
const override = (key: string, items: string[], shelter: string, extra = {}) =>
	group(key, items, { source: 'SHELTER_OVERRIDE', shelter_code: shelter, ...extra });

function seed(
	baseline: RequirementGroup[],
	overrides: Record<string, RequirementGroup[]> = {}
): void {
	store.revision = 1;
	store.puts = 0;
	store.failNextPut = false;
	store.tick = 0;
	store.current = {
		_id: 'requirement_group_configuration:central',
		_rev: '1',
		type: 'requirement_group_configuration',
		schema_v: 1,
		baseline,
		overrides
	};
}
const snapshot = () => JSON.stringify(store.current);

beforeEach(() => seed([group('A', ['rice']), group('B', ['egg'])]));

describe('duplicate validation on create', () => {
	it('rejects an item already active in another baseline group and writes nothing', async () => {
		const before = snapshot();
		await expect(saveRequirementGroupConfiguration(group('C', ['egg']))).rejects.toMatchObject({
			code: 'CONFLICT'
		});
		expect(snapshot()).toBe(before);
		expect(store.puts).toBe(0);
	});

	it('allows the item when the other group is inactive', async () => {
		seed([group('A', ['rice']), group('B', ['egg'], { status: 'inactive' })]);
		await saveRequirementGroupConfiguration(group('C', ['egg']));
		const config = await getRequirementGroupConfiguration();
		expect(config.baseline.map((entry) => entry._id)).toContain('requirement_group:C');
	});

	it('rejects a shelter override that takes an item active in the baseline', async () => {
		await expect(
			saveRequirementGroupConfiguration(override('C', ['rice'], 'SH001'), 'SH001')
		).rejects.toMatchObject({ code: 'CONFLICT' });
		expect(store.puts).toBe(0);
	});

	it('lets two shelters hold the same item in different groups', async () => {
		await saveRequirementGroupConfiguration(override('C', ['milk'], 'SH001'), 'SH001');
		await saveRequirementGroupConfiguration(override('D', ['milk'], 'SH002'), 'SH002');
		const config = await getRequirementGroupConfiguration();
		expect(Object.keys(config.overrides).sort()).toEqual(['SH001', 'SH002']);
	});

	it('rejects the same item in two groups of one shelter', async () => {
		await saveRequirementGroupConfiguration(override('C', ['milk'], 'SH001'), 'SH001');
		await expect(
			saveRequirementGroupConfiguration(override('D', ['milk'], 'SH001'), 'SH001')
		).rejects.toMatchObject({ code: 'CONFLICT' });
	});
});

describe('duplicate validation on update', () => {
	it('excludes the group itself: keeping its own items and renaming is allowed', async () => {
		await saveRequirementGroupConfiguration({ ...group('A', ['rice']), name: 'ชื่อใหม่' });
		const config = await getRequirementGroupConfiguration();
		expect(config.baseline.find((entry) => entry._id === 'requirement_group:A')?.name).toBe(
			'ชื่อใหม่'
		);
	});

	it('rejects adding an item that another active group holds', async () => {
		const before = snapshot();
		await expect(
			saveRequirementGroupConfiguration(group('A', ['rice', 'egg']))
		).rejects.toMatchObject({ code: 'CONFLICT' });
		expect(snapshot()).toBe(before);
	});

	it('rejects a baseline change that collides with a shelter override', async () => {
		seed([group('A', ['rice'])], { SH001: [override('C', ['milk'], 'SH001')] });
		await expect(
			saveRequirementGroupConfiguration(group('A', ['rice', 'milk']))
		).rejects.toMatchObject({ code: 'CONFLICT' });
	});

	it('rejects a baseline change that collides in only one of several shelters', async () => {
		seed([group('A', ['rice'])], {
			SH001: [override('C', ['salt'], 'SH001')],
			SH002: [override('D', ['milk'], 'SH002')]
		});
		await expect(
			saveRequirementGroupConfiguration(group('A', ['rice', 'milk']))
		).rejects.toMatchObject({ code: 'CONFLICT' });
		await expect(
			saveRequirementGroupConfiguration(group('A', ['rice', 'sugar']))
		).resolves.toBeDefined();
	});
});

describe('status changes', () => {
	it('rejects reactivating a group whose items are now held by an active group', async () => {
		seed([group('A', ['rice']), group('B', ['rice'], { status: 'inactive' })]);
		const before = snapshot();
		await expect(
			setRequirementGroupConfigurationStatus('requirement_group:B', 'active', undefined, true, 'sa')
		).rejects.toMatchObject({ code: 'CONFLICT' });
		expect(snapshot()).toBe(before);
	});

	it('returns the group before and after the change, for the audit event', async () => {
		const { before, after } = await setRequirementGroupConfigurationStatus(
			'requirement_group:A',
			'inactive',
			undefined,
			true,
			'sa'
		);
		expect([before.status, after.status]).toEqual(['active', 'inactive']);
		expect(after.updated_by).toBe('sa');
		expect(before.name).toBe(after.name);
	});

	it('M8 after a revision conflict the returned group carries the timestamp of the attempt that was persisted', async () => {
		store.failNextPut = true;
		const { after } = await setRequirementGroupConfigurationStatus(
			'requirement_group:A',
			'inactive',
			undefined,
			true,
			'sa'
		);
		expect(store.tick).toBe(2); // one timestamp per attempt
		expect(after.updated_at).toBe('2026-01-01T00:00:02.000Z');
		const persisted = (await getRequirementGroupConfiguration()).baseline.find(
			(group) => group._id === 'requirement_group:A'
		);
		expect(persisted?.updated_at).toBe(after.updated_at);
	});

	it('deactivating a group never conflicts', async () => {
		await setRequirementGroupConfigurationStatus(
			'requirement_group:A',
			'inactive',
			undefined,
			true,
			'sa'
		);
		const config = await getRequirementGroupConfiguration();
		expect(config.baseline.find((entry) => entry._id === 'requirement_group:A')?.status).toBe(
			'inactive'
		);
	});

	it('keeps 403 for a non-SA who deactivates a baseline group (OD-4)', async () => {
		const before = snapshot();
		await expect(
			setRequirementGroupConfigurationStatus(
				'requirement_group:A',
				'inactive',
				'SH001',
				false,
				'sm'
			)
		).rejects.toMatchObject({ code: 'FORBIDDEN' });
		expect(snapshot()).toBe(before);
	});

	it('reports NOT_FOUND for an unknown group', async () => {
		await expect(
			setRequirementGroupConfigurationStatus(
				'requirement_group:missing',
				'inactive',
				undefined,
				true,
				'sa'
			)
		).rejects.toMatchObject({ code: 'NOT_FOUND' });
	});
});

describe('concurrency and atomicity', () => {
	it('lets exactly one of two concurrent creates that claim the same item win', async () => {
		const results = await Promise.allSettled([
			saveRequirementGroupConfiguration(group('C', ['milk'])),
			saveRequirementGroupConfiguration(group('D', ['milk']))
		]);
		expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
		const config = await getRequirementGroupConfiguration();
		const holders = config.baseline.filter((entry) =>
			entry.item_maps?.some((map) => map.item_id === 'item_master:milk')
		);
		expect(holders).toHaveLength(1);
	});

	it('lets a concurrent baseline and shelter-override claim only one succeed', async () => {
		const results = await Promise.allSettled([
			saveRequirementGroupConfiguration(group('C', ['milk'])),
			saveRequirementGroupConfiguration(override('D', ['milk'], 'SH001'), 'SH001')
		]);
		expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
	});

	it('lets two unrelated concurrent writes both succeed after the revision retry', async () => {
		const results = await Promise.allSettled([
			saveRequirementGroupConfiguration(group('C', ['milk'])),
			saveRequirementGroupConfiguration(group('D', ['salt']))
		]);
		expect(results.every((result) => result.status === 'fulfilled')).toBe(true);
		expect((await getRequirementGroupConfiguration()).baseline).toHaveLength(4);
	});

	it('leaves other groups untouched when one write is rejected', async () => {
		const before = (await getRequirementGroupConfiguration()).baseline.map((entry) => entry._id);
		await expect(saveRequirementGroupConfiguration(group('C', ['egg']))).rejects.toBeDefined();
		const after = (await getRequirementGroupConfiguration()).baseline.map((entry) => entry._id);
		expect(after).toEqual(before);
	});
});
