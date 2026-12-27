import {
	mealServiceReceiptOutcome,
	type MealPeriod,
	type MealPlan,
	type MealService,
	type MealServiceReceipt,
	type MealSession
} from '$lib/features/kitchen';

/** Meals the overview follows, in serving order. A snack is not a meal of the day (FR-MCR-77). */
export const OVERVIEW_MEALS = [
	'breakfast',
	'lunch',
	'dinner'
] as const satisfies readonly MealPeriod[];

export type OverviewMeal = (typeof OVERVIEW_MEALS)[number];

export interface KitchenDocs {
	sessions: readonly MealSession[];
	plans: readonly MealPlan[];
	services: readonly MealService[];
	receipts: readonly MealServiceReceipt[];
}

/** One meal of one day: every session of that meal together. */
export interface MealOfDay {
	date: string;
	meal: OverviewMeal;
	sessionId: string;
	target: number;
	planned: number;
	plans: MealPlan[];
	/** Services not rejected at receipt; one is enough for "served" (FR-MCR-12). */
	services: MealService[];
	/** Still open and not served. */
	pending: boolean;
}

export const planQuantity = (plan: Pick<MealPlan, 'allocated_target' | 'headcount'>): number =>
	plan.allocated_target ?? plan.headcount.total;

export function mealsOfDay(docs: KitchenDocs, date: string): MealOfDay[] {
	const rejectedIds = new Set(
		docs.receipts
			.filter((receipt) => mealServiceReceiptOutcome(receipt) === 'rejected')
			.map((receipt) => receipt.meal_service_id)
	);
	return OVERVIEW_MEALS.flatMap((meal) => {
		const ofMeal = <T extends { date: string; meal: MealPeriod }>(rows: readonly T[]) =>
			rows.filter((row) => row.date === date && row.meal === meal);
		const sessions = ofMeal(docs.sessions).filter((session) => session.status !== 'cancelled');
		if (sessions.length === 0) return [];
		const sessionIds = new Set(sessions.map((session) => session._id));
		const plans = ofMeal(docs.plans).filter(
			(plan) => !plan.meal_session_id || sessionIds.has(plan.meal_session_id)
		);
		const services = ofMeal(docs.services).filter((service) => !rejectedIds.has(service._id));
		return [
			{
				date,
				meal,
				sessionId: sessions[0]._id,
				target: sessions.reduce((sum, session) => sum + session.target_headcount.total, 0),
				planned: plans.reduce((sum, plan) => sum + planQuantity(plan), 0),
				plans,
				services,
				pending: services.length === 0 && sessions.some((session) => session.status === 'active')
			}
		];
	});
}

export type MealCard =
	| { kind: 'none' }
	| {
			/** `planned` = not served yet, the quantity is the plan; `served` = what the kitchen made. */
			kind: 'planned' | 'served';
			meal: OverviewMeal;
			sessionId: string;
			quantity: number;
			target: number;
			short: number;
	  };

export function mealCard(input: KitchenDocs & { today: string }): MealCard {
	const meals = mealsOfDay(input, input.today);
	const next = meals.find((meal) => meal.pending);
	const shown = next ?? meals.findLast((meal) => meal.services.length > 0);
	if (!shown) return { kind: 'none' };
	const quantity = next
		? shown.planned
		: shown.services.reduce((sum, service) => sum + (service.actual_yield ?? service.served), 0);
	return {
		kind: next ? 'planned' : 'served',
		meal: shown.meal,
		sessionId: shown.sessionId,
		quantity,
		target: shown.target,
		short: Math.max(0, shown.target - quantity)
	};
}
