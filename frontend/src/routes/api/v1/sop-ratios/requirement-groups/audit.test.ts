import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
	authorizeSession,
	saveRequirementGroupConfiguration,
	setRequirementGroupConfigurationStatus,
	recordAudit,
	recordAuditedWrite,
	now
} = vi.hoisted(() => ({
	authorizeSession: vi.fn(),
	saveRequirementGroupConfiguration: vi.fn(),
	setRequirementGroupConfigurationStatus: vi.fn(),
	recordAudit: vi.fn(),
	recordAuditedWrite: vi.fn(),
	now: vi.fn()
}));

vi.mock('$lib/server/couch-admin', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/server/couch-admin')>()),
	authorizeSession
}));
vi.mock('$lib/db/model', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/db/model')>()),
	now
}));
vi.mock('$lib/server/audit-log', () => ({ recordAudit, recordAuditedWrite }));
vi.mock('$lib/features/sop-ratios/server/requirement-group-configuration.server', () => ({
	getRequirementGroupConfiguration: vi.fn(),
	saveRequirementGroupConfiguration,
	setRequirementGroupConfigurationStatus
}));

import { PATCH, PUT } from './+server';
import { ServiceError } from '$lib/server/couch-admin';

/**
 * CR-260 (approved): `requirement_group` edits are audited. The groups moved to `central_ops`,
 * which the worker does not diff, so the BFF records the event once per applied write, and
 * FR-C19 says `occurred_at` is the `updated_at` of the document that was persisted (never the time
 * the audit event is written). The persisted timestamps below are all in the past on purpose:
 * a wall-clock value could never equal them.
 */
const PATH = '/api/v1/sop-ratios/requirement-groups';
const ID = 'requirement_group:FOOD_ENERGY';
const stamp = (n: number) => `2026-01-01T00:00:${String(n).padStart(2, '0')}.000Z`;
const item = { item_id: 'item_master:rice', base_uom: 'kg', conversion_factor: '1' };
const baseline = {
	_id: ID,
	type: 'requirement_group',
	schema_v: 2,
	name: 'พลังงาน',
	standard_uom: 'kcal',
	status: 'active',
	item_maps: [item],
	source: 'SPHERE_BASELINE',
	created_at: stamp(0),
	updated_at: stamp(0),
	created_by: 'sa'
};
const override = {
	...baseline,
	source: 'SHELTER_OVERRIDE',
	shelter_code: 'SH001',
	name: 'ของศูนย์'
};

const callers = {
	sa: { name: 'sa-user', roles: ['system_admin'], isSA: true },
	manager: { name: 'sm-user', roles: ['shelter:SH001', 'SH001:shelter_manager'], isSA: false },
	supply: { name: 'sc-user', roles: ['shelter:SH001', 'SH001:supply_coordinator'], isSA: false }
};

function event(method: string, body: unknown) {
	return {
		request: new Request(`http://localhost${PATH}`, {
			method,
			headers: { cookie: 'AuthSession=t', 'content-type': 'application/json' },
			body: JSON.stringify(body)
		}),
		url: new URL(`http://localhost${PATH}`)
	} as never;
}
const putBody = (input: object, extra: object = {}) => ({
	id: ID,
	expectedGroup: baseline,
	input: { ...input, item_maps: [item] },
	...extra
});

/** `save` runs the route's builder against each config in turn (one per attempt); the last wins. */
function saveAgainst(...configs: object[]) {
	saveRequirementGroupConfiguration.mockImplementation(async (build: (c: object) => object) => {
		let built: object | undefined;
		for (const config of configs) built = build(config);
		return built;
	});
}
const recorded = (index = 0) => recordAudit.mock.calls[index][0];

let tick = 0;
beforeEach(() => {
	vi.clearAllMocks();
	tick = 0;
	now.mockImplementation(() => stamp(++tick));
	authorizeSession.mockResolvedValue(callers.sa);
	recordAudit.mockResolvedValue(true);
	recordAuditedWrite.mockResolvedValue(true);
	setRequirementGroupConfigurationStatus.mockResolvedValue({
		before: baseline,
		after: { ...baseline, updated_at: stamp(9) }
	});
});

