import { describe, expect, it } from 'vitest';
import { profileMenuMeta } from './evacuee-profile-menu-meta';

describe('profileMenuMeta', () => {
	it('badges the health row with the allergy count and counts household members on the family row', () => {
		const meta = profileMenuMeta({ allergyCount: 2, memberCount: 4 }, 'th');
		expect(meta.health).toEqual({ badge: { label: 'แพ้ 2', tone: 'amber' } });
		expect(meta.family).toEqual({ sub: 'สมาชิก 4 คน · ผู้ติดต่อฉุกเฉิน' });
	});

	it('adds nothing when there are no allergies and no household', () => {
		expect(profileMenuMeta({ allergyCount: 0, memberCount: 0 }, 'th')).toEqual({});
	});

	it('speaks English', () => {
		const meta = profileMenuMeta({ allergyCount: 1, memberCount: 1 }, 'en');
		expect(meta.health?.badge?.label).toBe('Allergies 1');
		expect(meta.family?.sub).toBe('1 member · Emergency contact');
	});
});
