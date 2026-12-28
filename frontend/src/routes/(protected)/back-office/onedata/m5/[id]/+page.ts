import { redirect } from '@sveltejs/kit';
import { referralBatchPath } from '$lib/features/referrals';
import type { PageLoad } from './$types';

// CR-274 FR-5 / FR-6 (D-3): one batch URL; same `id`, same `ReferralBatchView`.
export const load = (({ params }) => {
	redirect(308, referralBatchPath(params.id));
}) satisfies PageLoad;
