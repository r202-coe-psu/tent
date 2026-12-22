import { describe, expect, it } from 'vitest';
import type { Evacuee } from '$lib/features/people/domain/people';
import { personalAgeToSave, personalPersonIdToSave } from './evacuee-personal-patch';

const YEAR_BE = 2569;
const evacuee = (fields: Partial<Evacuee>) => fields as Evacuee;

describe('personalAgeToSave', () => {
	it('leaves age unset when the form only showed the age derived from the birth year', () => {
		expect(personalAgeToSave(evacuee({ birth_year: 2498 }), 2498, 71, YEAR_BE)).toBeUndefined();
	});

	it('saves an age the user typed over the derived one', () => {
		expect(personalAgeToSave(evacuee({ birth_year: 2498 }), 2498, 70, YEAR_BE)).toBe(70);
	});

	it('saves the age when the birth year changed', () => {
		expect(personalAgeToSave(evacuee({ birth_year: 2498 }), 2500, 69, YEAR_BE)).toBe(69);
	});

	it('keeps a stored age as given', () => {
		expect(personalAgeToSave(evacuee({ birth_year: 2498, age: 71 }), 2498, 71, YEAR_BE)).toBe(71);
	});
});

describe('personalPersonIdToSave', () => {
	it('keeps the stored card when neither its type nor its number changed', () => {
		const stored = { cardType: 'national_id' as const, number: '' };
		expect(personalPersonIdToSave(evacuee({ person_id: stored }), 'national_id', '')).toBe(stored);
	});

	it('writes a new number', () => {
		expect(
			personalPersonIdToSave(
				evacuee({ person_id: { cardType: 'national_id', number: '' } }),
				'national_id',
				'1234567890123'
			)
		).toEqual({ cardType: 'national_id', number: '1234567890123' });
	});

	it('drops an empty number on a new card type', () => {
		expect(
			personalPersonIdToSave(
				evacuee({ person_id: { cardType: 'national_id', number: '' } }),
				'passport',
				''
			)
		).toEqual({ cardType: 'passport', number: undefined });
	});
});
