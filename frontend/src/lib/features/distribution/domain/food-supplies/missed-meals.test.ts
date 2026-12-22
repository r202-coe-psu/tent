import { describe, expect, it } from 'vitest';
import { missedMealsToday } from './missed-meals';
import type { CoverageLog } from './meal-coverage';

// 2026-12-12 14:00 Asia/Bangkok
const NOW = new Date('2026-12-12T07:00:00.000Z');

const log = (extra: Partial<CoverageLog> = {}): CoverageLog => ({
	recipient_type: 'evacuee',
	recipient_id: 'evacuee:A',
	meal: 'lunch',
	status: 'fulfilled',
	is_returnable: false,
	distributed_at: '2026-12-12T05:00:00.000Z',
	distributed_by: 'user:counter',
	qty: '1',
	...extra
});

const ALL = ['breakfast', 'lunch', 'dinner'] as const;

describe('missedMealsToday', () => {
	it('lists the served meals with no record today and shows the banner at two or more', () => {
		const result = missedMealsToday({ logs: [log({ meal: 'lunch' })], servedMeals: ALL, now: NOW });
		expect(result.missed).toEqual(['breakfast', 'dinner']);
		expect(result.show).toBe(true);
	});

	it('does not count a voided log, a loan or a log of another day', () => {
		const logs = [
			log({ meal: 'breakfast', status: 'voided' }),
			log({ meal: 'lunch', is_returnable: true, status: 'active' }),
			log({ meal: 'dinner', distributed_at: '2026-12-11T12:00:00.000Z' })
		];
		const result = missedMealsToday({ logs, servedMeals: ALL, now: NOW });
		expect(result.missed).toEqual(['breakfast', 'lunch', 'dinner']);
	});

	it('uses the Thai day: 00:30 Thai time today counts, 23:30 Thai time yesterday does not', () => {
		const logs = [
			log({ meal: 'breakfast', distributed_at: '2026-12-11T17:30:00.000Z' }),
			log({ meal: 'lunch', distributed_at: '2026-12-11T16:30:00.000Z' })
		];
		const result = missedMealsToday({ logs, servedMeals: ALL, now: NOW });
		expect(result.missed).toEqual(['lunch', 'dinner']);
	});

	it('counts a repeated meal once and ignores snacks', () => {
		const logs = [log({ meal: 'lunch' }), log({ meal: 'lunch' }), log({ meal: 'snack' })];
		const result = missedMealsToday({ logs, servedMeals: ALL, now: NOW });
		expect(result.missed).toEqual(['breakfast', 'dinner']);
	});

	it('never counts a meal that is not served yet as missed', () => {
		const result = missedMealsToday({ logs: [], servedMeals: ['breakfast', 'lunch'], now: NOW });
		expect(result.missed).toEqual(['breakfast', 'lunch']);
		expect(result.show).toBe(true);
	});

	it('shows nothing when fewer than two meals were served', () => {
		const result = missedMealsToday({ logs: [], servedMeals: ['breakfast'], now: NOW });
		expect(result.missed).toEqual(['breakfast']);
		expect(result.show).toBe(false);
	});

	it('shows nothing when only one served meal is missing', () => {
		const result = missedMealsToday({
			logs: [log({ meal: 'breakfast' })],
			servedMeals: ['breakfast', 'lunch'],
			now: NOW
		});
		expect(result.missed).toEqual(['lunch']);
		expect(result.show).toBe(false);
	});

	it('reports the latest counting record of any day as lastReceived', () => {
		const logs = [
			log({ meal: 'dinner', distributed_at: '2026-12-10T11:05:00.000Z' }),
			log({ meal: 'lunch', distributed_at: '2026-12-11T05:00:00.000Z' }),
			log({ meal: 'breakfast', distributed_at: '2026-12-12T09:00:00.000Z', status: 'voided' })
		];
		const result = missedMealsToday({ logs, servedMeals: ALL, now: NOW });
		expect(result.lastReceived).toEqual({ meal: 'lunch', at: '2026-12-11T05:00:00.000Z' });
	});

	it('orders timestamps by instant, whether or not they carry milliseconds', () => {
		const logs = [
			log({ meal: 'breakfast', distributed_at: '2026-12-11T05:00:00Z' }),
			log({ meal: 'dinner', distributed_at: '2026-12-11T05:00:00.500Z' })
		];
		const result = missedMealsToday({ logs, servedMeals: ALL, now: NOW });
		expect(result.lastReceived).toEqual({ meal: 'dinner', at: '2026-12-11T05:00:00.500Z' });
	});

	it('has no lastReceived without any counting record', () => {
		expect(missedMealsToday({ logs: [], servedMeals: ALL, now: NOW }).lastReceived).toBeUndefined();
	});
});
