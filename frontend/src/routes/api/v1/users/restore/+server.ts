import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	assertCanGrant,
	authorizeUserWrite,
	serviceError,
	ServiceError
} from '$lib/server/couch-admin';
import { readDeletedUser, restoreUser } from '$lib/server/user-service';
import { recordAuditedWrites } from '$lib/server/audit-log';
import { assertUsersWritable } from '$lib/server/edge-mode';
import { AUDIT_EVENTS, auditShelterCodesFromRoles } from '$lib/features/audit-log/server';
import { assertVolunteerVerifiedForAccess } from '$lib/features/volunteers/server/volunteer-access-grant';

// Restore a soft-deleted account under its own name (#1681, amends CR-171 FR-6). System admin, or
// the manager of a shelter the account was in; the service enforces that scope.
export const prerender = false;

/** The shelter the request works in (`?shelter_code=`, #477), as on `/api/v1/users`. */
const requestedShelter = (url: URL): string | null =>
	url.searchParams.get('shelter_code')?.trim() || null;

/** GET ?name= — `{ deleted }`: the deleted account the caller may restore, else `null` (FR-11). */
export const GET: RequestHandler = async ({ request, url }) => {
	try {
		const caller = await authorizeUserWrite(request.headers.get('cookie'), requestedShelter(url));
		const name = url.searchParams.get('name')?.trim();
		if (!name) throw new ServiceError('VALIDATION', 'name is required');
		return json({ deleted: await readDeletedUser(name, caller) });
	} catch (e) {
		return serviceError(e);
	}
};

/** POST `{ name, roles, password }` — restore the account with these roles (FR-12, FR-13). */
export const POST: RequestHandler = async ({ request, url }) => {
	try {
		const caller = await authorizeUserWrite(request.headers.get('cookie'), requestedShelter(url));
		const body = (await request.json().catch(() => ({}))) as {
			name?: unknown;
			roles?: unknown;
			password?: unknown;
		};
		const name = typeof body.name === 'string' ? body.name.trim() : '';
		if (!name) throw new ServiceError('VALIDATION', 'name is required');
		const roles = Array.isArray(body.roles)
			? body.roles.filter((r): r is string => typeof r === 'string')
			: [];
		const password = typeof body.password === 'string' ? body.password : '';
		assertCanGrant(caller, roles);
		assertUsersWritable();
		const { before, after, record } = await restoreUser(name, { roles, password }, caller, {
			verifyVolunteerRoles: assertVolunteerVerifiedForAccess
		});
		await recordAuditedWrites(
			{
				actor: caller.name,
				event: AUDIT_EVENTS.userRestored,
				action: 'update',
				entityType: 'user',
				entityId: name,
				label: after?.display_name ?? before?.display_name ?? null,
				before,
				after,
				reason: record.deleted_reason
			},
			auditShelterCodesFromRoles(roles)
		);
		return json({ ok: true });
	} catch (e) {
		return serviceError(e);
	}
};
