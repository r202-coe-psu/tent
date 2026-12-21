import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { authorizeSession, serviceOrHttpError } from '$lib/server/couch-admin';
import { auditShelterScope } from '$lib/server/audit-log-scope';
import { auditAuthorsIn } from '$lib/server/audit-log-reader';
import { AUDIT_CENTRAL_SCOPE } from '$lib/features/audit-log/server';
import { listAuditActors } from '$lib/server/user-service';

export const prerender = false;

/** GET ?shelter_code= — names for the actor filter, in the same scope as the log itself. */
export const GET: RequestHandler = async ({ request, url }) => {
	try {
		const caller = await authorizeSession(request.headers.get('cookie'));
		const requested = url.searchParams.get('shelter_code')?.trim() || undefined;
		const scope = auditShelterScope(caller, requested);
		// A shelter's filter names only the system admins who acted there, not every one of them.
		const shelter = scope && scope !== AUDIT_CENTRAL_SCOPE ? scope : undefined;
		const actors = await listAuditActors(
			scope,
			shelter ? (admins) => auditAuthorsIn(shelter, admins) : undefined
		);
		return json(actors, { headers: { 'cache-control': 'no-store, max-age=0' } });
	} catch (e) {
		return serviceOrHttpError(e);
	}
};
