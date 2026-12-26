/**
 * volunteer-people.ts — what the "รายชื่อและการอนุมัติ" tab reads (CR-281 part E): the groups of the
 * `volunteer_people` view, the fields a listed row may hold, and the `_find` selector of its filters.
 *
 * Pure TypeScript — no I/O, no Svelte.
 */
import { compactVolunteerCode } from './volunteer-code';
import type { PersonnelType, Volunteer, VolunteerSource } from './volunteer.schema';

/** First key element of the view: the tabs and the chips of "รอตรวจอาสา". */
export const PEOPLE_GROUPS = [
	'all',
	'pending',
	'ready',
	'pending:identity',
	'pending:skill'
] as const;
export type PeopleGroup = (typeof PEOPLE_GROUPS)[number];
export type PeopleCounts = Record<PeopleGroup, number>;

/** `group_level=1` rows → counts; a group without a row really holds nobody. */
export function peopleCountsFromRows(
	rows: readonly { key: readonly unknown[]; value: number }[]
): PeopleCounts {
	const counts: PeopleCounts = {
		all: 0,
		pending: 0,
		ready: 0,
		'pending:identity': 0,
		'pending:skill': 0
	};
	for (const row of rows) {
		const group = PEOPLE_GROUPS.find((name) => name === row.key[0]);
		if (group) counts[group] = row.value;
	}
	return counts;
}

/** Never read for a list row; a dialog that needs one reads the person's full document. */
export type VolunteerPrivateField =
	'national_id' | 'national_id_hash' | 'phone_hash' | 'tracking_token' | 'tracking_token_hash';

/** Marks a field the row read left out; nothing holds this value. */
type NotRead = { readonly notRead: true };

/**
 * A row of the list. The private fields are typed so a row cannot be passed where a full
 * `Volunteer` is written back: that would wipe them.
 */
export type VolunteerListItem = Omit<Volunteer, VolunteerPrivateField> & {
	readonly [K in VolunteerPrivateField]?: NotRead;
};

/** `fields` of the row read: an allow-list, so a new private field stays out by default. */
export const VOLUNTEER_LIST_FIELDS = [
	'_id',
	'_rev',
	'type',
	'schema_v',
	'shelter_code',
	'created_at',
	'updated_at',
	'created_by',
	'first_name',
	'last_name',
	'nickname',
	'occupation',
	'phone',
	'skills',
	'status',
	'user_name',
	'checked_in',
	'current_shelter_code',
	'volunteer_code',
	'identity_verified',
	'identity_verification',
	'skill_verifications',
	'source',
	'personnel_type'
] as const satisfies readonly (keyof VolunteerListItem)[];

/** The filters CouchDB answers from the volunteer document itself. */
export interface PeopleDocFilter {
	search?: string;
	/** Every stored value of the picked skill: its code and its labels (legacy documents). */
	skillValues?: readonly string[];
	source?: VolunteerSource | '';
	personnelType?: PersonnelType | '';
}

export const MAX_SEARCH_LENGTH = 100;

export function cleanSearchText(value: string): string {
	return value.trim().slice(0, MAX_SEARCH_LENGTH).trim();
}

/** What the user typed is matched as text, never as a pattern (regex injection, ReDoS). */
export function escapeRegex(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');
}

/** CouchDB evaluates `$regex` with PCRE: the inline flag makes the match case-insensitive. */
const contains = (pattern: string) => ({ $regex: `(?i)${pattern}` });

/** The full name spans two fields: "สมชาย ใจดี" ends the first name and starts the last name. */
function nameSelectors(text: string): Record<string, unknown>[] {
	const pattern = escapeRegex(text);
	const across = [...text.matchAll(/ /g)].map(({ index }) => ({
		first_name: contains(`${escapeRegex(text.slice(0, index))}$`),
		last_name: contains(`^${escapeRegex(text.slice(index + 1))}`)
	}));
	return [{ first_name: contains(pattern) }, { last_name: contains(pattern) }, ...across];
}

/** The branches of a text search, the same rule as `matchesVolunteerSearch`. */
function searchSelectors(text: string): Record<string, unknown>[] {
	const pattern = escapeRegex(text);
	const digits = text.replace(/\D/g, '');
	const phonePattern =
		digits && /^[\d\s\-+()]+$/.test(text) ? [...digits].join('[^0-9]*') : pattern;
	const code = compactVolunteerCode(text);
	return [
		...nameSelectors(text),
		{ nickname: contains(pattern) },
		{ occupation: contains(pattern) },
		{ phone: contains(phonePattern) },
		...(code ? [{ volunteer_code: contains([...code].map(escapeRegex).join('[\\s\\-]*')) }] : [])
	];
}

/** `created_at` lets CouchDB use the `(type, created_at)` index instead of the whole database. */
const volunteerSelector = () => ({ type: 'volunteer', created_at: { $gt: null } });

/** `_find` selector of the document filters, or `null` when none is set. */
export function peopleDocSelector(filter: PeopleDocFilter): Record<string, unknown> | null {
	const text = cleanSearchText(filter.search ?? '');
	const skills = (filter.skillValues ?? []).map((value) => value.trim()).filter(Boolean);
	if (!text && skills.length === 0 && !filter.source && !filter.personnelType) return null;
	return {
		...volunteerSelector(),
		...(filter.source ? { source: filter.source } : {}),
		...(filter.personnelType ? { personnel_type: filter.personnelType } : {}),
		...(skills.length > 0
			? {
					skills: {
						$elemMatch: contains(`^\\s*(?:${skills.map(escapeRegex).join('|')})\\s*$`)
					}
				}
			: {}),
		...(text ? { $or: searchSelectors(text) } : {})
	};
}

/** Selector of a search by name or nickname only; `null` for a blank query. */
export function volunteerNameSelector(query: string): Record<string, unknown> | null {
	const text = cleanSearchText(query);
	if (!text) return null;
	return {
		...volunteerSelector(),
		$or: [...nameSelectors(text), { nickname: contains(escapeRegex(text)) }]
	};
}
