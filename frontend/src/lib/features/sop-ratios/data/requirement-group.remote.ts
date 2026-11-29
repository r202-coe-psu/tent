import { serviceFetch } from '$lib/api/service';
import {
	isRequirementGroup,
	normalizeRequirementGroup,
	requirementGroupInputSchema,
	type RequirementGroup,
	type RequirementGroupInput
} from '../domain/requirement-group';

const ENDPOINT = '/api/v1/sop-ratios/requirement-groups';

export class RequirementGroupRemoteRepository {
	async listAll(shelterCode?: string): Promise<RequirementGroup[]> {
		const query = shelterCode ? `?shelterCode=${encodeURIComponent(shelterCode)}` : '';
		const result = await serviceFetch<{ groups: unknown[] }>(`${ENDPOINT}${query}`);
		return result.groups.filter(isRequirementGroup).map(normalizeRequirementGroup);
	}

	async get(id: string, shelterCode?: string): Promise<RequirementGroup | null> {
		return (await this.listAll(shelterCode)).find((group) => group._id === id) ?? null;
	}

	async save(
		id: string,
		input: RequirementGroupInput,
		ctx: { shelterCode?: string; expectedGroup: RequirementGroup | null }
	): Promise<RequirementGroup> {
		const parsedInput = requirementGroupInputSchema.parse(input);
		const { group } = await serviceFetch<{ group: RequirementGroup }>(ENDPOINT, {
			method: 'PUT',
			body: JSON.stringify({
				id,
				input: parsedInput,
				shelterCode: ctx.shelterCode,
				expectedGroup: ctx.expectedGroup
			})
		});
		return normalizeRequirementGroup(group);
	}

	async delete(id: string, shelterCode?: string): Promise<void> {
		await this.setStatus(id, 'inactive', shelterCode);
	}

	async setStatus(
		id: string,
		status: 'active' | 'inactive',
		shelterCode?: string
	): Promise<RequirementGroup | null> {
		await serviceFetch<{ ok: true }>(ENDPOINT, {
			method: 'PATCH',
			body: JSON.stringify({ id, status, shelterCode })
		});
		return null;
	}
}

let instance: RequirementGroupRemoteRepository | null = null;
export function requirementGroupRepository(): RequirementGroupRemoteRepository {
	if (!instance) instance = new RequirementGroupRemoteRepository();
	return instance;
}
