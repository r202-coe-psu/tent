import { isIP } from 'node:net';
import type { OutgoingHttpHeaders } from 'node:http';
import type { RequestEvent } from '@sveltejs/kit';
import { isCouchRequestAllowed } from '$lib/server/gateway/couch-allowlist';
import { failureResponse, gatewayError } from '$lib/server/gateway/errors';
import { movedDocTypes } from '$lib/server/gateway/module-routes';
import {
	bulkWritesMovedDocument,
	isBulkWrite,
	writesMovedDocument
} from '$lib/server/gateway/moved-writes';
import {
	clientAddress,
	discardBody,
	rawTarget,
	readBody,
	sendUpstream,
	splitTarget
} from '$lib/server/gateway/upstream';
import { authSessionOf, centralCouchBase } from '$lib/server/session-auth';
import type { RequestHandler } from './$types';

/**
 * The `legacy` route of group `couch`: straight to CouchDB, with the session of the user and no
 * other credential. Here only to go back to when FastAPI's gateway fails, and it answers as that
 * one does (`backend/apiapp/modules/couch_gateway/router.py`). Deleted with the group's flag.
 */
export const prerender = false;
// SvelteKit would answer a path that ends in "/" with a redirect to another path.
export const trailingSlash = 'ignore';

const PREFIX = '/api/couch';
const MAX_BODY_BYTES = 10 * 1024 * 1024;
const REQUEST_HEADERS = ['accept', 'accept-encoding', 'content-type', 'if-match', 'if-none-match'];

/** `COUCHDB_ADMIN_URL` without its credential, also when the password has an "@" in it. */
function couchUrl(): { base: URL; prefix: string } {
	const url = new URL(centralCouchBase());
	return {
		base: new URL(`${url.protocol}//${url.host}`),
		prefix: url.pathname.replace(/\/$/, '')
	};
}

function requestHeaders(event: RequestEvent, session: string | null): OutgoingHttpHeaders {
	const headers: OutgoingHttpHeaders = {};
	for (const name of REQUEST_HEADERS) {
		const value = event.request.headers.get(name);
		if (value !== null) headers[name] = value;
	}
	if (session) headers.cookie = `AuthSession=${session}`;
	// CouchDB counts wrong passwords per user and address, and would count everyone as Node's.
	// A zone ("%eth0") may hold any character, so an address with one is not passed on.
	const address = clientAddress(event);
	if (address && isIP(address) && !address.includes('%')) headers['x-forwarded-for'] = address;
	return headers;
}

/** Every method: one that is not exported would get SvelteKit's 405, and HEAD would run as GET. */
export const fallback: RequestHandler = async (event) => {
	const target = rawTarget(event);
	const below = target.startsWith(PREFIX) ? target.slice(PREFIX.length) : '';
	const { path, query } = splitTarget(below);
	const session = authSessionOf(event.request.headers.get('cookie'));

	if (!isCouchRequestAllowed(event.request.method, path, query)) {
		void discardBody(event.request.body);
		return session
			? gatewayError('couch', 403, 'gateway_denied', 'The gateway does not forward this request')
			: gatewayError('couch', 401, 'unauthorized', 'You are not signed in');
	}

	const refusal = () =>
		gatewayError(
			'couch',
			403,
			'moved_to_api',
			'Documents of this type are written through /api/v1 only'
		);
	const moved = movedDocTypes();
	if (writesMovedDocument(event.request.method, path, moved)) {
		void discardBody(event.request.body);
		return refusal();
	}

	const { base, prefix } = couchUrl();
	try {
		let wholeBody: Uint8Array | undefined;
		if (moved.size && isBulkWrite(path) && event.request.body) {
			wholeBody = await readBody(event.request.body, MAX_BODY_BYTES);
			let refused: boolean;
			try {
				refused = bulkWritesMovedDocument(wholeBody, moved);
			} catch {
				return gatewayError('couch', 400, 'bad_request', 'The request body is not valid');
			}
			if (refused) return refusal();
		}
		return await sendUpstream(event, {
			base,
			target: prefix + below,
			headers: requestHeaders(event, session),
			maxBodyBytes: MAX_BODY_BYTES,
			wholeBody,
			// CouchDB builds it from the host it was called by, which is internal. No caller reads it.
			dropResponseHeaders: ['location']
		});
	} catch (error) {
		return failureResponse('couch', 'CouchDB', error);
	}
};
