/**
 * GET /api/back-office/shelter/[code]/hard-delete-preview — what the hard-delete dialog lists
 * (CR-277 FR-23): how many accounts lose the shelter's roles.
 *
 * System admin only. Same gate as the delete: 404 unknown / hard-deleted, 409 not soft-deleted.
 */
import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireSystemAdmin, serviceOrHttpError } from '$lib/server/couch-admin';
import { previewShelterHardDelete } from '$lib/server/shelter-hard-delete';

export const prerender = false;

export const GET: RequestHandler = async ({ request, params }) => {
	try {
		await requireSystemAdmin(request.headers.get('cookie'));
		const code = params.code?.trim().toUpperCase();
		if (!code) error(400, { message: 'Missing code' });
		return json(await previewShelterHardDelete(code), {
			headers: { 'cache-control': 'no-store' }
		});
	} catch (e) {
		return serviceOrHttpError(e);
	}
};
