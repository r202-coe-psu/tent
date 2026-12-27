import { describe, expect, it } from 'vitest';
import type { MealPlan, MealService, MealServiceReceipt, MealSession } from '$lib/features/kitchen';
import { mealCard } from './meal-card';

const TODAY = '2026-12-26';

const session = (meal: string, target: number, over = {}) =>
	({
		_id: `meal_session:${meal}`,
		date: TODAY,
		meal,
		status: 'active',
		target_headcount: { total: target },
		...over
	}) as unknown as MealSession;
const plan = (meal: string, target: number, over = {}) =>
	({
		_id: `meal_plan:${meal}-${target}`,
		date: TODAY,
		meal,
		status: 'confirmed',
		headcount: { total: 0 },
		allocated_target: target,
		meal_session_id: `meal_session:${meal}`,
		...over
	}) as unknown as MealPlan;
const service = (meal: string, over = {}) =>
	({
		_id: `meal_service:${meal}`,
		date: TODAY,
		meal,
		served: 0,
		...over
	}) as unknown as MealService;
const rejected = (meal: string) =>
	({ meal_service_id: `meal_service:${meal}`, outcome: 'rejected' }) as MealServiceReceipt;

const card = (over: Partial<Parameters<typeof mealCard>[0]>) =>
	mealCard({ sessions: [], plans: [], services: [], receipts: [], today: TODAY, ...over });

describe('mealCard (FR-MCR-77..79)', () => {
	it('shows the first meal of today the kitchen has not served, plan against target', () => {
		expect(
			card({
				sessions: [session('dinner', 1300), session('lunch', 1248), session('breakfast', 1200)],
				plans: [plan('lunch', 800), plan('lunch', 400), plan('dinner', 1300)],
				services: [service('breakfast')]
			})
		).toEqual({
			kind: 'planned',
			meal: 'lunch',
			sessionId: 'meal_session:lunch',
			quantity: 1200,
			target: 1248,
			short: 48
		});
	});

	it('does not count a service that was rejected at receipt', () => {
		expect(
			card({
				sessions: [session('breakfast', 10), session('lunch', 10)],
				services: [service('breakfast')],
				receipts: [rejected('breakfast')]
			})
		).toMatchObject({ kind: 'planned', meal: 'breakfast' });
	});

	it('uses the headcount of a plan with no allocated target', () => {
		expect(
			card({
				sessions: [session('lunch', 100)],
				plans: [plan('lunch', 0, { allocated_target: undefined, headcount: { total: 90 } })]
			})
		).toMatchObject({ quantity: 90, short: 10 });
	});

	it('is never short when the plan is above the target', () => {
		expect(card({ sessions: [session('lunch', 100)], plans: [plan('lunch', 120)] })).toMatchObject({
			short: 0
		});
	});

	it('shows what the kitchen made for the latest meal once every meal is served', () => {
		expect(
			card({
				sessions: [session('breakfast', 100), session('lunch', 100)],
				services: [
					service('breakfast', { actual_yield: 100 }),
					service('lunch', { actual_yield: 70 }),
					service('lunch', { _id: 'meal_service:lunch-2', served: 20 })
				]
			})
		).toEqual({
			kind: 'served',
			meal: 'lunch',
			sessionId: 'meal_session:lunch',
			quantity: 90,
			target: 100,
			short: 10
		});
	});

	it('has no meal when today has only a snack, a cancelled meal or another day', () => {
		expect(
			card({
				sessions: [
					session('snack', 50),
					session('lunch', 50, { status: 'cancelled' }),
					session('dinner', 50, { date: '2026-12-27' })
				]
			})
		).toEqual({ kind: 'none' });
	});
});
