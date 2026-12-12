import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
	authorizeSession,
	getRequirementGroupConfiguration,
	saveRequirementGroupConfiguration,
	setRequirementGroupConfigurationStatus
} = vi.hoisted(() => ({
	authorizeSession: vi.fn(),
	getRequirementGroupConfiguration: vi.fn(),
	saveRequirementGroupConfiguration: vi.fn(),
	setRequirementGroupConfigurationStatus: vi.fn()
}));

vi.mock('$lib/server/couch-admin', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/server/couch-admin')>()),
	authorizeSession
}));
vi.mock('$lib/features/sop-ratios/server/requirement-group-configuration.server', () => ({
	getRequirementGroupConfiguration,
	saveRequirementGroupConfiguration,
	setRequirementGroupConfigurationStatus
}));

import { GET, PUT } from './+server';
import { ServiceError } from '$lib/server/couch-admin';

const baseline = {
	_id: 'requirement_group:FOOD_ENERGY',
	type: 'requirement_group',
	schema_v: 2,
	name: 'พลังงาน',
	standard_uom: 'kcal',
	source: 'SPHERE_BASELINE'
};
const override = {
	...baseline,
	name: 'พลังงานเฉพาะศูนย์',
	source: 'SHELTER_OVERRIDE',
	shelter_code: 'SH001'
};
const otherOverride = {
	...baseline,
	name: 'พลังงานอีกศูนย์',
	source: 'SHELTER_OVERRIDE',
	shelter_code: 'SH002'
};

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

describe('requirement group central API', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		authorizeSession.mockResolvedValue({ name: 'sa', roles: ['system_admin'], isSA: true });
		getRequirementGroupConfiguration.mockResolvedValue({
			baseline: [baseline],
			overrides: { SH001: [override], SH002: [otherOverride] }
		});
		saveRequirementGroupConfiguration.mockResolvedValue(undefined);
		setRequirementGroupConfigurationStatus.mockResolvedValue(undefined);
	});

	it('returns only the baseline and requested shelter override', async () => {
		const response = await GET(
			event('GET', '/api/v1/sop-ratios/requirement-groups?shelterCode=SH001')
		);
		expect(await response.json()).toEqual({ groups: [override] });
	});

	it('does not expose baseline data to a shelter user without an explicit in-scope shelter', async () => {
		authorizeSession.mockResolvedValue({ name: 'ws', roles: ['shelter:SH001'], isSA: false });
		const response = await GET(event('GET', '/api/v1/sop-ratios/requirement-groups'));
		expect(response.status).toBe(403);
		expect(getRequirementGroupConfiguration).not.toHaveBeenCalled();
	});

	it('rejects a read for another shelter even when the caller has a valid session', async () => {
		authorizeSession.mockResolvedValue({ name: 'ws', roles: ['shelter:SH001'], isSA: false });
		const response = await GET(
			event('GET', '/api/v1/sop-ratios/requirement-groups?shelterCode=SH002')
		);
		expect(response.status).toBe(403);
		expect(getRequirementGroupConfiguration).not.toHaveBeenCalled();
	});

	it('rejects a cross-shelter write before touching central configuration', async () => {
		authorizeSession.mockResolvedValue({
			name: 'ws',
			roles: ['shelter:SH001', 'SH001:warehouse_staff'],
			isSA: false
		});
		const response = await PUT(
			event('PUT', '/api/v1/sop-ratios/requirement-groups', {
				id: 'requirement_group:FOOD_ENERGY',
				shelterCode: 'SH002',
				expectedGroup: null,
				input: { ...override, item_maps: [] }
			})
		);
		expect(response.status).toBe(403);
		expect(saveRequirementGroupConfiguration).not.toHaveBeenCalled();
	});

	it('rejects a stale edit when the group changed since the form opened', async () => {
		saveRequirementGroupConfiguration.mockImplementation(async (build) =>
			build({ baseline: [{ ...baseline, name: 'ชื่อที่แก้แล้ว' }], overrides: {} })
		);
		const response = await PUT(
			event('PUT', '/api/v1/sop-ratios/requirement-groups', {
				id: baseline._id,
				input: { ...baseline, item_maps: [] },
				expectedGroup: baseline
			})
		);
		expect(response.status).toBe(409);
	});

	it('fails closed with 503 when the central document is unavailable', async () => {
		getRequirementGroupConfiguration.mockRejectedValue(
			new ServiceError('DEPENDENCY_UNAVAILABLE', 'central down')
		);
		const response = await GET(
			event('GET', '/api/v1/sop-ratios/requirement-groups?shelterCode=SH001')
		);
		expect(response.status).toBe(503);
	});
});
