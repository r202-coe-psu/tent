import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { authorizeUserWrite, serviceError, ServiceError } from '$lib/server/couch-admin';
import { readDeletionHistory } from '$lib/server/user-service';

// The close / restore history of a live account (#1681 FR-23, FR-24): system admin, or the manager
// of a shelter the account holds a role in. Kept off `GET /api/v1/users` so the list never carries it.
export const prerender = false;

/** GET ?name= — `{ history }`, newest first. */
export const GET: RequestHandler = async ({ request, url }) => {
	try {
		const caller = await authorizeUserWrite(
			request.headers.get('cookie'),
			url.searchParams.get('shelter_code')?.trim() || null
		);
		const name = url.searchParams.get('name')?.trim();
		if (!name) throw new ServiceError('VALIDATION', 'name is required');
		return json({ history: await readDeletionHistory(name, caller) });
	} catch (e) {
		return serviceError(e);
	}
};
