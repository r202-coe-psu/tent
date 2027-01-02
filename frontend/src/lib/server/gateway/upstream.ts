import http, { type IncomingMessage, type OutgoingHttpHeaders } from 'node:http';
import https from 'node:https';
import { Readable } from 'node:stream';
import { urlToHttpOptions } from 'node:url';
import type { RequestEvent } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';

/**
 * One HTTP request to the service behind Node, passed on as it arrived.
 *
 * `node:http` and not `fetch`: `fetch` takes a URL, which resolves `..` and `%2e%2e` and re-encodes
 * some characters, so the service would judge another path than the one the browser sent. It also
 * decompresses answers, and its requests cannot be told to give up an idle connection sooner.
 */

/** uvicorn closes a connection that was idle for 5 s, and a request sent at that moment is lost. */
const IDLE_MS = 3_000;
/** Longer than FastAPI waits for CouchDB (60 s), so its answer comes first. */
const SILENCE_MS = 75_000;

// No limit on connections: each waiting long-poll holds one, and a request must not queue behind it.
const AGENT = {
	keepAlive: true,
	timeout: IDLE_MS,
	maxSockets: Infinity,
	maxFreeSockets: Infinity
};
const agents = { 'http:': new http.Agent(AGENT), 'https:': new https.Agent(AGENT) };

const HOP_BY_HOP = [
	'connection',
	'keep-alive',
	'proxy-authenticate',
	'proxy-authorization',
	'te',
	'trailer',
	'transfer-encoding',
	'upgrade'
];

export type UpstreamFailure = 'unreachable' | 'too_large' | 'untyped_body' | 'client_gone';

export class UpstreamError extends Error {
	constructor(
		readonly failure: UpstreamFailure,
		/** Error code only (`ECONNREFUSED`): a message can quote a header. */
		readonly code = ''
	) {
		super(`${failure} ${code}`.trim());
		this.name = 'UpstreamError';
	}
}

/**
 * Path and query of a request exactly as they arrived. Without adapter-node (`vite dev`) only the
 * normalised URL is left; that is then also what the service judges and runs.
 *
 * When one of our own routes calls `fetch('/api/couch/…')`, `platform` still holds the browser's
 * request, which is for another path.
 */
export function rawTarget(event: RequestEvent): string {
	const raw = event.isSubRequest ? undefined : event.platform?.req.url;
	if (raw !== undefined) return raw;
	const { pathname, search } = new URL(event.request.url);
	return pathname + search;
}

export function splitTarget(target: string): { path: string; query: string } {
	const at = target.indexOf('?');
	return at < 0
		? { path: target, query: '' }
		: { path: target.slice(0, at), query: target.slice(at + 1) };
}

/** The browser's address, or `undefined` when the proxy in front did not say. */
export function clientAddress(event: RequestEvent): string | undefined {
	try {
		return event.getClientAddress();
	} catch {
		return undefined;
	}
}

/** The names to drop from a message: hop-by-hop, and whatever its `Connection` header names. */
export function connectionHeaders(connection: string | null | undefined): Set<string> {
	const named = (connection ?? '').split(',').map((name) => name.trim().toLowerCase());
	return new Set([...HOP_BY_HOP, ...named]);
}

/**
 * CouchDB sets its session cookie with `HttpOnly` only. Everything it did set stays, `Max-Age`
 * above all. Not `cookieSecure()`: that is also true for production on plain http, where the
 * browser would throw the cookie away.
 */
function withCookieAttributes(cookie: string): string {
	if (!cookie.startsWith('AuthSession=')) return cookie;
	const names = cookie.split(';').map((part) => part.split('=')[0].trim().toLowerCase());
	let result = cookie;
	if (!names.includes('samesite')) result += '; SameSite=Lax';
	if (!names.includes('secure') && /^https:/i.test(env.ORIGIN ?? '')) result += '; Secure';
	return result;
}

function toResponse(answer: IncomingMessage, dropped: readonly string[]): Response {
	const skip = connectionHeaders(answer.headers.connection);
	// Node writes its own.
	for (const name of ['date', 'server', ...dropped]) skip.add(name);

	const headers = new Headers();
	for (let i = 0; i < answer.rawHeaders.length; i += 2) {
		const name = answer.rawHeaders[i].toLowerCase();
		if (skip.has(name) || name.startsWith('access-control-')) continue;
		const value = answer.rawHeaders[i + 1];
		headers.append(name, name === 'set-cookie' ? withCookieAttributes(value) : value);
	}

	const status = answer.statusCode!;
	if (status === 204 || status === 205 || status === 304) {
		answer.resume();
		return new Response(null, { status, headers });
	}
	return new Response(Readable.toWeb(answer) as ReadableStream<Uint8Array>, { status, headers });
}

/** Read the rest of a body nobody wants: left unread, it blocks the browser's connection. */
export async function discardBody(body: ReadableStream<Uint8Array> | null): Promise<void> {
	try {
		// Cancelling it instead would close the connection before the answer is sent.
		if (body && !body.locked) for await (const chunk of body) void chunk;
	} catch {
		// The browser left, or sent more than BODY_SIZE_LIMIT.
	}
}

