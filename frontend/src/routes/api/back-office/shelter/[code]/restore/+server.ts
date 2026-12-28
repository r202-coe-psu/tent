/**
 * POST /api/back-office/shelter/[code]/restore — restore a soft-deleted shelter (CR-277 FR-6, FR-9).
 *
 * System admin only. The shelter comes back with its previous `operation_status`. 409 when it is
 * not deleted or was hard-deleted (tombstone); 404 unknown.
 */
import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireSystemAdmin, serviceOrHttpError } from '$lib/server/couch-admin';
import { restoreShelter } from '$lib/server/shelter-soft-delete';
import { recordAuditedWrite } from '$lib/server/audit-log';
import { AUDIT_EVENTS } from '$lib/features/audit-log/server';

export const prerender = false;

export const POST: RequestHandler = async ({ request, params }) => {
	try {
		const caller = await requireSystemAdmin(request.headers.get('cookie'));
		const code = params.code?.trim().toUpperCase();
		if (!code) error(400, { message: 'Missing code' });

		const { after } = await restoreShelter(code, caller.name);
		await recordAuditedWrite({
			actor: caller.name,
			event: AUDIT_EVENTS.shelterRestored,
			action: 'other',
			entityType: 'shelter',
			entityId: code,
			label: after.name ?? null,
			shelterCode: code
		});
		return json(
			{ ok: true, code, operation_status: after.operation_status ?? 'standby' },
			{ headers: { 'cache-control': 'no-store' } }
		);
	} catch (e) {
		return serviceOrHttpError(e);
	}
};
