import { isMeaningfulOtherPetNotes, type PetGroup } from '../../domain/people';
import {
	createPetCard,
	parseInitialPets,
	syncPetsToHousehold
} from '../registration/unified-registration-pets';

export type PetKind = PetGroup['species'];

export const PET_KIND_LABEL: Record<PetKind, string> = {
	dog: 'สุนัข',
	cat: 'แมว',
	other: 'สัตว์อื่นๆ'
};

/** The parts the registration form packs into `notes`. */
function readNotes(pet: PetGroup) {
	const { name, details, customSpecies } = parseInitialPets([{ ...pet, count: 1 }]).items[0]!;
	// Without a species the parser hands back the whole notes, name label included.
	const known = isMeaningfulOtherPetNotes(customSpecies) && !customSpecies.startsWith('ชื่อ:');
	return { name, details, customSpecies: known ? customSpecies : '' };
}

const countOf = (pet: PetGroup) => Math.max(1, Number(pet.count) || 1);

export interface HouseholdPetEntry {
	kind: PetKind;
	species: string;
	name: string;
	details: string;
	count: number;
	/** `undefined` when nobody recorded it. */
	hasCage: boolean | undefined;
	imageUrl: string | null;
}

/**
 * One stored row as staff read it. A row counting several animals stays one entry: its photo and
 * name are not known to be of each.
 */
export function householdPetEntry(pet: PetGroup): HouseholdPetEntry {
	const { name, details, customSpecies } = readNotes(pet);
	return {
		kind: pet.species,
		species: customSpecies || PET_KIND_LABEL[pet.species],
		name,
		details,
		count: countOf(pet),
		hasCage: pet.has_cage,
		imageUrl: pet.image_url?.trim() || null
	};
}

/** One row of the edit window. */
export interface PetDraft {
	id: number;
	/** The stored row, or null for one added in the window. */
	original: PetGroup | null;
	species: PetKind;
	customSpecies: string;
	name: string;
	details: string;
	/** Null while the field is empty. */
	count: number | null;
	hasCage: boolean | undefined;
	imageUrl: string | null;
}

export const newPetDraft = (species: PetKind, id: number): PetDraft => ({
	id,
	original: null,
	species,
	customSpecies: '',
	name: '',
	details: '',
	count: 1,
	hasCage: false,
	imageUrl: null
});

export const petToDraft = (pet: PetGroup, id: number): PetDraft => ({
	id,
	original: pet,
	species: pet.species,
	...readNotes(pet),
	count: countOf(pet),
	hasCage: pet.has_cage,
	imageUrl: pet.image_url ?? null
});

/** Back to the stored shape. Whatever was not edited keeps its stored form, old notes included. */
export function draftToPet(draft: PetDraft): PetGroup {
	const { original, species, customSpecies, name, details, hasCage, imageUrl } = draft;
	const pet: PetGroup = { ...original, species, count: draft.count ?? 1 };
	const before = original && readNotes(original);
	const sameText =
		original?.species === species &&
		before?.customSpecies === customSpecies &&
		before.name === name &&
		before.details === details;
	if (!sameText) {
		const card = { ...createPetCard(species, draft.id), customSpecies, name, details };
		pet.notes = syncPetsToHousehold([card])[0]!.notes;
	}
	if (hasCage !== undefined) pet.has_cage = hasCage;
	if (!original || imageUrl !== (original.image_url ?? null)) pet.image_url = imageUrl;
	return pet;
}

export const isGroupDraft = ({ original }: PetDraft) => !!original && countOf(original) > 1;

export const isMissingSpecies = ({ species, customSpecies }: PetDraft) =>
	species === 'other' && !isMeaningfulOtherPetNotes(customSpecies);

export const isMissingCount = ({ count }: PetDraft) =>
	count === null || !Number.isInteger(count) || count < 1;

/** "ตัวที่ 1", or the range of a row that counts several animals. */
export function draftLabels(drafts: readonly PetDraft[]): string[] {
	let next = 1;
	return drafts.map((draft) => {
		const from = next;
		next += isMissingCount(draft) ? 1 : draft.count!;
		return next - from > 1 ? `ตัวที่ ${from}–${next - 1}` : `ตัวที่ ${from}`;
	});
}
