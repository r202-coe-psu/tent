/**
 * GET /api/back-office/shelter/deleted — soft-deleted shelters, newest first (CR-277 FR-6, FR-20).
 * System admin only. Hard-deleted shelters (tombstones) are not listed.
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireSystemAdmin, serviceOrHttpError } from '$lib/server/couch-admin';
import { listDeletedShelters } from '$lib/server/shelter-soft-delete';

export const prerender = false;

export const GET: RequestHandler = async ({ request }) => {
	try {
		await requireSystemAdmin(request.headers.get('cookie'));
		return json(await listDeletedShelters(), { headers: { 'cache-control': 'no-store' } });
	} catch (e) {
		return serviceOrHttpError(e);
	}
};
