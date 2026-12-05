import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { serviceError } from '$lib/server/couch-admin';
import { readSessionUserCtx } from '$lib/server/session-auth';
import { readMyAccessNotice } from '$lib/features/volunteers/server/my-access-notice';

export const prerender = false;

/**
 * Why the signed-in account holds no role (#1077): the newest grant of it that ended, in any
 * shelter, so `/portal` can say "your access expired" instead of an empty menu. Any signed-in
 * account may ask, but only about itself; an account that holds roles is answered the same way.
 */
export const GET: RequestHandler = async ({ request }) => {
	try {
		const { name } = await readSessionUserCtx(request.headers.get('cookie'));
		if (!name) return json({ error: 'UNAUTHENTICATED' }, { status: 401 });
		return json(await readMyAccessNotice(name), { headers: { 'Cache-Control': 'no-store' } });
	} catch (error) {
		return serviceError(error);
	}
};
