import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { authorizeSession, serviceOrHttpError } from '$lib/server/couch-admin';
import { auditShelterScope } from '$lib/server/audit-log-scope';
import { listAuditActors } from '$lib/server/user-service';

export const prerender = false;

/** GET ?shelter_code= — names for the actor filter, in the same scope as the log itself. */
export const GET: RequestHandler = async ({ request, url }) => {
	try {
		const caller = await authorizeSession(request.headers.get('cookie'));
		const requested = url.searchParams.get('shelter_code')?.trim() || undefined;
		const actors = await listAuditActors(auditShelterScope(caller, requested));
		return json(actors, { headers: { 'cache-control': 'no-store, max-age=0' } });
	} catch (e) {
		return serviceOrHttpError(e);
	}
};
