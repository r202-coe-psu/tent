import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
	requirementGroupKeys,
	useSaveRequirementGroup,
	useSetRequirementGroupStatus
} from './requirement-group-queries';

const mockAuthStore = vi.hoisted(() => ({ user: { name: 'sa', roles: ['system_admin'] } }));
const mockRepository = vi.hoisted(() => ({
	save: vi.fn().mockResolvedValue({ ok: true }),
	setStatus: vi.fn().mockResolvedValue(null)
}));

vi.mock('$lib/stores/auth.svelte', () => ({ authStore: mockAuthStore }));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../data/requirement-group.remote', () => ({
	requirementGroupRepository: () => mockRepository
}));

const mockInvalidateQueries = vi.fn();
vi.mock('@tanstack/svelte-query', () => ({
	createQuery: (fn: () => unknown) => fn(),
	useQueryClient: () => ({ invalidateQueries: mockInvalidateQueries }),
	createMutation: (fn: () => Record<string, unknown>) => fn()
}));

type SaveOptions = {
	onSuccess: () => unknown;
	mutationFn: (variables: unknown) => Promise<unknown>;
};

const input = (source: 'SPHERE_BASELINE' | 'SHELTER_OVERRIDE') => ({
	name: 'candidate',
	standard_uom: 'gram',
	status: 'active' as const,
	source,
	item_maps: [{ item_id: 'item_master:egg', base_uom: 'g', conversion_factor: '1' }]
});

describe('requirement group queries', () => {
	beforeEach(() => {
		mockInvalidateQueries.mockReset();
		mockRepository.save.mockReset().mockResolvedValue({ ok: true });
		mockRepository.setStatus.mockReset().mockResolvedValue(null);
		mockAuthStore.user = { name: 'sa', roles: ['system_admin'] };
	});

	it('waits for the list refetch before the form closes', async () => {
		let refetched = false;
		mockInvalidateQueries.mockImplementation(async () => {
			await Promise.resolve();
			refetched = true;
		});
		const options = useSaveRequirementGroup() as unknown as SaveOptions;
		const result = options.onSuccess();

		expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: requirementGroupKeys.all });
		expect(result).toBeInstanceOf(Promise);
		await result;
		expect(refetched).toBe(true);
	});

	it('keeps a friendly system-admin guard before saving a baseline group', async () => {
		mockAuthStore.user = { name: 'staff', roles: [] };
		const options = useSaveRequirementGroup() as unknown as SaveOptions;
		await expect(
			options.mutationFn({ id: 'requirement_group:NEW', input: input('SPHERE_BASELINE') })
		).rejects.toThrow('ต้องเป็นผู้ดูแลระบบเพื่อแก้ไขกลุ่มความต้องการส่วนกลาง');
		expect(mockRepository.save).not.toHaveBeenCalled();
	});

	it('sends overrides to the central-backed repository with their shelter scope', async () => {
		mockAuthStore.user = { name: 'staff', roles: ['shelter:SH001', 'SH001:warehouse_staff'] };
		const options = useSaveRequirementGroup() as unknown as SaveOptions;
		await options.mutationFn({
			id: 'requirement_group:NEW',
			input: input('SHELTER_OVERRIDE'),
			shelterCode: 'SH001',
			expectedGroup: null
		});
		expect(mockRepository.save).toHaveBeenCalledWith(
			'requirement_group:NEW',
			input('SHELTER_OVERRIDE'),
			{ shelterCode: 'SH001', expectedGroup: null }
		);
	});

	it('delegates status changes to the server serialization point', async () => {
		const options = useSetRequirementGroupStatus() as unknown as {
			mutationFn: (variables: {
				id: string;
				status: 'active' | 'inactive';
				shelterCode?: string;
			}) => Promise<void>;
		};
		await options.mutationFn({ id: 'requirement_group:X', status: 'active', shelterCode: 'SH001' });
		expect(mockRepository.setStatus).toHaveBeenCalledWith('requirement_group:X', 'active', 'SH001');
	});
});
