/**
 * skill-review.ts — which controlled skills of a volunteer still need a review entry (CR-281 part E).
 *
 * The list view `volunteer_people` cannot read the skill catalog, so every write of `skills` has to
 * leave a `skill_verifications` entry for each controlled skill. The rule lives here once for the
 * repository, the catalog page's top-up and the backfill script; the worker mirrors it in
 * `worker/skill_review.py`.
 *
 * Pure TypeScript — no I/O, no Svelte.
 */
import { normalizeSkillText, type MasterSkillItem } from './skill-catalog';
import type { VerificationRecord } from './verification';

/** One controlled skill with every value a document may hold for it (code, or a legacy label). */
export interface ControlledSkill {
	code: string;
	aliases: readonly string[];
}

type SkillRecords = Record<string, VerificationRecord>;

/** The skills a shelter's effective catalog makes controlled; an inactive item is not one. */
export function controlledSkillsFromMaster(items: readonly MasterSkillItem[]): ControlledSkill[] {
	return items
		.filter(
			(item) => item.category?.toLowerCase() === 'controlled' && (item.status ?? '') !== 'inactive'
		)
		.map((item) => ({
			code: item.code,
			aliases: [
				...new Set(
					[item.code, item.label_th, item.label_en].flatMap((value) => {
						const trimmed = value?.trim();
						return trimmed ? [trimmed] : [];
					})
				)
			]
		}));
}

/**
 * The stored skill values that need a new `pending` entry. The key is the value as it stands in
 * `skills`, because the view counts an entry only when its key is one of them. A result already
 * recorded under another name of the same skill (`verified` / `rejected`) needs nothing more.
 */
export function skillsMissingReview(
	skills: readonly string[],
	records: SkillRecords | null | undefined,
	controlled: readonly ControlledSkill[]
): string[] {
	const entries = Object.entries(records ?? {}).map(
		([key, record]) => [normalizeSkillText(key), record?.status] as const
	);
	const missing = new Map<string, string>();
	for (const value of skills) {
		const needle = normalizeSkillText(value);
		if (missing.has(needle) || entries.some(([key]) => key === needle)) continue;
		const names = controlled
			.map((skill) => skill.aliases.map(normalizeSkillText))
			.find((aliases) => aliases.includes(needle));
		if (!names) continue;
		const decided = entries.some(
			([key, status]) => names.includes(key) && (status === 'verified' || status === 'rejected')
		);
		if (!decided) missing.set(needle, value);
	}
	return [...missing.values()];
}

/** `records` plus a `pending` entry per missing skill; entries that exist are never touched. */
export function withPendingSkillReviews(
	skills: readonly string[],
	records: SkillRecords | null | undefined,
	controlled: readonly ControlledSkill[]
): SkillRecords {
	const next: SkillRecords = { ...(records ?? {}) };
	for (const value of skillsMissingReview(skills, records, controlled)) {
		next[value] = { status: 'pending' };
	}
	return next;
}

/**
 * `records` without the `pending` entries that name `skillCode` another way (a legacy label, other
 * casing). Dropped when a decision is recorded under the code, or the person would stay in the
 * "ต้องตรวจ" list for good.
 */
export function withoutPendingAliases(
	records: SkillRecords | null | undefined,
	skillCode: string,
	catalog: readonly ControlledSkill[]
): SkillRecords {
	const code = normalizeSkillText(skillCode);
	const names = new Set([
		code,
		...(catalog.find((skill) => normalizeSkillText(skill.code) === code)?.aliases ?? []).map(
			normalizeSkillText
		)
	]);
	return Object.fromEntries(
		Object.entries(records ?? {}).filter(
			([key, record]) =>
				key === skillCode || record?.status !== 'pending' || !names.has(normalizeSkillText(key))
		)
	);
}

/** A document field name inside a Mango path: a dot in it would otherwise split the path. */
const mangoField = (name: string) => name.replace(/\\/g, '\\\\').replace(/\./g, '\\.');

/**
 * `_find` selector of the volunteers who may miss an entry: they hold the skill under some name and
 * have no entry under that same name. `skillsMissingReview` makes the final decision per document.
 * `created_at` lets CouchDB use the `(type, created_at)` index.
 */
export function missingReviewSelector(
	controlled: readonly ControlledSkill[]
): Record<string, unknown> {
	return {
		type: 'volunteer',
		created_at: { $gt: null },
		$or: controlled.flatMap((skill) =>
			skill.aliases.map((name) => ({
				skills: { $elemMatch: { $in: [name] } },
				[`skill_verifications.${mangoField(name)}`]: { $exists: false }
			}))
		)
	};
}

/** The part of a catalog document the effective list is built from. */
export interface SkillCatalogDoc {
	items?: readonly MasterSkillItem[];
	/** Global items this shelter switched off. */
	disabled_global_codes?: readonly string[];
}

/**
 * A shelter's effective catalog from its two documents: the global items it did not switch off,
 * then its own. Same rule as the BFF's `mergeMasterDataItems`, for the script that cannot load it.
 */
export function effectiveSkillItems(
	globalDoc: SkillCatalogDoc | null,
	localDoc: SkillCatalogDoc | null
): MasterSkillItem[] {
	const disabled = new Set(localDoc?.disabled_global_codes ?? []);
	return [
		...(globalDoc?.items ?? []).filter((item) => !disabled.has(item.code)),
		...(localDoc?.items ?? [])
	];
}
