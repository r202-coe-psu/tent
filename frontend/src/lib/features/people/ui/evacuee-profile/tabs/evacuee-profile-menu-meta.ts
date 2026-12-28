import { getTranslation } from '$lib/utils/i18n';
import { EVACUEE_PROFILE_I18N } from '../../_constants/evacuee-profile.i18n';
import type { ProfileMenuMeta } from './evacuee-profile-tab-style';

/**
 * Data-driven parts of the mobile section menu (design MobileMenu): an amber allergy badge on the
 * health row and "สมาชิก N คน · ผู้ติดต่อฉุกเฉิน" on the family row. Rows without data get nothing.
 */
export function profileMenuMeta(
	counts: { allergyCount: number; memberCount: number },
	language: 'th' | 'en'
): ProfileMenuMeta {
	const t = getTranslation(EVACUEE_PROFILE_I18N, language).tabs;
	return {
		...(counts.allergyCount > 0
			? {
					health: {
						badge: { label: t.menuAllergyBadge(counts.allergyCount), tone: 'amber' as const }
					}
				}
			: {}),
		...(counts.memberCount > 0 ? { family: { sub: t.menuFamilySub(counts.memberCount) } } : {})
	};
}
