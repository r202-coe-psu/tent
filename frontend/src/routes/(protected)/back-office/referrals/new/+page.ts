import { redirect } from '@sveltejs/kit';
import { referralTypesForRoles, resolveReferralCreateStep } from '$lib/features/referrals';
import { authStore } from '$lib/stores/auth.svelte';
import { getShelterCode } from '$lib/db/shelter';
import type { PageLoad } from './$types';

// CR-274 §1: one page, the step lives in `?task=` / `?dispatch_mode=`, so refresh stays put.
// An unknown value or a task the role may not use goes back to the task step; the BFF still
// answers 403 on a referral type the role may not create.
export const load = (async ({ parent, url }) => {
	await parent(); // `requireReferralAccess` has loaded the session
	const allowed = referralTypesForRoles(authStore.user?.roles ?? [], getShelterCode());
	const step = resolveReferralCreateStep(url.searchParams, allowed);
	if (step.kind === 'redirect') redirect(307, step.to);
	const multiTask = allowed === null || allowed.includes('capacity');
	return { step, multiTask };
}) satisfies PageLoad;