describe('audit of requirement-group writes', () => {
	it('R1/M1 create of a baseline group records one `create` event at the persisted time', async () => {
		saveAgainst({ baseline: [], overrides: {} });
		const res = await PUT(event('PUT', { ...putBody(baseline), expectedGroup: null }));
		expect(res.status).toBe(200);
		expect(recordAudit).toHaveBeenCalledTimes(1);
		expect(recorded()).toMatchObject({
			actor: 'sa-user',
			event: 'requirement_group.created',
			action: 'create',
			entity: { type: 'requirement_group', id: ID, label: null },
			shelterCode: null,
			occurredAt: stamp(1)
		});
		expect(recorded().changes).toBeUndefined();
	});

	it('R2/M2 create of an override records the shelter, the manager and the persisted time', async () => {
		authorizeSession.mockResolvedValue(callers.manager);
		saveAgainst({ baseline: [], overrides: {} });
		await PUT(
			event('PUT', { ...putBody(override, { shelterCode: 'SH001' }), expectedGroup: null })
		);
		expect(recorded()).toMatchObject({
			actor: 'sm-user',
			action: 'create',
			event: 'requirement_group.created',
			shelterCode: 'SH001',
			occurredAt: stamp(1)
		});
	});

	it('R3/M3 an update of a same-scope group records `update` with from/to at the persisted time', async () => {
		saveAgainst({ baseline: [baseline], overrides: {} });
		await PUT(event('PUT', putBody({ ...baseline, name: 'ชื่อใหม่' })));
		expect(recorded()).toMatchObject({
			action: 'update',
			event: 'requirement_group.updated',
			shelterCode: null,
			changes: [{ field: 'name', from: 'พลังงาน', to: 'ชื่อใหม่' }],
			occurredAt: stamp(1)
		});
	});

	it('R4/M4 a save that changes status is a `status_change`', async () => {
		saveAgainst({ baseline: [baseline], overrides: {} });
		await PUT(event('PUT', putBody({ ...baseline, status: 'inactive' })));
		expect(recorded()).toMatchObject({
			action: 'status_change',
			event: 'requirement_group.status_changed',
			changes: [{ field: 'status', from: 'active', to: 'inactive' }],
			occurredAt: stamp(1)
		});
	});

	it('R5 the first override of a shelter edited from a baseline row is a `create` for that shelter', async () => {
		authorizeSession.mockResolvedValue(callers.manager);
		saveAgainst({ baseline: [baseline], overrides: {} });
		await PUT(event('PUT', putBody({ ...override }, { shelterCode: 'SH001' })));
		expect(recorded()).toMatchObject({
			action: 'create',
			event: 'requirement_group.created',
			shelterCode: 'SH001'
		});
	});

	it('R5b an override with the same values as the baseline is still a `create`, and saving it again records nothing', async () => {
		authorizeSession.mockResolvedValue(callers.manager);
		saveAgainst({ baseline: [baseline], overrides: {} });
		await PUT(
			event('PUT', putBody({ ...baseline, source: 'SHELTER_OVERRIDE' }, { shelterCode: 'SH001' }))
		);
		expect(recorded()).toMatchObject({ action: 'create', shelterCode: 'SH001' });
		expect(recordAudit).toHaveBeenCalledTimes(1);
		const saved = { ...override, name: baseline.name, updated_at: stamp(1) };
		saveAgainst({ baseline: [baseline], overrides: { SH001: [saved] } });
		await PUT(event('PUT', putBody({ ...saved }, { shelterCode: 'SH001', expectedGroup: saved })));
		expect(recordAudit).toHaveBeenCalledTimes(1);
	});

	it('R6/R7/M5 deactivate and reactivate record `status_change` at the persisted time', async () => {
		const inactive = { ...baseline, status: 'inactive', updated_at: stamp(7) };
		setRequirementGroupConfigurationStatus.mockResolvedValueOnce({
			before: baseline,
			after: inactive
		});
		await PATCH(event('PATCH', { id: ID, status: 'inactive' }));
		expect(recorded(0)).toMatchObject({
			actor: 'sa-user',
			action: 'status_change',
			event: 'requirement_group.status_changed',
			entity: { type: 'requirement_group', id: ID, label: null },
			shelterCode: null,
			changes: [{ field: 'status', from: 'active', to: 'inactive' }],
			occurredAt: stamp(7)
		});
		setRequirementGroupConfigurationStatus.mockResolvedValueOnce({
			before: inactive,
			after: { ...baseline, updated_at: stamp(8) }
		});
		await PATCH(event('PATCH', { id: ID, status: 'active' }));
		expect(recorded(1)).toMatchObject({
			changes: [{ field: 'status', from: 'inactive', to: 'active' }],
			occurredAt: stamp(8)
		});
	});

	it('R8/M6 a status change on an override carries that shelter and its persisted time', async () => {
		authorizeSession.mockResolvedValue(callers.manager);
		setRequirementGroupConfigurationStatus.mockResolvedValueOnce({
			before: override,
			after: { ...override, status: 'inactive', updated_at: stamp(5) }
		});
		await PATCH(event('PATCH', { id: ID, status: 'inactive', shelterCode: 'SH001' }));
		expect(recorded()).toMatchObject({ shelterCode: 'SH001', occurredAt: stamp(5) });
	});

	it('R8b/M9 a no-op status request records nothing', async () => {
		setRequirementGroupConfigurationStatus.mockResolvedValueOnce({
			before: baseline,
			after: { ...baseline, updated_at: stamp(6) }
		});
		await PATCH(event('PATCH', { id: ID, status: 'active' }));
		expect(recordAudit).not.toHaveBeenCalled();
	});

	it.each([
		['forbidden', () => authorizeSession.mockResolvedValue(callers.supply), 403],
		[
			'conflict',
			() =>
				saveRequirementGroupConfiguration.mockRejectedValue(new ServiceError('CONFLICT', 'dup')),
			409
		],
		[
			'unavailable',
			() =>
				saveRequirementGroupConfiguration.mockRejectedValue(
					new ServiceError('DEPENDENCY_UNAVAILABLE', 'down')
				),
			503
		]
	])('R10 a %s write records no event', async (_name, arrange, status) => {
		arrange();
		const res = await PUT(event('PUT', putBody({ ...override }, { shelterCode: 'SH001' })));
		expect(res.status).toBe(status);
		expect(recordAudit).not.toHaveBeenCalled();
	});

	it('R10b an invalid body and a rejected status change record no event', async () => {
		expect((await PUT(event('PUT', { id: 'x', input: {} }))).status).toBe(422);
		setRequirementGroupConfigurationStatus.mockRejectedValueOnce(
			new ServiceError('FORBIDDEN', 'no')
		);
		expect((await PATCH(event('PATCH', { id: ID, status: 'inactive' }))).status).toBe(403);
		expect(recordAudit).not.toHaveBeenCalled();
	});

	it('R11/M7 three revision attempts record one event stamped by the attempt that was persisted', async () => {
		const current = { ...baseline, name: 'เวอร์ชันล่าสุด' };
		const config = { baseline: [current], overrides: {} };
		saveAgainst(config, config, config);
		await PUT(event('PUT', putBody({ ...baseline, name: 'ใหม่' }, { expectedGroup: current })));
		expect(now).toHaveBeenCalledTimes(3);
		expect(recordAudit).toHaveBeenCalledTimes(1);
		expect(recorded()).toMatchObject({
			changes: [{ field: 'name', from: 'เวอร์ชันล่าสุด', to: 'ใหม่' }],
			occurredAt: stamp(3)
		});
		expect(recorded().occurredAt).not.toBe(stamp(1));
	});

	it('R12 a failed audit write does not undo a successful save', async () => {
		recordAudit.mockResolvedValue(false);
		saveAgainst({ baseline: [baseline], overrides: {} });
		const res = await PUT(event('PUT', putBody({ ...baseline, name: 'ใหม่' })));
		expect(res.status).toBe(200);
	});

	it('M10 never goes through the shared recordAuditedWrite helper', async () => {
		saveAgainst({ baseline: [baseline], overrides: {} });
		await PUT(event('PUT', putBody({ ...baseline, name: 'ใหม่' })));
		await PATCH(event('PATCH', { id: ID, status: 'inactive' }));
		expect(recordAuditedWrite).not.toHaveBeenCalled();
	});
});
