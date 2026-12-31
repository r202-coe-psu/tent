import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	assertCanGrant,
	authorizeUserWrite,
	serviceError,
	ServiceError
} from '$lib/server/couch-admin';
import { requestedShelterParam } from '$lib/server/requested-shelter';
import {
	createOrMergeUser,
	deleteUser,
	listUsers,
	normalizeDeleteReason,
	updateUser
} from '$lib/server/user-service';
import { recordAuditedWrites } from '$lib/server/audit-log';
import { assertUsersWritable } from '$lib/server/edge-mode';
import {
	AUDIT_EVENTS,
	auditShelterCodesForRoleChange,
	auditShelterCodesFromRoles,
	computeAuditChanges
} from '$lib/features/audit-log/server';
import { validateProvisionedPassword } from '$lib/server/password-policy';
import { shelterCodesFromRoles } from '$lib/auth/roles';
import { assertVolunteerVerifiedForAccess } from '$lib/features/volunteers/server/volunteer-access-grant';

// Service plane `/api/v1/*` — dev BFF mirroring the canonical contract
// (api-contract.md §2/§3) so it is a drop-in swap for the future FastAPI.
// Holds CouchDB admin creds server-side; authorizes the caller by role first.
// Absent from the static prod build (a reverse proxy routes /api/v1/* → FastAPI).
export const prerender = false;

interface CreateUserBody {
	name?: unknown;
	password?: unknown;
	display_name?: unknown;
	roles?: unknown;
	personnel_type?: unknown;
	organization?: unknown;
	position?: unknown;
	phone?: unknown;
	email?: unknown;
	notes?: unknown;
	volunteer_id?: unknown;
	duty_window?: unknown;
	must_change_password?: unknown;
	affiliation_tags?: unknown;
	active?: unknown;
}

interface UpdateUserBody {
	name?: unknown;
	password?: unknown;
	display_name?: unknown;
	roles?: unknown;
	personnel_type?: unknown;
	organization?: unknown;
	position?: unknown;
	phone?: unknown;
	email?: unknown;
	notes?: unknown;
	volunteer_id?: unknown;
	duty_window?: unknown;
	active?: unknown;
	must_change_password?: unknown;
	affiliation_tags?: unknown;
	permanent_roles?: unknown;
}

