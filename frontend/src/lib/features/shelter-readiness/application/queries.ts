import { createMutation, createQuery, useQueryClient } from '@tanstack/svelte-query';
import { toast } from 'svelte-sonner';
import { getShelterReadinessRepository } from '../data/shelter-readiness.repository';
import type { ReadinessVerdict, ShelterReadinessAssessmentDoc } from '../domain/readiness.types';

export const readinessKeys = {
	all: ['shelter-readiness'] as const,
	list: (shelterCode: string) => [...readinessKeys.all, 'list', shelterCode] as const
};

export interface SubmitReadinessVerdictInput {
	doc: ShelterReadinessAssessmentDoc;
	verdict: ReadinessVerdict;
	justificationNote: string;
	submittedBy: string;
}

/** All assessments of one shelter, newest first. */
export const useReadinessAssessments = (shelterCode: () => string) =>
	createQuery(() => ({
		queryKey: readinessKeys.list(shelterCode()),
		queryFn: () => getShelterReadinessRepository().listAssessments(shelterCode()),
		enabled: !!shelterCode()
	}));

/** Save (create or update) an assessment as a draft. */
export const useSaveReadinessDraft = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: (doc: ShelterReadinessAssessmentDoc) =>
			getShelterReadinessRepository().saveDraft(doc),
		onSuccess: (saved) => {
			queryClient.invalidateQueries({ queryKey: readinessKeys.list(saved.shelter_code) });
			toast.success('บันทึกแบบร่างเรียบร้อยแล้ว');
		},
		onError: (err: Error) => {
			toast.error(`ไม่สามารถบันทึกแบบร่างได้: ${err.message}`);
		}
	}));
};

/** Submit the final verdict (needs the justification note). */
export const useSubmitReadinessVerdict = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: (input: SubmitReadinessVerdictInput) =>
			getShelterReadinessRepository().submitVerdict(input),
		onSuccess: (saved) => {
			queryClient.invalidateQueries({ queryKey: readinessKeys.list(saved.shelter_code) });
			toast.success('ยืนยันและบันทึกผลการประเมินความพร้อมสำเร็จ');
		},
		onError: (err: Error) => {
			toast.error(`เกิดข้อผิดพลาด: ${err.message}`);
		}
	}));
};
