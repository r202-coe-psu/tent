import { adminRaw, ServiceError } from '$lib/server/couch-admin';
import {
	updateRequirementGroupConfiguration,
	type RequirementGroupConfiguration
} from '../domain/requirement-group-configuration';
import { now } from '$lib/db/model';
import {
	isRequirementGroup,
	normalizeRequirementGroup,
	requirementGroupInputSchema,
	type RequirementGroup
} from '../domain/requirement-group';

const PATH = '/central_ops/requirement_group_configuration%3Acentral';

/** Read one shared document so baseline and overrides always use the same revision. */
export async function getRequirementGroupConfiguration(): Promise<RequirementGroupConfiguration> {
	try {
		const result = await adminRaw(PATH, 'GET');
		if (result.status === 200 && result.data) {
			const config = result.data as Partial<RequirementGroupConfiguration>;
			if (
				config._id !== 'requirement_group_configuration:central' ||
				config.type !== 'requirement_group_configuration' ||
				config.schema_v !== 1 ||
				!Array.isArray(config.baseline) ||
				!config.overrides ||
				typeof config.overrides !== 'object' ||
				Array.isArray(config.overrides)
			)
				throw new Error('invalid central requirement group configuration');
			const normalizeGroups = (
				groups: unknown[],
				source: RequirementGroup['source'],
				shelterCode?: string
			) => {
				const ids = new Set<string>();
				return groups.map((group) => {
					if (
						!isRequirementGroup(group) ||
						!group._id.startsWith('requirement_group:') ||
						group._id.length <= 'requirement_group:'.length ||
						group._id.length > 255 ||
						group._id.includes('/') ||
						(group.schema_v !== 1 && group.schema_v !== 2) ||
						group.source !== source ||
						group.shelter_code !== shelterCode ||
						ids.has(group._id) ||
						!requirementGroupInputSchema.safeParse(group).success
					)
						throw new Error('invalid requirement group record');
					ids.add(group._id);
					return normalizeRequirementGroup(group);
				});
			};
			const overrides = Object.fromEntries(
				Object.entries(config.overrides).map(([code, groups]) => {
					if (!Array.isArray(groups) || !code)
						throw new Error('invalid shelter requirement group list');
					return [code, normalizeGroups(groups, 'SHELTER_OVERRIDE', code)];
				})
			);
			return {
				...config,
				baseline: normalizeGroups(config.baseline, 'SPHERE_BASELINE'),
				overrides
			} as RequirementGroupConfiguration;
		}
	} catch {
		// No fallback: a partial or cached configuration must never authorize a write.
	}
	throw new ServiceError('DEPENDENCY_UNAVAILABLE', 'ไม่สามารถอ่านการตั้งค่ากลุ่มเสบียงจากระบบกลาง');
}

/** Apply one change using the single central revision as the serialization point. */
export async function saveRequirementGroupConfiguration(
	group: RequirementGroup | ((current: RequirementGroupConfiguration) => RequirementGroup),
	shelterCode?: string
): Promise<RequirementGroup> {
	for (let attempt = 0; attempt < 3; attempt++) {
		const current = await getRequirementGroupConfiguration();
		let next: RequirementGroupConfiguration;
		let replacement: RequirementGroup;
		try {
			replacement = typeof group === 'function' ? group(current) : group;
			next = updateRequirementGroupConfiguration(current, replacement, shelterCode);
		} catch (error) {
			if (error instanceof ServiceError) throw error;
			throw new ServiceError(
				'CONFLICT',
				error instanceof Error ? error.message : 'กลุ่มเสบียงมีรายการสินค้าซ้ำ'
			);
		}
		let result: { status: number; data: unknown };
		try {
			result = await adminRaw(PATH, 'PUT', next);
		} catch {
			throw new ServiceError('DEPENDENCY_UNAVAILABLE', 'ไม่สามารถบันทึกกลุ่มเสบียงที่ระบบกลาง');
		}
		if (result.status === 409) continue;
		if (result.status < 200 || result.status >= 300) {
			throw new ServiceError('DEPENDENCY_UNAVAILABLE', 'ไม่สามารถบันทึกกลุ่มเสบียงที่ระบบกลาง');
		}
		return replacement;
	}
	throw new ServiceError('CONFLICT', 'มีการแก้ไขพร้อมกัน กรุณาลองใหม่');
}

/** Change only status against the latest revision, preserving concurrent field edits. */
export async function setRequirementGroupConfigurationStatus(
	id: string,
	status: 'active' | 'inactive',
	shelterCode: string | undefined,
	canEditBaseline: boolean,
	updatedBy: string
): Promise<{ before: RequirementGroup; after: RequirementGroup }> {
	for (let attempt = 0; attempt < 3; attempt++) {
		const current = await getRequirementGroupConfiguration();
		// The scope is explicit: a shelter code names only that shelter's override, never the baseline.
		const group = shelterCode
			? (current.overrides[shelterCode] ?? []).find((entry) => entry._id === id)
			: current.baseline.find((entry) => entry._id === id);
		if (!group) {
			if (shelterCode && current.baseline.some((entry) => entry._id === id)) {
				if (!canEditBaseline)
					throw new ServiceError('FORBIDDEN', 'เฉพาะผู้ดูแลระบบที่แก้กลุ่มเสบียงส่วนกลางได้');
				throw new ServiceError('VALIDATION', 'กลุ่มส่วนกลางต้องเปลี่ยนสถานะโดยไม่ระบุศูนย์');
			}
			throw new ServiceError('NOT_FOUND', 'ไม่พบกลุ่มความต้องการ');
		}
		if (group.source === 'SPHERE_BASELINE' && !canEditBaseline) {
			throw new ServiceError('FORBIDDEN', 'เฉพาะผู้ดูแลระบบที่แก้กลุ่มเสบียงส่วนกลางได้');
		}
		let next: RequirementGroupConfiguration;
		const after = { ...group, status, updated_at: now(), updated_by: updatedBy };
		try {
			next = updateRequirementGroupConfiguration(
				current,
				after,
				group.source === 'SHELTER_OVERRIDE' ? shelterCode : undefined
			);
		} catch (error) {
			throw new ServiceError(
				'CONFLICT',
				error instanceof Error ? error.message : 'กลุ่มเสบียงมีรายการสินค้าซ้ำ'
			);
		}
		let result: { status: number; data: unknown };
		try {
			result = await adminRaw(PATH, 'PUT', next);
		} catch {
			throw new ServiceError('DEPENDENCY_UNAVAILABLE', 'ไม่สามารถบันทึกกลุ่มเสบียงที่ระบบกลาง');
		}
		if (result.status === 409) continue;
		if (result.status < 200 || result.status >= 300) {
			throw new ServiceError('DEPENDENCY_UNAVAILABLE', 'ไม่สามารถบันทึกกลุ่มเสบียงที่ระบบกลาง');
		}
		return { before: group, after };
	}
	throw new ServiceError('CONFLICT', 'มีการแก้ไขพร้อมกัน กรุณาลองใหม่');
}
