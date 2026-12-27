import { referralRepository, type Referral } from '$lib/features/referrals';

const REFERRAL_PAGE_SIZE = 200;

/** Referrals this shelter sent that still wait for an answer, every page of them. */
export async function listSentReferrals(): Promise<Referral[]> {
	const referrals: Referral[] = [];
	let bookmark: string | null | undefined;
	let hasMore = true;
	while (hasMore) {
		const page = await referralRepository().listPage({
			direction: 'outgoing',
			status: 'sent',
			sort: 'created_at_asc',
			limit: REFERRAL_PAGE_SIZE,
			...(bookmark ? { bookmark } : {})
		});
		referrals.push(...page.items);
		// No new bookmark = nothing further to read, whatever the page says.
		hasMore = page.hasMore && !!page.bookmark && page.bookmark !== bookmark;
		bookmark = page.bookmark;
	}
	return referrals;
}
