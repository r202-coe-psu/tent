import { redirect } from '@sveltejs/kit';
import { buildReferralListHref } from '$lib/features/referrals';
import type { PageLoad } from './$types';

// CR-274 FR-6: the OneData M5 list folded into the referral list, filtered to the M5 channel.
// The channel only applies under the hospital type (D-11), so the type rides along.
// The target route runs its own guard (`requireReferralAccess`).
export const load = (() => {
	redirect(308, buildReferralListHref({ referralType: 'medical-emergency', channel: 'm5' }));
}) satisfies PageLoad;
