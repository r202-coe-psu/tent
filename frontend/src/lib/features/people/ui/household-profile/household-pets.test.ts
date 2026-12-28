import { describe, expect, it } from 'vitest';
import type { PetGroup } from '../../domain/people';
import { createPetCard, syncPetsToHousehold } from '../registration/unified-registration-pets';
import {
	draftLabels,
	draftToPet,
	householdPetEntry,
	isMissingSpecies,
	newPetDraft,
	petToDraft
} from './household-pets';

const pet = (over: Partial<PetGroup> = {}): PetGroup => ({ species: 'dog', count: 1, ...over });

/** As the registration form stores it. */
const [RABBIT] = syncPetsToHousehold([
	{
		...createPetCard('other', 1),
		customSpecies: 'กระต่าย',
		name: 'ปุยฝ้าย',
		details: 'ขนขาว กินหญ้าแห้ง',
		has_cage: true,
		image_url: 'image:rabbit'
	}
]) as [PetGroup];

describe('householdPetEntry', () => {
	it('unpacks what the registration form packed into notes', () => {
		expect(householdPetEntry(RABBIT)).toEqual({
			kind: 'other',
			species: 'กระต่าย',
			name: 'ปุยฝ้าย',
			details: 'ขนขาว กินหญ้าแห้ง',
			count: 1,
			hasCage: true,
			imageUrl: 'image:rabbit'
		});
	});

	it('shows free text of an old row as details', () => {
		expect(householdPetEntry(pet({ notes: 'พันธุ์บางแก้ว ขี้ตกใจ' }))).toMatchObject({
			species: 'สุนัข',
			name: '',
			details: 'พันธุ์บางแก้ว ขี้ตกใจ'
		});
	});

	it('keeps a group as one entry', () => {
		expect(
			householdPetEntry(pet({ species: 'cat', count: 3, notes: 'ชื่อ: ส้ม | ลายส้ม' }))
		).toMatchObject({ species: 'แมว', name: 'ส้ม', details: 'ลายส้ม', count: 3 });
	});

	it.each([
		['นก', 'นก'],
		['ชื่อ: จิ๊บ', 'สัตว์อื่นๆ'],
		['อื่นๆ', 'สัตว์อื่นๆ'],
		[undefined, 'สัตว์อื่นๆ']
	])('reads the species of an "other" pet from notes %s', (notes, species) => {
		expect(householdPetEntry(pet({ species: 'other', notes })).species).toBe(species);
	});

	it('leaves a cage nobody recorded unknown, and a blank photo as none', () => {
		expect(householdPetEntry(pet({ image_url: ' ' }))).toMatchObject({
			hasCage: undefined,
			imageUrl: null
		});
	});
});

describe('editing a stored pet', () => {
	it.each<[string, PetGroup]>([
		['a registered pet', RABBIT],
		['a group without a recorded cage', { species: 'cat', count: 2, notes: 'ชื่อ:ส้ม|ลายส้ม' }],
		['old free text', pet({ notes: ' พันธุ์บางแก้ว ', has_cage: false, image_url: null })],
		['a row with nothing but its species', pet()]
	])('writes %s back exactly as it was when nothing is edited', (_, stored) => {
		expect(draftToPet(petToDraft(stored, 1))).toStrictEqual(stored);
	});

	it('packs edited fields into notes and keeps the count, photo and unknown cage', () => {
		const stored = pet({ species: 'cat', count: 2, notes: 'ชื่อ: ส้ม', image_url: 'image:cats' });
		const draft = petToDraft(stored, 1);
		draft.details = 'กินอาหารเปียก';
		expect(draftToPet(draft)).toStrictEqual({ ...stored, notes: 'ชื่อ: ส้ม | กินอาหารเปียก' });
	});

	it('changes the cage or photo without rewriting old notes', () => {
		const draft = petToDraft(pet({ notes: 'ชื่อ:ด่าง|ดำ', image_url: 'image:dog' }), 1);
		draft.hasCage = true;
		draft.imageUrl = null;
		expect(draftToPet(draft)).toStrictEqual(
			pet({ notes: 'ชื่อ:ด่าง|ดำ', has_cage: true, image_url: null })
		);
	});

	it('drops the typed species once the pet is a dog or cat', () => {
		const draft = petToDraft(RABBIT, 1);
		draft.species = 'cat';
		expect(draftToPet(draft).notes).toBe('ชื่อ: ปุยฝ้าย | ขนขาว กินหญ้าแห้ง');
	});

	it('stores a new pet the way the registration form does', () => {
		const draft = { ...newPetDraft('dog', 1), name: ' ด่าง ' };
		expect(draftToPet(draft)).toEqual(
			syncPetsToHousehold([{ ...createPetCard('dog', 1), name: 'ด่าง' }])[0]
		);
	});

	it('needs a species for other animals only', () => {
		const draft = newPetDraft('other', 1);
		expect(isMissingSpecies(draft)).toBe(true);
		expect(isMissingSpecies({ ...draft, customSpecies: 'อื่นๆ' })).toBe(true);
		expect(isMissingSpecies({ ...draft, customSpecies: 'นก' })).toBe(false);
		expect(isMissingSpecies(newPetDraft('cat', 2))).toBe(false);
	});

	it('numbers animals, giving a group its range', () => {
		const drafts = [pet(), pet({ count: 2 }), pet()].map(petToDraft);
		expect(draftLabels(drafts)).toEqual(['ตัวที่ 1', 'ตัวที่ 2–3', 'ตัวที่ 4']);
	});
});
