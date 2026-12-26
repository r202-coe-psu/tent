/**
 * skill-review-top-up.remote.ts — adds the missing `pending` review entries of one shelter after its
 * skill catalog gained a controlled skill (CR-281 part E).
 *
 * Nothing is remembered between runs: each run asks CouchDB who still misses an entry, so running
 * again after a failure ends in the same state as one full run. The documents read here are written
 * back and dropped; they never reach a cache or the screen.
 */
import { bulkDocsDetailed, findDocsPage } from '$lib/db/couch-db';
import { touch } from '$lib/db/model';
import {
	missingReviewSelector,
	skillsMissingReview,
	withPendingSkillReviews,
	type ControlledSkill
} from '../domain/skill-review';
import type { Volunteer } from '../domain/volunteer.schema';

/** Documents per read and per `_bulk_docs`. */
export const TOP_UP_BATCH = 50;
/** Full passes: a document someone edits meanwhile (409) is read again in the next one. */
const MAX_PASSES = 3;
const COUNT_PAGE = 1000;

type SkillFields = Pick<Volunteer, '_id' | 'skills' | 'skill_verifications'>;

const misses = (doc: SkillFields, controlled: readonly ControlledSkill[]) =>
	skillsMissingReview(doc.skills ?? [], doc.skill_verifications, controlled).length > 0;

/** How many volunteers of the shelter still miss an entry; reads no personal data. */
export async function countMissingReviews(
	dbName: string,
	controlled: readonly ControlledSkill[]
): Promise<number> {
	if (controlled.length === 0) return 0;
	let count = 0;
	let bookmark: string | null = null;
	for (;;) {
		const page: { docs: SkillFields[]; bookmark: string | null } = await findDocsPage<SkillFields>(
			dbName,
			{
				selector: missingReviewSelector(controlled),
				fields: ['_id', 'skills', 'skill_verifications'],
				limit: COUNT_PAGE,
				...(bookmark ? { bookmark } : {})
			}
		);
		count += page.docs.filter((doc) => misses(doc, controlled)).length;
		bookmark = page.bookmark;
		if (page.docs.length < COUNT_PAGE || !bookmark) return count;
	}
}

/**
 * Writes the missing entries, 50 documents at a time by `_rev`. `onFilled` gets the number written
 * by each batch. Returns how many documents still could not be written; a network failure throws.
 */
export async function topUpSkillReviews(
	dbName: string,
	controlled: readonly ControlledSkill[],
	onFilled: (count: number) => void
): Promise<number> {
	if (controlled.length === 0) return 0;
	let failed = 0;
	for (let pass = 0; pass < MAX_PASSES; pass++) {
		failed = 0;
		let bookmark: string | null = null;
		for (;;) {
			const page: { docs: Volunteer[]; bookmark: string | null } = await findDocsPage<Volunteer>(
				dbName,
				{
					selector: missingReviewSelector(controlled),
					limit: TOP_UP_BATCH,
					...(bookmark ? { bookmark } : {})
				}
			);
			const changed = page.docs
				.filter((doc) => misses(doc, controlled))
				.map((doc) =>
					touch({
						...doc,
						skill_verifications: withPendingSkillReviews(
							doc.skills,
							doc.skill_verifications,
							controlled
						)
					})
				);
			const outcomes = await bulkDocsDetailed(dbName, changed);
			const written = outcomes.filter((outcome) => outcome.ok).length;
			failed += outcomes.length - written;
			if (written > 0) onFilled(written);
			bookmark = page.bookmark;
			if (page.docs.length < TOP_UP_BATCH || !bookmark) break;
		}
		if (failed === 0) return 0;
	}
	return failed;
}
