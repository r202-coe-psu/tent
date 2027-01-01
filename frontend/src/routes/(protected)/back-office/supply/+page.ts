import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { requireSupplyView } from '$lib/guards/auth';
import type { PageLoad } from './$types';

export const load = (async ({ fetch, url, untrack }) => {
	await requireSupplyView(fetch);
	if (untrack(() => url.searchParams.get('tab')) === 'sphere') {
		redirect(308, resolve('/back-office/resource-needs'));
	}
}) satisfies PageLoad;
