import { describe, expect, it } from 'vitest';
import {
	controlledSkillsFromMaster,
	effectiveSkillItems,
	skillsMissingReview,
	withoutPendingAliases,
	withPendingSkillReviews
} from './skill-review';

const item = (code: string, category: string, extra: Record<string, unknown> = {}) => ({
	code,
	label_th: `${code} ไทย`,
	label_en: `${code} EN`,
	status: 'active',
	category,
	...extra
});
const controlled = controlledSkillsFromMaster([
	item('medical', 'controlled'),
	item('nursing', 'CONTROLLED'),
	item('cooking', 'operational'),
	item('old', 'controlled', { status: 'inactive' })
]);

describe('controlledSkillsFromMaster', () => {
	it('keeps active controlled items with every name a document may hold', () => {
		expect(controlled).toEqual([
			{ code: 'medical', aliases: ['medical', 'medical ไทย', 'medical EN'] },
			{ code: 'nursing', aliases: ['nursing', 'nursing ไทย', 'nursing EN'] }
		]);
	});
});

// The same table as worker/tests/test_skill_review.py: both writers must agree.
describe('withPendingSkillReviews', () => {
	const pending = { status: 'pending' as const };
	const verified = { status: 'verified' as const };
	const rejected = { status: 'rejected' as const };
	it.each([
		['adds an entry for a controlled skill only', ['medical', 'cooking'], {}, { medical: pending }],
		['handles a document without records', ['medical'], undefined, { medical: pending }],
		['keeps a verified entry', ['medical'], { medical: verified }, { medical: verified }],
		['keeps a rejected entry', ['medical'], { medical: rejected }, { medical: rejected }],
		['keeps a pending entry', ['medical'], { medical: pending }, { medical: pending }],
		['matches an entry in another casing', ['Medical'], { medical: pending }, { medical: pending }],
		['keys the entry by the stored value', ['medical ไทย'], {}, { 'medical ไทย': pending }],
		[
			'accepts a result recorded under the code for a stored label',
			['medical ไทย'],
			{ medical: verified },
			{ medical: verified }
		],
		['ignores an inactive catalog item', ['old'], {}, {}],
		['adds one entry for a repeated skill', ['medical', ' medical '], {}, { medical: pending }]
	])('%s', (_name, skills, records, expected) => {
		expect(withPendingSkillReviews(skills, records, controlled)).toEqual(expected);
	});

	it('has nothing left to add on a second run', () => {
		const skills = ['medical', 'nursing ไทย'];
		const once = withPendingSkillReviews(skills, {}, controlled);
		expect(skillsMissingReview(skills, once, controlled)).toEqual([]);
	});
});

describe('withoutPendingAliases', () => {
	it('drops only pending entries naming the same skill another way', () => {
		const records = {
			medical: { status: 'verified' as const },
			'medical ไทย': { status: 'pending' as const },
			'medical EN': { status: 'rejected' as const },
			nursing: { status: 'pending' as const }
		};
		expect(Object.keys(withoutPendingAliases(records, 'medical', controlled))).toEqual([
			'medical',
			'medical EN',
			'nursing'
		]);
	});
});

describe('effectiveSkillItems', () => {
	it('drops the global items the shelter switched off and adds its own', () => {
		const global = { items: [item('medical', 'controlled'), item('cooking', 'operational')] };
		const local = { items: [item('LOCAL1', 'controlled')], disabled_global_codes: ['medical'] };
		expect(effectiveSkillItems(global, local).map((i) => i.code)).toEqual(['cooking', 'LOCAL1']);
		expect(effectiveSkillItems(global, null)).toHaveLength(2);
		expect(effectiveSkillItems(null, null)).toEqual([]);
	});
});
