export const SHELTER_SEARCH_MIN_CHARS = 2;
export const SHELTER_SEARCH_PAGE_SIZE = 10;
export const SHELTER_SEARCH_DEBOUNCE_MS = 300;

export interface PickableShelterSource {
	code: string;
	status: string;
	accepts_pre_registration: boolean;
	is_external?: boolean | null;
}

export interface ShelterFullnessSource {
	code: string;
	status?: string;
	available: number | null;
}

export function isShelterSearchQuery(query: string): boolean {
	return query.trim().length >= SHELTER_SEARCH_MIN_CHARS;
}

export function pickableShelters<T extends PickableShelterSource>(shelters: readonly T[]): T[] {
	return shelters.filter(
		(shelter) =>
			shelter.accepts_pre_registration === true &&
			shelter.status !== 'CLOSED' &&
			shelter.is_external !== true
	);
}

export function isShelterFull(
	shelter: ShelterFullnessSource,
	refusedCodes: readonly string[] = []
): boolean {
	return (
		shelter.status === 'FULL' ||
		(shelter.available !== null && shelter.available <= 0) ||
		refusedCodes.includes(shelter.code)
	);
}

export function visibleShelterCount(total: number, pages: number): number {
	return Math.min(total, Math.max(pages, 1) * SHELTER_SEARCH_PAGE_SIZE);
}

export interface HighlightPart {
	text: string;
	match: boolean;
}

export function highlightParts(text: string, query: string): HighlightPart[] {
	const needle = query.trim().toLocaleLowerCase();
	if (!needle || !text) return text ? [{ text, match: false }] : [];
	const haystack = text.toLocaleLowerCase();
	const parts: HighlightPart[] = [];
	let from = 0;
	let at = haystack.indexOf(needle, from);
	while (at !== -1) {
		if (at > from) parts.push({ text: text.slice(from, at), match: false });
		parts.push({ text: text.slice(at, at + needle.length), match: true });
		from = at + needle.length;
		at = haystack.indexOf(needle, from);
	}
	if (from < text.length) parts.push({ text: text.slice(from), match: false });
	return parts;
}
