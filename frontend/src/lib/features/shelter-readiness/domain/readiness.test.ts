import { describe, expect, it } from 'vitest';
import {
	CITY_CATALOG_ITEMS,
	COMMUNITY_CATALOG_ITEMS,
	getReadinessCatalogByTier,
	LOCAL_ADMIN_CATALOG_ITEMS
} from './readiness-catalog';
import {
	createAssessmentDocPrefilledFromLatest,
	createNewAssessmentDoc,
	readinessTierLabel,
	tallyAssessmentSummary
} from './readiness.utils';
import { ShelterReadinessAssessmentDocSchema } from './readiness.schemas';
import {
	ReadinessAssessmentFormSchema,
	ReadinessSubmitFormSchema,
	READINESS_JUSTIFICATION_REQUIRED_MESSAGE,
	READINESS_VERDICT_REQUIRED_MESSAGE,
	applyFormValuesToDoc,
	assessmentToFormValues
} from './readiness.form';
import type { ReadinessQuestionAnswer } from './readiness.types';

describe('readiness-catalog', () => {
	it('contains the correct number of items for Community tier (38 questions)', () => {
		expect(COMMUNITY_CATALOG_ITEMS.length).toBe(38);
		const catalog = getReadinessCatalogByTier('community');
		expect(catalog.length).toBe(38);

		const sec1 = catalog.filter((i) => i.sectionId === 'structure_and_space');
		const sec2 = catalog.filter((i) => i.sectionId === 'basic_needs');
		const sec3 = catalog.filter((i) => i.sectionId === 'shelter_management');

		expect(sec1.length).toBe(15);
		expect(sec2.length).toBe(10);
		expect(sec3.length).toBe(13);
	});

	it('contains the correct number of items for Local Admin tier (39 questions)', () => {
		expect(LOCAL_ADMIN_CATALOG_ITEMS.length).toBe(39);
		const catalog = getReadinessCatalogByTier('local_admin');
		expect(catalog.length).toBe(39);

		const sec1 = catalog.filter((i) => i.sectionId === 'structure_and_space');
		const sec2 = catalog.filter((i) => i.sectionId === 'basic_needs');
		const sec3 = catalog.filter((i) => i.sectionId === 'shelter_management');

		expect(sec1.length).toBe(16);
		expect(sec2.length).toBe(10);
		expect(sec3.length).toBe(13);
	});

	it('contains the correct number of items for City tier (39 questions, all mandatory)', () => {
		expect(CITY_CATALOG_ITEMS.length).toBe(39);
		const catalog = getReadinessCatalogByTier('city');
		expect(catalog.length).toBe(39);

		expect(catalog.every((item) => item.importance === 'mandatory')).toBe(true);
	});
});

describe('readiness.utils - tallyAssessmentSummary', () => {
	it('calculates tallies accurately', () => {
		const items: ReadinessQuestionAnswer[] = [
			{
				question_id: 'q1',
				section_id: 'structure_and_space',
				title: 'Q1',
				importance: 'mandatory',
				status: 'fully_ready'
			},
			{
				question_id: 'q2',
				section_id: 'structure_and_space',
				title: 'Q2',
				importance: 'mandatory',
				status: 'partial'
			},
			{
				question_id: 'q3',
				section_id: 'structure_and_space',
				title: 'Q3',
				importance: 'mandatory',
				status: 'none'
			},
			{
				question_id: 'q4',
				section_id: 'structure_and_space',
				title: 'Q4',
				importance: 'recommended',
				status: 'unassessed'
			},
			{
				question_id: 'q5',
				section_id: 'structure_and_space',
				title: 'Q5',
				importance: 'mandatory',
				status: 'unassessed'
			}
		];

		const summary = tallyAssessmentSummary(items);
		expect(summary.total_items).toBe(5);
		expect(summary.answered_items).toBe(3);
		expect(summary.fully_ready_count).toBe(1);
		expect(summary.partial_count).toBe(1);
		expect(summary.none_count).toBe(1);
		expect(summary.unassessed_count).toBe(2);
		expect(summary.mandatory_none_count).toBe(1);
		expect(summary.mandatory_unanswered_count).toBe(1);
	});
});