/** All of a request's body. Rejects as `sendUpstream` does when it is too large or cut off. */
export async function readBody(
	body: ReadableStream<Uint8Array>,
	maxBytes: number
): Promise<Uint8Array> {
	const chunks: Uint8Array[] = [];
	let size = 0;
	try {
		// To the end even when it is too large, see `discardBody`.
		for await (const chunk of body) {
			size += chunk.byteLength;
			if (size <= maxBytes) chunks.push(chunk);
			else chunks.length = 0;
		}
	} catch (error) {
		throw new UpstreamError(isOverServerLimit(error) ? 'too_large' : 'client_gone');
	}
	if (size > maxBytes) throw new UpstreamError('too_large');
	return Buffer.concat(chunks);
}

/** adapter-node's BODY_SIZE_LIMIT; any other error of a body is the browser leaving. */
const isOverServerLimit = (error: unknown): boolean =>
	(error as { status?: unknown } | null)?.status === 413;

interface UpstreamRequest {
	/** Scheme, host and port. */
	base: URL;
	/** Path and query, sent byte for byte. */
	target: string;
	/** Without `Content-Length` and `Transfer-Encoding`, which follow from the request's body. */
	headers: OutgoingHttpHeaders;
	maxBodyBytes?: number;
	/** More answer headers to drop, lowercase. */
	dropResponseHeaders?: readonly string[];
	/** The request's body, when the caller has read it already. */
	wholeBody?: Uint8Array;
}

/** Send the request of `event` on and give back the answer, both streamed. Never retries. */
export function sendUpstream(
	event: RequestEvent,
	{
		base,
		target,
		headers,
		maxBodyBytes = Infinity,
		dropResponseHeaders = [],
		wholeBody
	}: UpstreamRequest
): Promise<Response> {
	const { method, headers: received, signal } = event.request;
	const body = wholeBody ? null : event.request.body;
	const reads = method === 'GET' || method === 'HEAD';
	const length = received.get('content-length');
	const chunked = received.has('transfer-encoding');

	if (!reads && !chunked && Number(length) > maxBodyBytes) {
		void discardBody(body);
		return Promise.reject(new UpstreamError('too_large'));
	}
	// SvelteKit hands over no body without a Content-Type. Sending the request on without it would be
	// a different request.
	if (!reads && !body && !wholeBody && (chunked || Number(length) > 0)) {
		return Promise.reject(new UpstreamError('untyped_body'));
	}
	// Chunked when the length is not known, or Node would leave the body of a DELETE unframed.
	if (wholeBody) headers['content-length'] = wholeBody.byteLength;
	else if (body && length !== null && !chunked) headers['content-length'] = length;
	else if (body) headers['transfer-encoding'] = 'chunked';

	return new Promise((resolve, reject) => {
		const protocol = base.protocol === 'https:' ? 'https:' : 'http:';
		const upstream = (protocol === 'https:' ? https : http).request({
			...urlToHttpOptions(base),
			agent: agents[protocol],
			method,
			path: target,
			headers,
			timeout: SILENCE_MS
		});
		let failure: UpstreamFailure = 'unreachable';
		const abandon = (why: UpstreamFailure) => {
			failure = why;
			upstream.destroy();
		};

		// After the answer started, `reject` does nothing and the error ends the answer's stream: the
		// browser then sees a broken answer and not a short one that looks complete.
		upstream.on('error', (error: NodeJS.ErrnoException) =>
			reject(new UpstreamError(failure, error.code))
		);
		upstream.on('timeout', () =>
			upstream.destroy(Object.assign(new Error('No answer'), { code: 'ETIMEDOUT' }))
		);
		upstream.on('response', (answer) => {
			try {
				resolve(toResponse(answer, dropResponseHeaders));
			} catch {
				// A status or header that `Response` does not take.
				upstream.destroy();
				reject(new UpstreamError('unreachable', 'EPROTO'));
			}
		});

		if (reads) {
			// A read is only worth finishing while somebody waits for it. The socket is watched and not
			// only `request.signal`, which stays silent once the request's stream has ended.
			const socket = event.platform?.req.socket;
			const leave = () => abandon('client_gone');
			signal.addEventListener('abort', leave);
			socket?.on('close', leave);
			upstream.on('close', () => {
				signal.removeEventListener('abort', leave);
				socket?.off('close', leave);
			});
			if (signal.aborted || socket?.destroyed) leave();
		}

		if (body) void pump(body);
		else upstream.end(wholeBody);

		async function pump(source: ReadableStream<Uint8Array>): Promise<void> {
			let size = 0;
			try {
				// Runs to the end even when `upstream` is gone, see `discardBody`.
				for await (const chunk of source) {
					size += chunk.byteLength;
					if (size > maxBodyBytes && !upstream.destroyed) abandon('too_large');
					if (upstream.destroyed || upstream.write(chunk)) continue;
					await new Promise<void>((next) => {
						const done = () => {
							upstream.off('drain', done);
							upstream.off('close', done);
							next();
						};
						upstream.on('drain', done);
						upstream.on('close', done);
					});
				}
				// Only now: a body that was cut off must not look complete to the service.
				if (!upstream.destroyed) upstream.end();
			} catch (error) {
				abandon(isOverServerLimit(error) ? 'too_large' : 'client_gone');
			}
		}
	});
}
