import { findActiveItemMapConflicts, type RequirementGroup } from './requirement-group';

/** The baseline and shelter overrides share one CouchDB revision. */
export interface RequirementGroupConfiguration {
	_id: 'requirement_group_configuration:central';
	_rev?: string;
	type: 'requirement_group_configuration';
	schema_v: 1;
	baseline: RequirementGroup[];
	overrides: Record<string, RequirementGroup[]>;
}

/** Replace one group and reject collisions in every affected effective configuration. */
export function updateRequirementGroupConfiguration(
	configuration: RequirementGroupConfiguration,
	group: RequirementGroup,
	shelterCode?: string
): RequirementGroupConfiguration {
	const replace = (groups: RequirementGroup[]) => [
		...groups.filter((existing) => existing._id !== group._id),
		group
	];
	const baseline = shelterCode ? configuration.baseline : replace(configuration.baseline);
	const overrides = shelterCode
		? {
				...configuration.overrides,
				[shelterCode]: replace(configuration.overrides[shelterCode] ?? [])
			}
		: configuration.overrides;
	const scopes: [string, RequirementGroup[]][] = [
		['ส่วนกลาง', baseline],
		...Object.entries(overrides).map(([code, local]): [string, RequirementGroup[]] => {
			const effective = new Map(baseline.map((entry) => [entry._id, entry]));
			for (const entry of local) effective.set(entry._id, entry);
			return [`ศูนย์ ${code}`, [...effective.values()]];
		})
	];
	for (const [scope, groups] of scopes) {
		for (const candidate of groups) {
			const conflict = findActiveItemMapConflicts(candidate, groups)[0];
			if (conflict)
				throw new Error(
					`สินค้า ${conflict.item_id} ซ้ำในกลุ่ม ${candidate.name} และ ${conflict.group_name} (${scope})`
				);
		}
	}
	return { ...configuration, baseline, overrides };
}
