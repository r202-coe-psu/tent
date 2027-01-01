import { dev } from '$app/environment';
import { json } from '@sveltejs/kit';
import type { Group } from './module-routes';
import { UpstreamError, type UpstreamFailure } from './upstream';

/** What a forwarded request is for: a migration group, or an endpoint that exists only in FastAPI. */
export type Area = Group | 'modules';

/**
 * An error of the gateway itself, in the shape the callers of a group read: CouchDB's own for
 * `couch`, the envelope of api-contract §2 for everything else.
 *
 * For `couch`, `code` must not be "forbidden": the browser reads that as a rule about the document
 * (`isCouchDocumentPolicyForbidden`) and shows the reason to the user.
 */
export function gatewayError(area: Area, status: number, code: string, reason: string): Response {
	return area === 'couch'
		? json({ error: code, reason }, { status })
		: json({ error: { code: code.toUpperCase(), message: reason } }, { status });
}

const FAILURES: Record<UpstreamFailure, [status: number, code: string, reason: string]> = {
	unreachable: [503, 'service_unavailable', 'The service cannot be reached'],
	too_large: [413, 'too_large', 'The request body is larger than 10 MB'],
	untyped_body: [415, 'unsupported_media_type', 'A request body needs a Content-Type'],
	// Nobody reads it.
	client_gone: [499, 'client_closed_request', 'The client left']
};

const DEV_HINTS: Record<string, string> = {
	'fastapi-staff':
		'; is it running? Start it with `docker compose up -d fastapi-staff` or `backend/scripts/run-dev-staff`'
};

/** The answer for a request that `sendUpstream` could not complete. */
export function failureResponse(area: Area, service: string, error: unknown): Response {
	const { failure, code } =
		error instanceof UpstreamError ? error : new UpstreamError('unreachable', 'UNKNOWN');
	// Area and error code only: no path, query, header or body.
	if (failure === 'unreachable') {
		const hint = dev ? (DEV_HINTS[service] ?? '') : '';
		console.warn(`[gateway] ${area}: ${service} failed (${code})${hint}`);
	}
	return gatewayError(area, ...FAILURES[failure]);
}
