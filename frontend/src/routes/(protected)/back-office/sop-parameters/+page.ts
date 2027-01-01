import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';

/** Old parameters page: its three stock sections now open from the food analysis tab. */
export const load = async () => {
	redirect(308, `${resolve('/back-office/supply')}?tab=food-sphere`);
};
