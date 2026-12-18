import { z } from 'zod';
import { thaiContactPhoneSchema } from '$lib/db/model';
import {
	ReadinessQuestionAnswerSchema,
	ReadinessTierSchema,
	ReadinessVerdictSchema
} from './readiness.schemas';
import { tallyAssessmentSummary } from './readiness.utils';
import type { ShelterReadinessAssessmentDoc } from './readiness.types';

/**
 * Form-level schema of the assessment page. It covers the part of the doc the assessor edits
 * (tier, header, answers, verdict, justification) — the persisted doc shape is unchanged; see
 * `assessmentToFormValues` / `applyFormValuesToDoc` for the mapping.
 *
 * Saving a draft only needs these values to be well-formed; submitting a verdict additionally
 * needs `ReadinessSubmitFormSchema`.
 */
export const ReadinessHeaderFormSchema = z.object({
	shelter_name: z.string(),
	community_name: z.string(),
	operating_agency: z.string(),
	// A cleared / non-numeric number input reaches the form as null or NaN → one Thai message.
	max_capacity: z
		.number({ error: 'กรุณาระบุความจุเป็นตัวเลข' })
		.int('ความจุต้องเป็นจำนวนเต็ม')
		.nonnegative('ความจุต้องไม่ต่ำกว่า 0'),
	// Form-only rule: old docs with a free-text number still load; it is checked on save.
	phone_contact: thaiContactPhoneSchema,
	building_type: z.string(),
	location_address: z.string(),
	assessor_name: z.string(),
	assessed_date: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, 'รูปแบบวันที่ไม่ถูกต้อง')
});

export const ReadinessAssessmentFormSchema = z.object({
	tier: ReadinessTierSchema,
	header: ReadinessHeaderFormSchema,
	items: z.array(ReadinessQuestionAnswerSchema),
	verdict: ReadinessVerdictSchema.nullable(),
	justification_note: z.string()
});

export const READINESS_VERDICT_REQUIRED_MESSAGE = 'กรุณาเลือกผลการตัดสินความพร้อม';
export const READINESS_JUSTIFICATION_REQUIRED_MESSAGE = 'กรุณาระบุเหตุผลหรือมาตรการชดเชย';

/** Extra rules that only apply when the assessor submits the final verdict. */
export const ReadinessSubmitFormSchema = ReadinessAssessmentFormSchema.extend({
	verdict: ReadinessVerdictSchema.nullable().refine((v) => v !== null, {
		error: READINESS_VERDICT_REQUIRED_MESSAGE
	}),
	justification_note: z
		.string()
		.refine((v) => v.trim().length > 0, { error: READINESS_JUSTIFICATION_REQUIRED_MESSAGE })
});

export type ReadinessAssessmentFormValues = z.infer<typeof ReadinessAssessmentFormSchema>;

/** Doc → initial form values (a fresh copy, so editing the form never mutates the doc). */
export function assessmentToFormValues(
	doc: ShelterReadinessAssessmentDoc
): ReadinessAssessmentFormValues {
	return {
		tier: doc.tier,
		header: { ...doc.header, community_name: doc.header.community_name ?? '' },
		items: doc.items.map((item) => ({ ...item })),
		verdict: doc.verdict,
		justification_note: doc.justification_note
	};
}

/**
 * Form values → the doc to persist. Everything outside the form (ids, status, audit fields, …)
 * comes from `doc`; the summary is re-tallied from the answers.
 */
export function applyFormValuesToDoc(
	doc: ShelterReadinessAssessmentDoc,
	values: ReadinessAssessmentFormValues
): ShelterReadinessAssessmentDoc {
	const { community_name, ...restHeader } = values.header;
	// `community_name` is optional on the doc: do not introduce an empty one the doc never had.
	const header =
		community_name === '' && doc.header.community_name === undefined
			? restHeader
			: { ...restHeader, community_name };
	const items = values.items.map((item) => ({ ...item }));
	return {
		...doc,
		tier: values.tier,
		header,
		items,
		verdict: values.verdict,
		justification_note: values.justification_note,
		summary: tallyAssessmentSummary(items)
	};
}
