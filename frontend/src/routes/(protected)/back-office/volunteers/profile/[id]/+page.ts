import { requireVolunteerBackoffice } from '$lib/guards/auth';
import { error } from '@sveltejs/kit';
import type { PageLoad } from './$types';

export const load = (async ({ fetch, params }) => {
	await requireVolunteerBackoffice(fetch);
	if (!params.id) {
		error(400, 'Missing volunteer id');
	}
	return { id: params.id };
}) satisfies PageLoad;
