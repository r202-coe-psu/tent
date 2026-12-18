import { describe, expect, it } from 'vitest';
import {
	isShelterFull,
	isShelterSearchQuery,
	pickableShelters,
	visibleShelterCount
} from './shelter-picker';

describe('isShelterSearchQuery', () => {
	it('needs at least two characters after trimming', () => {
		expect(isShelterSearchQuery('ห')).toBe(false);
		expect(isShelterSearchQuery(' ห ')).toBe(false);
		expect(isShelterSearchQuery('หา')).toBe(true);
	});
});

describe('pickableShelters', () => {
	const base = { status: 'OPEN', accepts_pre_registration: true, is_external: false };

	it('keeps open shelters that take pre-registration and run in this system', () => {
		const shelters = [
			{ ...base, code: 'A' },
			{ ...base, code: 'B', accepts_pre_registration: false },
			{ ...base, code: 'C', status: 'CLOSED' },
			{ ...base, code: 'D', is_external: true },
			{ ...base, code: 'E', status: 'FULL' }
		];
		expect(pickableShelters(shelters).map((s) => s.code)).toEqual(['A', 'E']);
	});
});

describe('isShelterFull', () => {
	it('treats FULL status, no places left or a refused code as full', () => {
		expect(isShelterFull({ code: 'A', status: 'FULL', available: 5 })).toBe(true);
		expect(isShelterFull({ code: 'A', status: 'OPEN', available: 0 })).toBe(true);
		expect(isShelterFull({ code: 'A', status: 'OPEN', available: 5 }, ['A'])).toBe(true);
		expect(isShelterFull({ code: 'A', status: 'OPEN', available: null })).toBe(false);
	});
});

describe('visibleShelterCount', () => {
	it('shows ten per page and never more than found', () => {
		expect(visibleShelterCount(25, 1)).toBe(10);
		expect(visibleShelterCount(25, 2)).toBe(20);
		expect(visibleShelterCount(25, 3)).toBe(25);
		expect(visibleShelterCount(4, 1)).toBe(4);
		expect(visibleShelterCount(4, 0)).toBe(4);
	});
});
