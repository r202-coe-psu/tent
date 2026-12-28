import { describe, expect, it } from 'vitest';
import { HOLD_STAY_STATUSES, holdFromStatusCounts, staffAvailablePlaces } from './hold';

describe('hold (CR-283)', () => {
	it('is reserved plus everyone at the shelter, never pre_registered', () => {
		expect(HOLD_STAY_STATUSES).toEqual([
			'reserved',
			'kiosk_registered',
			'arriving',
			'active',
			'room_confirmed',
			'temporary_leave'
		]);
		expect(
			holdFromStatusCounts({ pre_registered: 50, reserved: 3, active: 4, checked_out: 9 })
		).toBe(7);
	});

	it('floors the available places at 0', () => {
		expect(staffAvailablePlaces(10, 7)).toBe(3);
		expect(staffAvailablePlaces(10, 12)).toBe(0);
	});
});
