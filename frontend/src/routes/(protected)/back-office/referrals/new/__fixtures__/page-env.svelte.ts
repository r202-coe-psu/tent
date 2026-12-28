import type { ReferralCreateStep } from '$lib/features/referrals';

/** Reactive stand-ins for the page data, `$app/state` and the M5 status query (page.dom.test.ts). */
class PageEnv {
	step = $state.raw<ReferralCreateStep>({ kind: 'pick', options: [], selected: null });
	navigatingTo = $state<{ url: URL } | null>(null);
	m5State = $state<string | undefined>(undefined);
	statusFailed = $state(false);
}

export const pageEnv = new PageEnv();
