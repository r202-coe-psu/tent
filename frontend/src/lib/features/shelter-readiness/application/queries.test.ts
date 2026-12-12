// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createNewAssessmentDoc } from '../domain/readiness.utils';

const { repo, queryClient, toast } = vi.hoisted(() => ({
	repo: {
		listAssessments: vi.fn(),
		saveDraft: vi.fn(),
		submitVerdict: vi.fn()
	},
	queryClient: { invalidateQueries: vi.fn() },
	toast: { success: vi.fn(), error: vi.fn() }
}));

vi.mock('../data/shelter-readiness.repository', () => ({
	getShelterReadinessRepository: () => repo
}));

vi.mock('svelte-sonner', () => ({ toast }));

vi.mock('@tanstack/svelte-query', () => ({
	createQuery: (fn: () => unknown) => fn(),
	createMutation: (fn: () => unknown) => fn(),
	useQueryClient: () => queryClient
}));

import {
	readinessKeys,
	useReadinessAssessments,
	useSaveReadinessDraft,
	useSubmitReadinessVerdict
} from './queries';

type QueryDef = { queryKey: unknown; queryFn: () => Promise<unknown>; enabled: boolean };
type MutationDef<V, R> = {
	mutationFn: (v: V) => Promise<R>;
	onSuccess: (data: R) => void;
	onError: (err: Error) => void;
};

const doc = createNewAssessmentDoc({
	shelterCode: 'SH001',
	tier: 'community',
	header: {
		shelter_name: 'ศูนย์ทดสอบ',
		operating_agency: '',
		max_capacity: 10,
		phone_contact: '',
		building_type: '',
		location_address: '',
		assessor_name: 'staff',
		assessed_date: '2026-01-01'
	},
	createdBy: 'staff'
});

beforeEach(() => vi.clearAllMocks());

describe('readinessKeys', () => {
	it('scopes the list per shelter under the feature root', () => {
		expect(readinessKeys.list('SH001')).toEqual(['shelter-readiness', 'list', 'SH001']);
		expect(readinessKeys.list('SH001').slice(0, 1)).toEqual(readinessKeys.all);
	});
});

describe('useReadinessAssessments', () => {
	it('keys by the current shelter code and lists through the repository', async () => {
		repo.listAssessments.mockResolvedValue([doc]);
		const def = useReadinessAssessments(() => 'SH001') as unknown as QueryDef;

		expect(def.queryKey).toEqual(readinessKeys.list('SH001'));
		expect(def.enabled).toBe(true);
		await expect(def.queryFn()).resolves.toEqual([doc]);
		expect(repo.listAssessments).toHaveBeenCalledWith('SH001');
	});

	it('stays disabled while no shelter code is known', () => {
		const def = useReadinessAssessments(() => '') as unknown as QueryDef;
		expect(def.enabled).toBe(false);
	});
});

describe('useSaveReadinessDraft', () => {
	it('saves through the repository, then refreshes that shelter list and toasts', async () => {
		repo.saveDraft.mockResolvedValue(doc);
		const def = useSaveReadinessDraft() as unknown as MutationDef<typeof doc, typeof doc>;

		await expect(def.mutationFn(doc)).resolves.toBe(doc);
		expect(repo.saveDraft).toHaveBeenCalledWith(doc);

		def.onSuccess(doc);
		expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
			queryKey: readinessKeys.list('SH001')
		});
		expect(toast.success).toHaveBeenCalledWith('บันทึกแบบร่างเรียบร้อยแล้ว');
	});

	it('toasts the failure reason', () => {
		const def = useSaveReadinessDraft() as unknown as MutationDef<typeof doc, typeof doc>;
		def.onError(new Error('conflict'));
		expect(toast.error).toHaveBeenCalledWith('ไม่สามารถบันทึกแบบร่างได้: conflict');
		expect(queryClient.invalidateQueries).not.toHaveBeenCalled();
	});
});

describe('useSubmitReadinessVerdict', () => {
	const input = {
		doc,
		verdict: 'ready' as never,
		justificationNote: 'ok',
		submittedBy: 'staff'
	};

	it('submits through the repository, then refreshes that shelter list and toasts', async () => {
		repo.submitVerdict.mockResolvedValue(doc);
		const def = useSubmitReadinessVerdict() as unknown as MutationDef<typeof input, typeof doc>;

		await expect(def.mutationFn(input)).resolves.toBe(doc);
		expect(repo.submitVerdict).toHaveBeenCalledWith(input);

		def.onSuccess(doc);
		expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
			queryKey: readinessKeys.list('SH001')
		});
		expect(toast.success).toHaveBeenCalledWith('ยืนยันและบันทึกผลการประเมินความพร้อมสำเร็จ');
	});

	it('toasts the failure reason', () => {
		const def = useSubmitReadinessVerdict() as unknown as MutationDef<typeof input, typeof doc>;
		def.onError(new Error('no justification'));
		expect(toast.error).toHaveBeenCalledWith('เกิดข้อผิดพลาด: no justification');
	});
});
