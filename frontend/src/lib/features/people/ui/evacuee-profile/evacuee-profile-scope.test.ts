import { describe, expect, it } from 'vitest';
import { canAccessInShelter, profileShelterCode } from './evacuee-profile-scope';

describe('profileShelterCode', () => {
	it("prefers the evacuee's own shelter over the browsing context", () => {
		expect(profileShelterCode('sh002', 'SH001')).toBe('SH002');
	});

	it('falls back to the context shelter when the evacuee carries none', () => {
		expect(profileShelterCode(undefined, 'sh001')).toBe('SH001');
		expect(profileShelterCode(null, 'SH001')).toBe('SH001');
		expect(profileShelterCode('  ', 'SH001')).toBe('SH001');
	});

	it('is null when neither is known', () => {
		expect(profileShelterCode(undefined, null)).toBeNull();
	});
});

describe('canAccessInShelter', () => {
	const allowAnyone = () => true;

	it('runs the capability check for a known shelter', () => {
		expect(canAccessInShelter(['x'], 'SH001', () => true)).toBe(true);
		expect(canAccessInShelter(['x'], 'SH001', () => false)).toBe(false);
	});

	it('fails closed for a non-admin when the shelter is unknown', () => {
		expect(canAccessInShelter(['shelter_manager:SH009'], null, allowAnyone)).toBe(false);
	});

	it('still lets a system admin through when the shelter is unknown', () => {
		expect(canAccessInShelter(['system_admin'], null, allowAnyone)).toBe(true);
	});
});
