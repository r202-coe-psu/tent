/**
 * GET /api/back-office/shelter/[code]/dashboard/donations?from=YYYY-MM-DD&to=YYYY-MM-DD
 *
 * Everything the "ของบริจาค" tab of the centre overview shows. The range (Asia/Bangkok days, both
 * included) drives the attendance, status, daily and export parts; the rest is the current state.
 *
 * The slips carry the donor's name, phone and plate in full, so shelter scope alone is not enough:
 * only the managers of this shelter and system admins may read it, and nothing may cache it. A
 * failed read is an error, never a page of zeros.
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	requireShelterManagerOrSA,
	ServiceError,
	serviceOrHttpError
} from '$lib/server/couch-admin';
import { fetchDocsStrict, readCurrentDonationPoints } from '$lib/server/donation-docs';
import { shelterDb } from '$lib/server/donation-intake';
import {
	buildDonationOverview,
	donationOverviewQuerySchema,
	type PublicDonationDoc
} from '$lib/features/donations/server';
import type { DonationCampaign, StockLedger } from '$lib/features/operations/server';

export const prerender = false;

export const GET: RequestHandler = async ({ params, request, url }) => {
	try {
		const { code } = params;
		await requireShelterManagerOrSA(request.headers.get('cookie'), code);

		const range = donationOverviewQuerySchema.safeParse(Object.fromEntries(url.searchParams));
		if (!range.success) {
			throw new ServiceError('VALIDATION', range.error.issues[0]?.message ?? 'Invalid date range');
		}

		const db = shelterDb(code);
		const [donations, campaigns, stockLedgers, points] = await Promise.all([
			fetchDocsStrict<PublicDonationDoc>(db, 'donation:'),
			fetchDocsStrict<DonationCampaign>(db, 'donation_campaign:'),
			fetchDocsStrict<StockLedger>(db, 'stock_ledger:'),
			readCurrentDonationPoints(code)
		]);

		const overview = buildDonationOverview({
			shelterCode: code,
			donations,
			campaigns,
			stockLedgers,
			points,
			range: range.data,
			now: Date.now()
		});
		return json(overview, { headers: { 'cache-control': 'no-store' } });
	} catch (e) {
		return serviceOrHttpError(e);
	}
};