describe('readiness.utils - create and clone assessment doc', () => {
	it('initializes a new assessment document properly', () => {
		const doc = createNewAssessmentDoc({
			shelterCode: 'SH001',
			tier: 'community',
			header: {
				shelter_name: 'ศูนย์พักพิงเทศบาล 1',
				operating_agency: 'เทศบาลนครหาดใหญ่',
				max_capacity: 100,
				phone_contact: '074-000000',
				building_type: 'อาคารเรียน 2 ชั้น',
				location_address: 'ถ.เพชรเกษม',
				assessor_name: 'สมชาย',
				assessed_date: '2026-09-30'
			},
			createdBy: 'admin_test',
			timestampIso: '2026-09-30T10:00:00Z'
		});

		expect(doc._id).toBe('shelter_readiness_assessment:SH001:2026-09-30T10-00-00Z');
		expect(doc.schema_v).toBe(1);
		expect(doc.updated_at).toBe('2026-09-30T10:00:00Z');
		expect(doc.status).toBe('draft');
		expect(doc.items.length).toBe(38);
		expect(doc.summary.total_items).toBe(38);
		expect(doc.summary.unassessed_count).toBe(38);
	});

	it('prefills from latest completed assessment', () => {
		const initial = createNewAssessmentDoc({
			shelterCode: 'SH001',
			tier: 'community',
			header: {
				shelter_name: 'ศูนย์พักพิงเทศบาล 1',
				operating_agency: 'เทศบาลนครหาดใหญ่',
				max_capacity: 100,
				phone_contact: '074-000000',
				building_type: 'อาคารเรียน 2 ชั้น',
				location_address: 'ถ.เพชรเกษม',
				assessor_name: 'สมชาย',
				assessed_date: '2026-09-30'
			},
			createdBy: 'admin_test',
			timestampIso: '2026-09-30T10:00:00Z'
		});

		initial.items[0].status = 'fully_ready';
		initial.items[1].status = 'partial';
		initial.status = 'submitted';
		initial.verdict = 'conditional_pass';

		const cloned = createAssessmentDocPrefilledFromLatest({
			latestDoc: initial,
			createdBy: 'somying',
			timestampIso: '2026-10-05T09:00:00Z'
		});

		expect(cloned._id).toBe('shelter_readiness_assessment:SH001:2026-10-05T09-00-00Z');
		expect(cloned.schema_v).toBe(1);
		expect(cloned.updated_at).toBe('2026-10-05T09:00:00Z');
		expect(cloned.status).toBe('draft');
		expect(cloned.verdict).toBeNull();
		expect(cloned.created_by).toBe('somying');
		expect(cloned.items[0].status).toBe('fully_ready');
		expect(cloned.items[1].status).toBe('partial');
		expect(cloned.summary.fully_ready_count).toBe(1);
		expect(cloned.summary.partial_count).toBe(1);
	});
});

