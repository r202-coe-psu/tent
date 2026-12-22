import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	authorizeDonation,
	findDonationByQuery,
	isInCallerScope,
	routeErrorResponse
} from '$lib/server/donation-intake';
import { fetchDocs } from '$lib/server/donation-docs';
import { adminRaw } from '$lib/server/couch-admin';
import { isAuditEntry, type AuditEntry } from '$lib/features/shared';

/** Entries of one donation; a shelter without the view (external, CR-252) is read whole. */
async function donationAudits(dbName: string, donationId: string): Promise<AuditEntry[]> {
	const params = new URLSearchParams({
		include_docs: 'true',
		startkey: JSON.stringify(['donation', donationId]),
		endkey: JSON.stringify(['donation', donationId, {}])
	});
	const res = await adminRaw(`/${dbName}/_design/app/_view/audit_by_target?${params}`, 'GET');
	if (res.status >= 400) return fetchDocs<AuditEntry>(dbName, 'audit:');
	const rows = (res.data as { rows?: { doc?: AuditEntry | null }[] } | null)?.rows ?? [];
	return rows.flatMap((row) => (row.doc ? [row.doc] : []));
}

/**
 * Audit trail of one donation — T-16 Deliverable 4 ("Audit trail query"), DoD 5.
 *
 * Read-only, staff-scoped (FR-33 "ดู": SA · shelter_manager scope · warehouse_staff
 * scope). The public transparency report over the same data is T-24 (R3) — audit and
 * stock_ledger are deliberately NOT projected to the public plane
 * (couchdb-mongodb-sync.md §5), so this surface stays behind the staff session.
 */
export const GET: RequestHandler = async ({ params, request }) => {
	try {
		const caller = await authorizeDonation(request.headers.get('cookie'));
		const { query } = params;
		if (!query) {
			return json({ success: false, error: 'Query parameter is required' }, { status: 400 });
		}

		const found = await findDonationByQuery(query);
		if (!found) {
			return json({ success: false, error: 'Donation not found' }, { status: 404 });
		}
		if (!isInCallerScope(caller, found.donation)) {
			return json({ success: false, error: 'Forbidden' }, { status: 403 });
		}

		const entries = (await donationAudits(found.dbName, found.donation._id))
			.filter(isAuditEntry)
			.filter((a) => a.target_type === 'donation' && a.target_id === found.donation._id)
			.sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));

		return json({
			success: true,
			donation: { booking_ref: found.donation.booking_ref, status: found.donation.status },
			audits: entries.map((a) => ({
				action: a.action,
				reason: a.reason,
				occurred_at: a.occurred_at,
				created_by: a.created_by,
				context: a.context ?? {}
			}))
		});
	} catch (e) {
		const { message, status } = routeErrorResponse(e);
		return json({ success: false, error: message }, { status });
	}
};
