import type { CardType, Evacuee, PersonId } from '$lib/features/people/domain/people';

/**
 * The personal modal pre-fills age from the birth year when none is stored; saving that shown
 * value would add an `age` nobody entered (and an audit change for it).
 */
export function personalAgeToSave(
	evacuee: Evacuee,
	birthYear: number | undefined,
	age: number | undefined,
	currentYearBE: number
): number | undefined {
	if (evacuee.age !== undefined || birthYear === undefined || birthYear !== evacuee.birth_year) {
		return age;
	}
	return age === Math.max(0, currentYearBE - birthYear) ? undefined : age;
}

/** An untouched card is saved as stored, so an empty `number` is not rewritten as missing. */
export function personalPersonIdToSave(
	evacuee: Evacuee,
	cardType: CardType,
	cardNumber: string
): PersonId {
	const stored = evacuee.person_id;
	if (stored && stored.cardType === cardType && (stored.number ?? '') === cardNumber) return stored;
	return { cardType, number: cardNumber || undefined };
}
