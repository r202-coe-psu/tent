import { describe, expect, it } from 'vitest';
import { HOUSEHOLD_TABS, isHouseholdTab, parseHouseholdTab } from './household-profile-tabs';

describe('household profile tabs', () => {
	it('lists belongings, vehicles and pets as tabs of their own', () => {
		expect(HOUSEHOLD_TABS.map((t) => [t.id, t.label])).toEqual([
			['members', 'สมาชิก'],
			['address', 'ที่อยู่'],
			['assets', 'ทรัพย์สิน'],
			['vehicles', 'ยานพาหนะ'],
			['pets', 'สัตว์เลี้ยง'],
			['history', 'ประวัติ']
		]);
	});

	it('gives every tab its own colour and icon', () => {
		expect(new Set(HOUSEHOLD_TABS.map((t) => t.tone)).size).toBe(HOUSEHOLD_TABS.length);
		expect(new Set(HOUSEHOLD_TABS.map((t) => t.icon)).size).toBe(HOUSEHOLD_TABS.length);
	});
});

describe('household profile ?tab=', () => {
	it.each(['members', 'address', 'assets', 'vehicles', 'pets', 'history'])(
		'opens the %s tab it names',
		(id) => {
			expect(parseHouseholdTab(id)).toBe(id);
			expect(isHouseholdTab(id)).toBe(true);
		}
	);

	it.each([null, undefined, '', 'health', 'MEMBERS'])('falls back to members for %s', (raw) => {
		expect(parseHouseholdTab(raw)).toBe('members');
		expect(isHouseholdTab(raw)).toBe(false);
	});
});