/** POST — create a user (SA: any non-_admin; SM: own-shelter staff). */
export const POST: RequestHandler = async ({ request }) => {
	try {
		const caller = await authorizeUserWrite(
			request.headers.get('cookie'),
			requestedShelterParam(request)
		);
		const body = (await request.json().catch(() => ({}))) as CreateUserBody;

		const name = typeof body.name === 'string' ? body.name.trim() : '';
		const password = typeof body.password === 'string' ? body.password : '';
		const display_name = typeof body.display_name === 'string' ? body.display_name.trim() : '';
		const roles = Array.isArray(body.roles)
			? body.roles.filter((r): r is string => typeof r === 'string')
			: [];
		const personnel_type =
			body.personnel_type === 'volunteer' ? ('volunteer' as const) : ('staff' as const);
		const organization =
			typeof body.organization === 'string' && body.organization.trim().length > 0
				? body.organization.trim()
				: null;
		const position =
			typeof body.position === 'string' && body.position.trim().length > 0
				? body.position.trim()
				: null;
		const phone =
			typeof body.phone === 'string' && body.phone.trim().length > 0 ? body.phone.trim() : null;
		const email =
			typeof body.email === 'string' && body.email.trim().length > 0 ? body.email.trim() : null;
		const notes =
			typeof body.notes === 'string' && body.notes.trim().length > 0 ? body.notes.trim() : null;
		const volunteer_id =
			typeof body.volunteer_id === 'string' && body.volunteer_id.trim().length > 0
				? body.volunteer_id.trim()
				: null;
		const duty_window =
			typeof body.duty_window === 'object' && body.duty_window !== null
				? (body.duty_window as { start_ts: string; end_ts: string })
				: null;
		const affiliation_tags = Array.isArray(body.affiliation_tags)
			? body.affiliation_tags.filter((t): t is string => typeof t === 'string')
			: [];
		// CR-141 FR-23 — every provisioned account starts on a temporary password, so its owner
		// can link Google/ThaID on first login (`/login/link`) and must then pass force-setup.
		const must_change_password = true;
		// CR-221 A3-7 — an account may be created closed; it then gets a password nobody knows.
		const active = body.active === false ? false : undefined;

		if (name.length < 3) throw new ServiceError('VALIDATION', 'name must be at least 3 characters');
		const validPassword = validateProvisionedPassword(password, {
			phone,
			personnelType: personnel_type,
			mustChangePassword: must_change_password
		});
		if (display_name.length < 1)
			throw new ServiceError('VALIDATION', 'display_name must be at least 1 character');

		assertCanGrant(caller, roles);
		// An account linked to a volunteer profile needs the profile verified in the shelter it is
		// given roles in (CR-221 FR-3): the SA / SM grant path creates its account here.
		if (volunteer_id)
			await assertVolunteerVerifiedForAccess(shelterCodesFromRoles(roles), volunteer_id);
		assertUsersWritable();
		const result = await createOrMergeUser(
			{
				name,
				password: validPassword,
				display_name,
				roles,
				personnel_type,
				organization,
				position,
				phone,
				email,
				notes,
				volunteer_id,
				duty_window,
				must_change_password,
				affiliation_tags,
				active
			},
			caller,
			// A merge into an existing volunteer account checks that account's own profile (A1-7).
			{ verifyVolunteerRoles: assertVolunteerVerifiedForAccess }
		);
		await recordAuditedWrites(
			{
				actor: caller.name,
				event: result.merged ? AUDIT_EVENTS.userRolesChanged : AUDIT_EVENTS.userCreated,
				action: result.merged ? 'update' : 'create',
				entityType: 'user',
				entityId: name,
				label: result.after?.display_name ?? display_name,
				before: result.before,
				after: result.after
			},
			auditShelterCodesFromRoles(roles)
		);
		return json({ ok: true, merged: result.merged });
	} catch (e) {
		return serviceError(e);
	}
};

