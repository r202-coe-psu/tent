/**
 * POST /api/back-office/shelter/[code]/delete — soft delete (CR-277 FR-6..8).
 *
 * System admin only. 409 when the shelter still has people (with `total` + `by_status`, FR-7),
 * is already deleted or is being closed (FR-8); 404 unknown / hard-deleted.
 */
import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireSystemAdmin, serviceOrHttpError } from '$lib/server/couch-admin';
import { ShelterHasOccupantsError, softDeleteShelter } from '$lib/server/shelter-soft-delete';
import { recordAuditedWrite } from '$lib/server/audit-log';
import { AUDIT_EVENTS } from '$lib/features/audit-log/server';

export const prerender = false;

export const POST: RequestHandler = async ({ request, params }) => {
	try {
		const caller = await requireSystemAdmin(request.headers.get('cookie'));
		const code = params.code?.trim().toUpperCase();
		if (!code) error(400, { message: 'Missing code' });

		const { after } = await softDeleteShelter(code, caller.name);
		await recordAuditedWrite({
			actor: caller.name,
			event: AUDIT_EVENTS.shelterSoftDeleted,
			action: 'delete',
			entityType: 'shelter',
			entityId: code,
			label: after.name ?? null,
			shelterCode: code
		});
		return json(
			{ ok: true, code, deleted_at: after.deleted_at, deleted_by: after.deleted_by },
			{ headers: { 'cache-control': 'no-store' } }
		);
	} catch (e) {
		if (e instanceof ShelterHasOccupantsError) {
			return json(
				{
					error: { code: 'CONFLICT', message: e.message },
					total: e.total,
					by_status: e.by_status
				},
				{ status: 409, headers: { 'cache-control': 'no-store' } }
			);
		}
		return serviceOrHttpError(e);
	}
};
