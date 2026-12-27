import { describe, expect, it } from 'vitest';
import { occupancyCard } from './occupancy-card';

const people = (over = {}) => ({
	in_shelter: 0,
	temporary_leave: 0,
	pre_registered: 0,
	kiosk_registered: 0,
	arriving: 0,
	...over
});

describe('occupancyCard (FR-MCR-74..76)', () => {
	it('counts people on temporary leave as staying', () => {
		const card = occupancyCard(people({ in_shelter: 1248, temporary_leave: 12 }), 1500);
		expect(card).toMatchObject({ staying: 1260, capacity: 1500, free: 240, level: 'warning' });
	});

	it('holds a place for kiosk registrations and arrivals, not for people registered ahead', () => {
		const card = occupancyCard(
			people({
				in_shelter: 1248,
				temporary_leave: 12,
				kiosk_registered: 10,
				arriving: 30,
				pre_registered: 25
			}),
			1500
		);
		expect(card).toMatchObject({ staying: 1260, held: 40, free: 200, preRegistered: 25 });
	});

	it('takes the level from people staying, leave included', () => {
		expect(occupancyCard(people({ in_shelter: 75, temporary_leave: 5 }), 100).level).toBe(
			'warning'
		);
		expect(occupancyCard(people({ in_shelter: 75, arriving: 25 }), 100).level).toBe('normal');
	});

	it.each([
		[79, 'normal'],
		[80, 'warning'],
		[99, 'warning'],
		[100, 'full'],
		[101, 'full']
	])('%i people of 100 is %s', (in_shelter, level) => {
		expect(occupancyCard(people({ in_shelter }), 100).level).toBe(level);
	});

	it('never shows fewer than 0 free places', () => {
		expect(occupancyCard(people({ in_shelter: 95, temporary_leave: 10 }), 100).free).toBe(0);
	});

	it.each([0, null, undefined])('has no level and no free places when capacity is %s', (cap) => {
		expect(occupancyCard(people({ in_shelter: 5 }), cap)).toMatchObject({
			staying: 5,
			capacity: null,
			free: null,
			level: 'unknown'
		});
	});
});