describe('readiness.form', () => {
	const baseDoc = () =>
		createNewAssessmentDoc({
			shelterCode: 'SH-1',
			tier: 'community',
			header: {
				shelter_name: 'ศูนย์ A',
				operating_agency: 'เทศบาล',
				max_capacity: 100,
				phone_contact: '',
				building_type: '',
				location_address: '',
				assessor_name: 'สมชาย',
				assessed_date: '2026-01-02'
			},
			createdBy: 'สมชาย'
		});

	it('accepts the values of a fresh doc', () => {
		const values = assessmentToFormValues(baseDoc());
		expect(ReadinessAssessmentFormSchema.safeParse(values).success).toBe(true);
	});

	it('rejects a cleared, negative or fractional capacity with a Thai message', () => {
		for (const bad of [null, Number.NaN, -1, 1.5]) {
			const values = assessmentToFormValues(baseDoc());
			const result = ReadinessAssessmentFormSchema.safeParse({
				...values,
				header: { ...values.header, max_capacity: bad }
			});
			expect(result.success).toBe(false);
			if (!result.success) {
				expect(result.error.issues[0].path).toEqual(['header', 'max_capacity']);
				expect(result.error.issues[0].message).toMatch(/ความจุ/);
			}
		}
	});

	it('validates the contact phone on the form only: blank / mobile / landline pass', () => {
		const values = assessmentToFormValues(baseDoc());
		const parse = (phone_contact: string) =>
			ReadinessAssessmentFormSchema.safeParse({
				...values,
				header: { ...values.header, phone_contact }
			});
		expect(parse('').success).toBe(true);
		expect(parse('0812345678').success).toBe(true);
		const landline = parse('074-123456');
		expect(landline.success).toBe(true);
		if (landline.success) expect(landline.data.header.phone_contact).toBe('074123456');

		const bad = parse('12345');
		expect(bad.success).toBe(false);
		if (!bad.success) {
			expect(bad.error.issues[0].path).toEqual(['header', 'phone_contact']);
			expect(bad.error.issues[0].message).toBe('เบอร์โทรต้องเป็นตัวเลข 9–10 หลัก ขึ้นต้นด้วย 0');
		}
	});

	it('still loads an old doc whose phone is free text (only saving validates it)', () => {
		const doc = baseDoc();
		doc.header.phone_contact = 'โทรหาผอ. 081-234-5678 ต่อ 12';
		expect(assessmentToFormValues(doc).header.phone_contact).toBe(doc.header.phone_contact);
		expect(ShelterReadinessAssessmentDocSchema.safeParse(doc).success).toBe(true);
	});

	it('rejects a malformed assessed date but allows an empty one', () => {
		const values = assessmentToFormValues(baseDoc());
		const parse = (assessed_date: string) =>
			ReadinessAssessmentFormSchema.safeParse({
				...values,
				header: { ...values.header, assessed_date }
			}).success;
		expect(parse('')).toBe(true);
		expect(parse('2026-12-31')).toBe(true);
		expect(parse('31/12/2026')).toBe(false);
	});

	it('requires a verdict and a non-blank justification only on submit', () => {
		const values = assessmentToFormValues(baseDoc());
		expect(ReadinessAssessmentFormSchema.safeParse(values).success).toBe(true);

		const missing = ReadinessSubmitFormSchema.safeParse(values);
		expect(missing.success).toBe(false);
		if (!missing.success) {
			const byPath = Object.fromEntries(
				missing.error.issues.map((i) => [i.path.join('.'), i.message])
			);
			expect(byPath.verdict).toBe(READINESS_VERDICT_REQUIRED_MESSAGE);
			expect(byPath.justification_note).toBe(READINESS_JUSTIFICATION_REQUIRED_MESSAGE);
		}

		expect(
			ReadinessSubmitFormSchema.safeParse({
				...values,
				verdict: 'ready',
				justification_note: '   '
			}).success
		).toBe(false);
		expect(
			ReadinessSubmitFormSchema.safeParse({ ...values, verdict: 'ready', justification_note: 'ok' })
				.success
		).toBe(true);
	});

	it('round-trips doc → form → doc without changing the persisted shape', () => {
		const doc = baseDoc();
		const values = assessmentToFormValues(doc);
		expect(applyFormValuesToDoc(doc, values)).toEqual(doc);
		// copies, not shared references
		expect(values.items[0]).not.toBe(doc.items[0]);
		expect(values.header).not.toBe(doc.header);
	});

	it('applies edits, re-tallies the summary and keeps a typed community name', () => {
		const doc = baseDoc();
		const values = assessmentToFormValues(doc);
		values.items[0].status = 'fully_ready';
		values.header.community_name = 'ชุมชน ก';
		values.verdict = 'ready';
		values.justification_note = 'พร้อม';
		const next = applyFormValuesToDoc(doc, values);
		expect(next.items[0].status).toBe('fully_ready');
		expect(next.summary.fully_ready_count).toBe(1);
		expect(next.header.community_name).toBe('ชุมชน ก');
		expect(next.verdict).toBe('ready');
		expect(next._id).toBe(doc._id);
		expect(doc.items[0].status).toBe('unassessed');
	});
});

describe('readiness.utils - readinessTierLabel', () => {
	it('maps every tier to its short Thai label', () => {
		expect(readinessTierLabel('community')).toBe('ระดับชุมชน');
		expect(readinessTierLabel('local_admin')).toBe('ระดับ อปท.');
		expect(readinessTierLabel('city')).toBe('ระดับเมือง');
	});
});
