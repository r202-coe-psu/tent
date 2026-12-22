import { describe, expect, it } from 'vitest';
import {
	updateRequirementGroupConfiguration,
	type RequirementGroupConfiguration
} from './requirement-group-configuration';
import { DEFAULT_REQUIREMENT_GROUPS } from './requirement-group.fixture';

describe('requirement group configuration', () => {
	const baseline = DEFAULT_REQUIREMENT_GROUPS[0];
	const configuration: RequirementGroupConfiguration = {
		_id: 'requirement_group_configuration:central',
		type: 'requirement_group_configuration',
		schema_v: 1,
		baseline: [baseline],
		overrides: {}
	};
	it('rejects a collision between a baseline and a shelter override', () => {
		const group = {
			...baseline,
			_id: 'requirement_group:other',
			source: 'SHELTER_OVERRIDE' as const
		};
		expect(() => updateRequirementGroupConfiguration(configuration, group, 'SH001')).toThrow(/ซ้ำ/);
	});
	it('allows an override to replace its own baseline group', () => {
		const group = { ...baseline, source: 'SHELTER_OVERRIDE' as const };
		const next = updateRequirementGroupConfiguration(configuration, group, 'SH001');
		expect(next.baseline).toEqual([baseline]);
		expect(next.overrides.SH001).toEqual([group]);
	});
});
