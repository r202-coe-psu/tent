import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
	authorizeSession,
	getRequirementGroupConfiguration,
	saveRequirementGroupConfiguration,
	setRequirementGroupConfigurationStatus,
	recordAudit
} = vi.hoisted(() => ({
	authorizeSession: vi.fn(),
	getRequirementGroupConfiguration: vi.fn(),
	saveRequirementGroupConfiguration: vi.fn(),
	setRequirementGroupConfigurationStatus: vi.fn(),
	recordAudit: vi.fn()
}));

vi.mock('$lib/server/couch-admin', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/server/couch-admin')>()),
	authorizeSession
}));
vi.mock('$lib/server/audit-log', () => ({ recordAudit }));
vi.mock('$lib/features/sop-ratios/server/requirement-group-configuration.server', () => ({
	getRequirementGroupConfiguration,
	saveRequirementGroupConfiguration,
	setRequirementGroupConfigurationStatus
}));

import { GET, PATCH, PUT } from './+server';
import { ServiceError } from '$lib/server/couch-admin';

/**
 * Authorization matrix of `/api/v1/sop-ratios/requirement-groups` per role x operation.
 * Approved contract: SA may change the baseline and any shelter override; shelter_manager and
 * warehouse_staff only their own shelter's override; supply_coordinator may not write (CR-235).
 * Read permission is characterised as it is today (any role scoped to the shelter), see OD-3.
 */
const ID = 'requirement_group:FOOD_ENERGY';
const group = {
	_id: ID,
	type: 'requirement_group',
	schema_v: 2,
	name: 'พลังงาน',
	standard_uom: 'kcal',
	item_maps: []
};

const callers = {
	sa: { name: 'sa', roles: ['system_admin'], isSA: true },
	manager: { name: 'sm', roles: ['shelter:SH001', 'SH001:shelter_manager'], isSA: false },
	warehouse: { name: 'ws', roles: ['shelter:SH001', 'SH001:warehouse_staff'], isSA: false },
	supply: { name: 'sc', roles: ['shelter:SH001', 'SH001:supply_coordinator'], isSA: false },
	kitchen: { name: 'ks', roles: ['shelter:SH001', 'SH001:kitchen_staff'], isSA: false },
	otherManager: { name: 'sm2', roles: ['shelter:SH002', 'SH002:shelter_manager'], isSA: false }
} as const;
type Role = keyof typeof callers;

function event(method: string, path: string, body?: unknown) {
	return {
		request: new Request(`http://localhost${path}`, {
			method,
			headers: { cookie: 'AuthSession=test', 'content-type': 'application/json' },
			...(body === undefined ? {} : { body: JSON.stringify(body) })
		}),
		url: new URL(`http://localhost${path}`)
	} as never;
}

const PATH = '/api/v1/sop-ratios/requirement-groups';
const putBaseline = () =>
	PUT(
		event('PUT', PATH, {
			id: ID,
			expectedGroup: null,
			input: { ...group, source: 'SPHERE_BASELINE' }
		})
	);
const putOverride = (shelterCode: string) =>
	PUT(
		event('PUT', PATH, {
			id: ID,
			shelterCode,
			expectedGroup: null,
			input: { ...group, source: 'SHELTER_OVERRIDE', shelter_code: shelterCode }
		})
	);
const patch = (shelterCode?: string) =>
	PATCH(event('PATCH', PATH, { id: ID, status: 'inactive', shelterCode }));
const get = (shelterCode?: string) =>
	GET(event('GET', shelterCode ? `${PATH}?shelterCode=${shelterCode}` : PATH));

beforeEach(() => {
	vi.clearAllMocks();
	authorizeSession.mockResolvedValue(callers.sa);
	getRequirementGroupConfiguration.mockResolvedValue({ baseline: [], overrides: {} });
	saveRequirementGroupConfiguration.mockResolvedValue(group);
	setRequirementGroupConfigurationStatus.mockResolvedValue({ before: group, after: group });
	recordAudit.mockResolvedValue(true);
});

function as(role: Role) {
	authorizeSession.mockResolvedValue(callers[role]);
}

