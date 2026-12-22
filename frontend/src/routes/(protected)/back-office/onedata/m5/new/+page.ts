import { redirect } from '@sveltejs/kit';
import { referralCreatePath } from '$lib/features/referrals';
import type { PageLoad } from './$types';

// CR-274 FR-6: the M5 create form now lives under "ส่งผู้ป่วยไปโรงพยาบาล".
export const load = (() => {
	redirect(308, referralCreatePath({ task: 'hospital', channel: 'm5' }));
}) satisfies PageLoad;
