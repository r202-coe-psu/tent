import { requireManager } from '$lib/guards/auth';
import type { PageLoad } from './$types';

// Same people as `/back-office/users/[name]` (a shelter manager edits the account), but opened from
// the volunteers pages so the way back stays in the volunteers section (#1520).
export const load = (async ({ params, fetch }) => {
	await requireManager(fetch);
	return { name: params.name };
}) satisfies PageLoad;