describe('write authorization per role and operation', () => {
	// Callers are scoped to SH001. Columns: own-shelter override PUT, other-shelter (SH002)
	// override PUT, baseline PUT, own-shelter PATCH, other-shelter PATCH.
	const matrix: [Role, number, number, number, number, number][] = [
		['sa', 200, 200, 200, 200, 200],
		['manager', 200, 403, 403, 200, 403],
		['warehouse', 200, 403, 403, 200, 403],
		['supply', 403, 403, 403, 403, 403],
		['kitchen', 403, 403, 403, 403, 403]
	];

	it.each(matrix)(
		'%s: own PUT %i, other PUT %i, baseline PUT %i, own PATCH %i, other PATCH %i',
		async (role, ownPut, otherPut, basePut, ownPatch, otherPatch) => {
			as(role);
			expect((await putOverride('SH001')).status).toBe(ownPut);
			expect((await putOverride('SH002')).status).toBe(otherPut);
			expect((await putBaseline()).status).toBe(basePut);
			expect((await patch('SH001')).status).toBe(ownPatch);
			expect((await patch('SH002')).status).toBe(otherPatch);
		}
	);

	it('never reaches central configuration for a forbidden write', async () => {
		as('supply');
		await putOverride('SH001');
		await putBaseline();
		await patch('SH001');
		expect(saveRequirementGroupConfiguration).not.toHaveBeenCalled();
		expect(setRequirementGroupConfigurationStatus).not.toHaveBeenCalled();
	});

	it('a manager of another shelter cannot write this shelter', async () => {
		as('otherManager');
		expect((await putOverride('SH001')).status).toBe(403);
		expect((await patch('SH001')).status).toBe(403);
		expect((await putOverride('SH002')).status).toBe(200);
	});

	it('rejects every operation without a session', async () => {
		authorizeSession.mockRejectedValue(new ServiceError('UNAUTHENTICATED', 'no session'));
		expect((await get('SH001')).status).toBe(401);
		expect((await putBaseline()).status).toBe(401);
		expect((await putOverride('SH001')).status).toBe(401);
		expect((await patch('SH001')).status).toBe(401);
	});
});

describe('read authorization (existing behaviour, OD-3)', () => {
	it.each(['sa', 'manager', 'warehouse', 'supply', 'kitchen'] as Role[])(
		'%s reads the effective groups of its own shelter',
		async (role) => {
			as(role);
			expect((await get('SH001')).status).toBe(200);
		}
	);

	it.each(['manager', 'warehouse', 'supply', 'kitchen'] as Role[])(
		'%s cannot read another shelter or the baseline without a shelter',
		async (role) => {
			as(role);
			expect((await get('SH002')).status).toBe(403);
			expect((await get()).status).toBe(403);
		}
	);

	it('SA may read the baseline without a shelter', async () => {
		expect((await get()).status).toBe(200);
	});
});

describe('input validation before touching central configuration', () => {
	const dupItems = [
		{ item_id: 'item_master:rice', base_uom: 'kg', conversion_factor: '1', share_percent: '50' },
		{ item_id: 'item_master:rice', base_uom: 'kg', conversion_factor: '1', share_percent: '50' }
	];

	it('rejects the same item twice inside one group with 422', async () => {
		const response = await PUT(
			event('PUT', PATH, {
				id: ID,
				expectedGroup: null,
				input: { ...group, item_maps: dupItems, source: 'SPHERE_BASELINE' }
			})
		);
		expect(response.status).toBe(422);
		expect(saveRequirementGroupConfiguration).not.toHaveBeenCalled();
	});

	it.each(['', 'FOOD_ENERGY', 'requirement_group:', 'requirement_group:a/b'])(
		'rejects the malformed group id %j with 422',
		async (id) => {
			const response = await PATCH(event('PATCH', PATH, { id, status: 'inactive' }));
			expect(response.status).toBe(422);
			expect(setRequirementGroupConfigurationStatus).not.toHaveBeenCalled();
		}
	);

	it('rejects an unknown status with 422', async () => {
		const response = await PATCH(event('PATCH', PATH, { id: ID, status: 'deleted' }));
		expect(response.status).toBe(422);
	});

	it('maps a duplicate-item conflict from central configuration to 409', async () => {
		saveRequirementGroupConfiguration.mockRejectedValue(new ServiceError('CONFLICT', 'สินค้าซ้ำ'));
		const response = await putBaseline();
		expect(response.status).toBe(409);
	});
});
