import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { adminRaw } from '$lib/server/couch-admin';
import {
	authorizeDonation,
	donationShelters,
	findDonationByQuery,
	isInCallerScope,
	listShelterCodes,
	routeErrorResponse,
	shelterDb
} from '$lib/server/donation-intake';
import {
	DonorIndexUnavailableError,
	DonorReadFailedError,
	readDonorDonations,
	readDonorProfileNames
} from '$lib/server/donor-profile';
import { hasDonorProfile, toDonorProfile } from '$lib/features/donations/server';
import { buildAuditEntry } from '$lib/features/shared/server';

export const prerender = false;

/** The `audit.reason` of a donor-profile view. */
const DONOR_PROFILE_VIEW_REASON = 'donor_profile_view';

/** The profile is personal data: never cached, by the browser or anything between. */
const NO_STORE = { 'Cache-Control': 'no-store' } as const;

const refuse = (status: number, error: string, error_code?: string) =>
	json(
		{ success: false, error, ...(error_code ? { error_code } : {}) },
		{ status, headers: NO_STORE }
	);

/** One audit row in the shelter's own database; `false` when it was not stored. */
async function recordView(actor: string, shelterCode: string, donationId: string) {
	const audit = buildAuditEntry({
		actor,
		shelterCode,
		action: 'other',
		entityType: 'donation',
		entityId: donationId,
		reason: DONOR_PROFILE_VIEW_REASON
	});
	try {
		const res = await adminRaw(`/${shelterDb(shelterCode)}/_bulk_docs`, 'POST', { docs: [audit] });
		const outcome = Array.isArray(res.data) ? (res.data as Array<{ ok?: boolean }>) : [];
		return res.status < 400 && outcome.length === 1 && outcome[0]?.ok === true;
	} catch {
		return false;
	}
}

/**
 * The donor behind ONE donation (#1749): every donation of the same phone number, in the
 * shelters where the caller holds a donation capability, with the contact in full.
 *
 * Addressed by a donation, never by the number or its hash — a hash of ten digits is reversed
 * by trying them all, and a URL ends up in logs and history. A `POST`, like `../contact`,
 * because every call writes audit rows: one in each shelter whose donations are shown, since the
 * audit log is kept per shelter. Fails closed — a row that cannot be written means 503 and no
 * profile, and a shelter that cannot be read means an error rather than a partial history.
 */
export const POST: RequestHandler = async ({ params, request }) => {
	try {
		const caller = await authorizeDonation(request.headers.get('cookie'));
		const { query } = params;
		if (!query) return refuse(400, 'Query parameter is required');

		// Not found is a 403 for a scoped caller, so the answer does not tell whether the
		// reference exists in a shelter they may not see (same as `../contact`).
		const scope = caller.isSA ? undefined : donationShelters(caller);
		const found = await findDonationByQuery(query, scope);
		if (!found) return caller.isSA ? refuse(404, 'Donation not found') : refuse(403, 'Forbidden');
		const { donation: opened } = found;
		if (!isInCallerScope(caller, opened)) return refuse(403, 'Forbidden');
		if (!hasDonorProfile(opened)) {
			return refuse(404, 'This donation has no donor profile', 'NO_DONOR_PROFILE');
		}

		const donations = await readDonorDonations(
			scope ?? (await listShelterCodes()),
			opened.donor.phone_hash
		);
		// The index may lag a donation just written: the opened one is always on its own profile.
		if (!donations.some((d) => d._id === opened._id)) donations.push(opened);
		const profile = toDonorProfile(donations, await readDonorProfileNames(donations));

		const auditTargets = new Map<string, string>();
		for (const slip of profile.slips) {
			if (!auditTargets.has(slip.shelter_code)) {
				auditTargets.set(slip.shelter_code, slip.donation_id);
			}
		}
		auditTargets.set(opened.shelter_code, opened._id);
		const recorded = await Promise.all(
			[...auditTargets].map(([code, id]) => recordView(caller.name, code, id))
		);
		if (recorded.includes(false)) {
			return refuse(503, 'Could not record the access', 'AUDIT_UNAVAILABLE');
		}

		return json({ success: true, profile }, { headers: NO_STORE });
	} catch (e) {
		if (e instanceof DonorIndexUnavailableError) {
			return refuse(503, 'DONATION_INDEX_UNAVAILABLE', 'DONATION_INDEX_UNAVAILABLE');
		}
		if (e instanceof DonorReadFailedError) return refuse(502, 'Could not read donations');
		const { message, status } = routeErrorResponse(e);
		return refuse(status, message);
	}
};