/** PUT — update a user (SA: any; SM: own-shelter staff). */
export const PUT: RequestHandler = async ({ request }) => {
	try {
		const caller = await authorizeUserWrite(
			request.headers.get('cookie'),
			requestedShelterParam(request)
		);
		const body = (await request.json().catch(() => ({}))) as UpdateUserBody;

		const name = typeof body.name === 'string' ? body.name.trim() : '';
		if (!name) throw new ServiceError('VALIDATION', 'name is required');

		const roles = Array.isArray(body.roles)
			? body.roles.filter((r): r is string => typeof r === 'string')
			: undefined;
		const personnel_type =
			body.personnel_type === 'volunteer'
				? ('volunteer' as const)
				: body.personnel_type === 'staff'
					? ('staff' as const)
					: undefined;
		const organization =
			typeof body.organization === 'string' ? body.organization.trim() : undefined;
		const position = typeof body.position === 'string' ? body.position.trim() : undefined;
		const phone =
			typeof body.phone === 'string'
				? body.phone.trim().length > 0
					? body.phone.trim()
					: null
				: undefined;
		const email = typeof body.email === 'string' ? body.email.trim() : undefined;
		const notes = typeof body.notes === 'string' ? body.notes.trim() : undefined;
		const volunteer_id =
			typeof body.volunteer_id === 'string' ? body.volunteer_id.trim() : undefined;
		const duty_window =
			typeof body.duty_window === 'object' && body.duty_window !== null
				? (body.duty_window as { start_ts: string; end_ts: string })
				: undefined;
		const active = typeof body.active === 'boolean' ? body.active : undefined;
		const must_change_password =
			typeof body.must_change_password === 'boolean' ? body.must_change_password : undefined;
		const affiliation_tags = Array.isArray(body.affiliation_tags)
			? body.affiliation_tags.filter((t): t is string => typeof t === 'string')
			: undefined;
		const permanent_roles = Array.isArray(body.permanent_roles)
			? body.permanent_roles.filter((r): r is string => typeof r === 'string')
			: undefined;
		const password =
			typeof body.password === 'string' && body.password.length > 0 ? body.password : undefined;
		const display_name =
			typeof body.display_name === 'string' && body.display_name.trim().length > 0
				? body.display_name.trim()
				: undefined;

		assertUsersWritable();
		const result = await updateUser(
			name,
			{
				password,
				display_name,
				roles,
				personnel_type,
				organization,
				position,
				phone,
				email,
				notes,
				volunteer_id,
				duty_window,
				active,
				must_change_password,
				affiliation_tags,
				permanent_roles
			},
			caller,
			// A role added to a volunteer account needs the profile verified there, as on POST
			// (CR-221 A1-7); a save that adds no role is not checked.
			{ verifyVolunteerRoles: assertVolunteerVerifiedForAccess }
		);
		const { before: saved, after } = result;
		const rolesChanged =
			JSON.stringify([...(saved?.roles ?? [])].sort()) !==
			JSON.stringify([...(after?.roles ?? [])].sort());
		// The masked `password` line is the password change itself, not another field.
		const otherFieldsChanged = computeAuditChanges('user', saved, after).some(
			(change) => change.field !== 'password'
		);
		await recordAuditedWrites(
			{
				actor: caller.name,
				event: rolesChanged
					? AUDIT_EVENTS.userRolesChanged
					: password && !otherFieldsChanged
						? AUDIT_EVENTS.userPasswordReset
						: AUDIT_EVENTS.userUpdated,
				action: 'update',
				entityType: 'user',
				entityId: name,
				label: after?.display_name ?? saved?.display_name ?? null,
				before: saved,
				after: after
			},
			rolesChanged
				? auditShelterCodesForRoleChange(saved?.roles, after?.roles)
				: auditShelterCodesFromRoles(saved?.roles, after?.roles)
		);
		return json({ ok: true });
	} catch (e) {
		return serviceError(e);
	}
};

/** GET — list users (SA: all; SM: the shelter they work in). */
export const GET: RequestHandler = async ({ request }) => {
	try {
		const caller = await authorizeUserWrite(
			request.headers.get('cookie'),
			requestedShelterParam(request)
		);
		return json(await listUsers(caller));
	} catch (e) {
		return serviceError(e);
	}
};

/**
 * DELETE ?name= with body `{ reason }` — remove a user (SM scoped to own shelter). The reason is
 * required and sent in the body, not the URL, so proxies do not log it (#1681 FR-17).
 */
export const DELETE: RequestHandler = async ({ request, url }) => {
	try {
		const caller = await authorizeUserWrite(
			request.headers.get('cookie'),
			requestedShelterParam(request)
		);
		const name = url.searchParams.get('name');
		if (!name) throw new ServiceError('VALIDATION', 'name is required');
		const body = (await request.json().catch(() => ({}))) as { reason?: unknown };
		const reason = normalizeDeleteReason(body.reason);
		assertUsersWritable();
		const { deleted: removed, before, after } = await deleteUser(name, caller, reason);
		await recordAuditedWrites(
			removed
				? {
						actor: caller.name,
						event: AUDIT_EVENTS.userDeleted,
						action: 'delete',
						entityType: 'user',
						entityId: name,
						label: before?.display_name ?? null,
						reason
					}
				: {
						actor: caller.name,
						event: AUDIT_EVENTS.userRolesChanged,
						action: 'update',
						entityType: 'user',
						entityId: name,
						label: after?.display_name ?? before?.display_name ?? null,
						before: before,
						after: after,
						reason
					},
			removed
				? auditShelterCodesFromRoles(before?.roles)
				: auditShelterCodesForRoleChange(before?.roles, after?.roles)
		);
		return json({ ok: true });
	} catch (e) {
		return serviceError(e);
	}
};
