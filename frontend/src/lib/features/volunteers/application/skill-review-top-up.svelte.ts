/**
 * skill-review-top-up.svelte.ts — runs the top-up of missing review entries for the shelters a
 * catalog covers, and holds only its progress (CR-281 part E).
 */
import { NotFoundError } from '$lib/utils/errors';
import { readControlledSkills } from '../data/controlled-skills.remote';
import { countMissingReviews, topUpSkillReviews } from '../data/skill-review-top-up.remote';
import type { ControlledSkill } from '../domain/skill-review';

export type TopUpPhase = 'idle' | 'checking' | 'check_failed' | 'missing' | 'running' | 'failed';

interface ShelterWork {
	code: string;
	controlled: ControlledSkill[];
	missing: number;
}

const dbOf = (shelterCode: string) => `shelter_${shelterCode.toLowerCase()}`;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'เกิดข้อผิดพลาด');

export class SkillReviewTopUpRun {
	phase = $state<TopUpPhase>('idle');
	filled = $state(0);
	total = $state(0);
	message = $state('');
	/** Checks and runs take turns: a save during one gets its own run, and its own result. */
	#tail: Promise<unknown> = Promise.resolve();

	/** `shelters` is read when a run starts: one shelter, or all of them for the central catalog. */
	constructor(private readonly shelters: () => readonly string[] | Promise<readonly string[]>) {}

	#enqueue<T>(job: () => Promise<T>): Promise<T> {
		const turn = this.#tail.then(job);
		this.#tail = turn;
		return turn;
	}

	/** Count who misses an entry; a page closed half-way is offered "เติมต่อ" from here. */
	async #check(): Promise<ShelterWork[]> {
		this.phase = 'checking';
		this.message = '';
		const work: ShelterWork[] = [];
		const problems: string[] = [];
		for (const code of await this.shelters()) {
			try {
				const controlled = await readControlledSkills(code);
				const missing = await countMissingReviews(dbOf(code), controlled);
				if (missing > 0) work.push({ code, controlled, missing });
			} catch (error) {
				// A shelter whose database is not there yet has no volunteers to fill.
				if (error instanceof NotFoundError) continue;
				problems.push(`${code}: ${messageOf(error)}`);
			}
		}
		if (problems.length > 0) this.message = problems.join(' · ');
		this.filled = 0;
		this.total = work.reduce((sum, shelter) => sum + shelter.missing, 0);
		return work;
	}

	check(): Promise<void> {
		return this.#enqueue(async () => {
			try {
				await this.#check();
				this.phase = this.total > 0 ? 'missing' : this.message ? 'check_failed' : 'idle';
			} catch (error) {
				this.message = messageOf(error);
				this.phase = 'check_failed';
			}
		});
	}

	/** Fill every missing entry. Resolves to the number filled, or `null` when some are left. */
	run(): Promise<number | null> {
		return this.#enqueue(async () => {
			try {
				const work = await this.#check();
				const problems = this.message ? [this.message] : [];
				if (work.length > 0) this.phase = 'running';
				for (const { code, controlled } of work) {
					try {
						const left = await topUpSkillReviews(dbOf(code), controlled, (count) => {
							this.filled += count;
							// Someone may have been added since the count.
							this.total = Math.max(this.total, this.filled);
						});
						if (left > 0) problems.push(`${code}: บันทึกไม่ได้ ${left} คน`);
					} catch (error) {
						problems.push(`${code}: ${messageOf(error)}`);
					}
				}
				this.message = problems.join(' · ');
			} catch (error) {
				this.message = messageOf(error);
			}
			this.phase = this.message ? 'failed' : 'idle';
			return this.message ? null : this.filled;
		});
	}
}
