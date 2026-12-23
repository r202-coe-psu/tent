import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { ServiceError, readSessionUserCtx, serviceError } from '$lib/server/couch-admin';
import { deleteVolunteerAccount } from '$lib/features/volunteers/server/volunteer-access-grant';

// SA, or the SM / VC of the shelter, deletes the account behind a volunteer profile, alone or while
// closing the profile. `DELETE /api/v1/users` stays SA / SM only; the rules are in the service.
export const prerender = false;

/** DELETE `{ shelter_code, volunteer_id, reason, closing_profile? }` → `{ ok, outcome }`. */
export const DELETE: RequestHandler = async ({ request }) => {
	try {
		const { name, roles } = await readSessionUserCtx(request.headers.get('cookie'));
		if (!name) throw new ServiceError('UNAUTHENTICATED', 'Authentication required');
		const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
		const result = await deleteVolunteerAccount(
			{ name, roles },
			{
				shelter_code: body.shelter_code,
				volunteer_id: body.volunteer_id,
				reason: body.reason,
				closing_profile: body.closing_profile
			}
		);
		return json({ ok: true, ...result });
	} catch (e) {
		return serviceError(e);
	}
};
