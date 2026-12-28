import { requireShelterReadiness } from '$lib/guards/auth';
import type { PageLoad } from './$types';

export const load = (async ({ params, fetch }) => {
	const shelterCode = params.id;
	await requireShelterReadiness(shelterCode, fetch);

	return { shelterCode };
}) satisfies PageLoad;
