import { servedMealOfLog } from './distribution-log';
import { COVERAGE_MEALS, MIN_MEALS_PER_DAY, type CoverageLog } from './meal-coverage';
import { thailandCalendarDay, type MealPeriod } from './shared';

export interface MissedMealsToday {
	/** Served main meals of today with no counting record, in coverage order. */
	missed: MealPeriod[];
	/** True when the person is short of at least `MIN_MEALS_PER_DAY` served meals (FR-MCR-63). */
	show: boolean;
	/** The latest counting main-meal record of any day, for the banner's "last received" line. */
	lastReceived?: { meal: MealPeriod; at: string };
}

/**
 * The served meals of today this person has no counting record for (CR-267 §9). `logs` are the
 * person's own logs (`recipient_id`), so whoever collected for them gets no credit (FR-MCR-05);
 * counting follows `servedMealOfLog`, and a repeated meal is one meal. A meal not served yet is
 * never missed (FR-MCR-12): fewer than `MIN_MEALS_PER_DAY` served meals shows nothing.
 */
export function missedMealsToday(input: {
	logs: readonly CoverageLog[];
	/** Meals already served today (`servedMealsOfDay`). */
	servedMeals: readonly MealPeriod[];
	now: Date;
}): MissedMealsToday {
	const today = thailandCalendarDay(input.now);
	const got = new Set<MealPeriod>();
	let lastReceived: MissedMealsToday['lastReceived'];
	for (const log of input.logs) {
		const meal = servedMealOfLog(log);
		if (!meal || !COVERAGE_MEALS.some((m) => m === meal)) continue;
		// By instant: ISO strings with and without milliseconds do not order as text.
		if (!lastReceived || Date.parse(log.distributed_at) > Date.parse(lastReceived.at)) {
			lastReceived = { meal, at: log.distributed_at };
		}
		if (thailandCalendarDay(log.distributed_at) === today) got.add(meal);
	}
	const missed = COVERAGE_MEALS.filter((m) => input.servedMeals.includes(m) && !got.has(m));
	return {
		missed,
		show: missed.length >= MIN_MEALS_PER_DAY,
		...(lastReceived ? { lastReceived } : {})
	};
}
