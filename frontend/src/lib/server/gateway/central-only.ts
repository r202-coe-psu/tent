import { json, type RequestEvent } from '@sveltejs/kit';
import { EDGE_NOT_OFFERED_MESSAGE, EDGE_READONLY_MESSAGE } from '$lib/auth/edge-readonly';
import { isEdgeMode } from '$lib/server/edge-mode';
import { discardBody } from './upstream';

/**
 * What an edge does not do (FR-29). These routes write with the admin credential to databases that
 * only flow central → edge (`registry`, `catalog`) or that an edge does not have (`central_ops`,
 * `printing_*`), so the write would look saved and never reach central.
 *
 * Both lists hold route ids; the routes below each are included. What an edge does offer, such as
 * on-site donations, writes to the shelter's own database, which syncs both ways.
 */
export const CENTRAL_ONLY_ROUTES = [
	'/api/back-office/central-warehouse',
	'/api/back-office/printers',
	'/api/back-office/referral',
	'/api/back-office/shelter-import',
	'/api/back-office/transfer',
	'/api/v1/api-keys',
	'/api/v1/thirdparty-clients'
];

/** An edge reads these from its replica. */
export const READ_ONLY_ROUTES = [
	'/api/back-office/announcements',
	'/api/back-office/kiosk-banner-groups',
	'/api/back-office/kiosk-banners',
	'/api/back-office/master-data',
	'/api/back-office/shelter',
	'/api/back-office/thailand-location',
	'/api/v1/app-config',
	'/api/v1/kiosk/devices'
];

const isBelow = (routes: string[], id: string): boolean =>
	routes.some((route) => id === route || id.startsWith(`${route}/`));

/** The refusal when this server is an edge and the request is work of central, otherwise null. */
export function refuseAtEdge(event: RequestEvent): Response | null {
	const id = event.route.id;
	if (!id || !isEdgeMode()) return null;

	const { method, body } = event.request;
	let error;
	if (isBelow(CENTRAL_ONLY_ROUTES, id)) {
		error = { code: 'MODULE_DISABLED', message: EDGE_NOT_OFFERED_MESSAGE };
	} else if (method !== 'GET' && method !== 'HEAD' && isBelow(READ_ONLY_ROUTES, id)) {
		error = { code: 'MODULE_READ_ONLY', message: EDGE_READONLY_MESSAGE };
	} else return null;

	void discardBody(body);
	return json({ error }, { status: 403 });
}
