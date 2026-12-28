import { describe, expect, it } from 'vitest';
import {
	highlightParts,
	isShelterFull,
	isShelterSearchQuery,
	pickableShelters,
	recommendShelters,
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

describe('highlightParts', () => {
	it('marks every case-insensitive match', () => {
		expect(highlightParts('Hat Yai School HAT', 'hat')).toEqual([
			{ text: 'Hat', match: true },
			{ text: ' Yai School ', match: false },
			{ text: 'HAT', match: true }
		]);
	});

	it('returns the text unmarked for an empty query or no match', () => {
		expect(highlightParts('หาดใหญ่', ' ')).toEqual([{ text: 'หาดใหญ่', match: false }]);
		expect(highlightParts('หาดใหญ่', 'สงขลา')).toEqual([{ text: 'หาดใหญ่', match: false }]);
		expect(highlightParts('', 'x')).toEqual([]);
	});
});

describe('recommendShelters', () => {
	const shelter = (
		code: string,
		occupied: number | null,
		distanceKm: number | null = null,
		available: number | null = 10
	) => ({ code, status: 'OPEN', available, occupied, distanceKm });

	it('picks the three busiest shelters without location', () => {
		const shelters = [
			shelter('A', 5),
			shelter('B', 40),
			shelter('C', null),
			shelter('D', 12),
			shelter('E', 30)
		];
		expect(recommendShelters(shelters, 'occupancy').map((s) => s.code)).toEqual(['B', 'E', 'D']);
	});

	it('picks the three nearest shelters with location, busiest first on a tie', () => {
		const shelters = [
			shelter('A', 50, 9),
			shelter('B', 1, 2),
			shelter('C', 3, null),
			shelter('D', 4, 5),
			shelter('E', 8, 5)
		];
		expect(recommendShelters(shelters, 'distance').map((s) => s.code)).toEqual(['B', 'E', 'D']);
	});

	it('never recommends a full or refused shelter', () => {
		const shelters = [
			shelter('A', 99, null, 0),
			{ ...shelter('B', 80), status: 'FULL' },
			shelter('C', 70),
			shelter('D', 60)
		];
		expect(recommendShelters(shelters, 'occupancy', ['C']).map((s) => s.code)).toEqual(['D']);
	});
});
