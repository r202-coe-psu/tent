import type { RequestEvent } from '@sveltejs/kit';
import type { OutgoingHttpHeaders } from 'node:http';
import { failureResponse, gatewayError, type Area } from './errors';
import { fastapiStaffUrl, groupOf, routeOf } from './module-routes';
import {
	clientAddress,
	connectionHeaders,
	discardBody,
	rawTarget,
	sendUpstream,
	splitTarget
} from './upstream';

const MAX_DECODES = 5;

/**
 * True when any way of reading `path` ends at `/api/internal`: those routes trust a worker's token
 * and are called on the compose network only. Also true for a path encoded deeper than
 * `MAX_DECODES`, which no caller has a reason to send.
 */
export function isInternalPath(path: string): boolean {
	let plain = path;
	for (let i = 0; ; i++) {
		const decoded = plain.replace(/%([0-9a-f]{2})/gi, (_, hex) =>
			String.fromCharCode(parseInt(hex, 16))
		);
		if (decoded === plain) break;
		if (i === MAX_DECODES) return true;
		plain = decoded;
	}
	plain = plain.replaceAll('\\', '/').toLowerCase();
	// Servers differ in whether `..` takes back an empty segment, so both readings count.
	return [plain, plain.replace(/\/+/g, '/')].some((reading) => {
		const segments: string[] = [];
		for (const segment of reading.split('/').slice(1)) {
			if (segment === '..') segments.pop();
			else if (segment !== '.') segments.push(segment);
		}
		const [api, internal] = segments.filter(Boolean);
		return api === 'api' && internal === 'internal';
	});
}

function requestHeaders(event: RequestEvent): OutgoingHttpHeaders {
	const received = event.request.headers;
	const skip = connectionHeaders(received.get('connection'));
	// `content-length` is set with the body. Node is the client here, so the page's origin says
	// nothing to FastAPI, and where the request came from is Node's to say.
	for (const name of ['content-length', 'expect', 'host', 'origin', 'forwarded', 'x-real-ip']) {
		skip.add(name);
	}

	const headers: OutgoingHttpHeaders = {};
	for (const [name, value] of received) {
		if (!skip.has(name) && !name.startsWith('x-forwarded-')) headers[name] = value;
	}
	const address = clientAddress(event);
	if (address) headers['x-real-ip'] = address;
	return headers;
}

/** Send the request to FastAPI `staff` at `target`, a path with its query, whatever `MODULE_ROUTES` says. */
export async function forwardToStaff(
	event: RequestEvent,
	area: Area,
	target: string
): Promise<Response> {
	try {
		return await sendUpstream(event, {
			base: fastapiStaffUrl(),
			target,
			headers: requestHeaders(event)
		});
	} catch (error) {
		return failureResponse(area, 'fastapi-staff', error);
	}
}

/** FastAPI's answer when the group of this path runs there, `null` when SvelteKit should answer. */
export function forwardToFastapi(event: RequestEvent): Promise<Response> | null {
	const target = rawTarget(event);
	const { path } = splitTarget(target);
	const group = groupOf(path);
	// How SvelteKit read the path: it decodes it, so `/api/%63ouch` is the couch route to it.
	const served = group ?? groupOf(event.route.id ?? '');
	if (!served || routeOf(served) !== 'fastapi') return null;

	if (!group || isInternalPath(path)) {
		void discardBody(event.request.body);
		return Promise.resolve(gatewayError(served, 404, 'not_found', 'No such path'));
	}
	return forwardToStaff(event, group, target);
}
