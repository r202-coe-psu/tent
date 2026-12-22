import { describe, expect, it } from 'vitest';
import { isHouseholdTab, parseHouseholdTab } from './household-profile-tabs';

describe('household profile ?tab=', () => {
	it.each(['members', 'address', 'assets', 'history'])('opens the %s tab it names', (id) => {
		expect(parseHouseholdTab(id)).toBe(id);
		expect(isHouseholdTab(id)).toBe(true);
	});

	it.each([null, undefined, '', 'health', 'MEMBERS'])('falls back to members for %s', (raw) => {
		expect(parseHouseholdTab(raw)).toBe('members');
		expect(isHouseholdTab(raw)).toBe(false);
	});
});
