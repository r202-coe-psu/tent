/**
 * skill-review-top-up.svelte.ts — runs the top-up of missing review entries for the shelters a
 * catalog covers, and holds only its progress (CR-281 part E).
 */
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
	#again = false;

	/** `shelters` is read when a run starts: one shelter, or all of them for the central catalog. */
	constructor(private readonly shelters: () => readonly string[] | Promise<readonly string[]>) {}

	get busy() {
		return this.phase === 'checking' || this.phase === 'running';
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
				problems.push(`${code}: ${messageOf(error)}`);
			}
		}
		if (problems.length > 0) this.message = problems.join(' · ');
		this.filled = 0;
		this.total = work.reduce((sum, shelter) => sum + shelter.missing, 0);
		return work;
	}

	async check(): Promise<void> {
		if (this.busy) return;
		try {
			await this.#check();
			this.phase = this.total > 0 ? 'missing' : this.message ? 'check_failed' : 'idle';
		} catch (error) {
			this.message = messageOf(error);
			this.phase = 'check_failed';
		}
		if (this.#again) await this.run();
	}

	/**
	 * Fill every missing entry. Resolves to the number filled, or `null` when some are left. Asked
	 * for again while busy (a second save), it starts over once the current pass ends.
	 */
	async run(): Promise<number | null> {
		if (this.busy) {
			this.#again = true;
			return 0;
		}
		let filledInAll = 0;
		do {
			this.#again = false;
			try {
				const work = await this.#check();
				const problems = this.message ? [this.message] : [];
				if (work.length > 0) this.phase = 'running';
				for (const { code, controlled } of work) {
					try {
						const left = await topUpSkillReviews(dbOf(code), controlled, (count) => {
							this.filled += count;
							filledInAll += count;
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
		} while (this.#again);
		this.phase = this.message ? 'failed' : 'idle';
		return this.message ? null : filledInAll;
	}
}
