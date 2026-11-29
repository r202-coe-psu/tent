import { beforeEach, describe, expect, it, vi } from 'vitest';

const serviceFetch = vi.hoisted(() => vi.fn());
vi.mock('$lib/api/service', () => ({ serviceFetch }));

import { RequirementGroupRemoteRepository } from './requirement-group.remote';

const group = {
	_id: 'requirement_group:FOOD_ENERGY',
	type: 'requirement_group',
	schema_v: 2,
	name: 'พลังงาน',
	standard_uom: 'kcal',
	source: 'SPHERE_BASELINE',
	item_maps: [{ item_id: 'item_master:rice', base_uom: 'kg', conversion_factor: 2.22222 }]
} as const;

describe('RequirementGroupRemoteRepository', () => {
	beforeEach(() => serviceFetch.mockReset());

	it('reads only the effective groups returned for the requested shelter', async () => {
		serviceFetch.mockResolvedValue({ groups: [group] });
		const result = await new RequirementGroupRemoteRepository().listAll('SH001');
		expect(serviceFetch).toHaveBeenCalledWith(
			'/api/v1/sop-ratios/requirement-groups?shelterCode=SH001'
		);
		expect(result[0]).toMatchObject({
			status: 'active',
			item_maps: [{ conversion_factor: '2.2222' }]
		});
	});

	it('writes group changes through the authenticated central API', async () => {
		serviceFetch.mockResolvedValue({ group: { ...group, status: 'active' } });
		const repo = new RequirementGroupRemoteRepository();
		await repo.save(
			'requirement_group:FOOD_ENERGY',
			{
				name: 'พลังงาน',
				standard_uom: 'kcal',
				status: 'active',
				source: 'SPHERE_BASELINE',
				item_maps: [{ item_id: 'item_master:rice', base_uom: 'kg', conversion_factor: '2' }]
			},
			{ shelterCode: undefined, expectedGroup: null }
		);
		expect(serviceFetch).toHaveBeenCalledWith(
			'/api/v1/sop-ratios/requirement-groups',
			expect.objectContaining({
				method: 'PUT',
				body: expect.stringContaining('requirement_group:FOOD_ENERGY')
			})
		);
	});

	it('sends status changes to central and does not write the legacy tenant DB', async () => {
		serviceFetch.mockResolvedValue({ ok: true });
		await new RequirementGroupRemoteRepository().delete('requirement_group:FOOD_ENERGY', 'SH001');
		expect(serviceFetch).toHaveBeenCalledWith(
			'/api/v1/sop-ratios/requirement-groups',
			expect.objectContaining({
				method: 'PATCH',
				body: expect.stringContaining('inactive')
			})
		);
	});
});
