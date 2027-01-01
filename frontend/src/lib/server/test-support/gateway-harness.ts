import http, {
	type IncomingMessage,
	type OutgoingHttpHeaders,
	type ServerResponse
} from 'node:http';
import type { AddressInfo } from 'node:net';
import type { RequestEvent } from '@sveltejs/kit';
import { getRequest, setResponse } from '@sveltejs/kit/node';
import { onTestFinished } from 'vitest';

/**
 * Real sockets on both sides of the gateway: what it must keep (the path as written, several
 * `Set-Cookie`, a browser that leaves) is lost in a mocked `fetch`.
 */

async function listen(server: http.Server): Promise<string> {
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	onTestFinished(() => {
		server.closeAllConnections();
		server.close();
	});
	return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

export interface Received {
	method: string;
	target: string;
	headers: http.IncomingHttpHeaders;
	names: string[];
	body: string;
	/** True when the body arrived whole. */
	complete: boolean;
}

export type Answer = (res: ServerResponse, req: IncomingMessage) => void;
const ok: Answer = (res) =>
	res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');

/** The service behind Node. Remembers each request; `answer` runs once the body has arrived. */
export class FakeService {
	received: Received[] = [];
	connections = 0;
	answer: Answer = ok;
	url = '';

	static async start(): Promise<FakeService> {
		const service = new FakeService();
		const server = http.createServer((req, res) => {
			const entry: Received = {
				method: req.method!,
				target: req.url!,
				headers: req.headers,
				names: req.rawHeaders.filter((_, i) => i % 2 === 0).map((name) => name.toLowerCase()),
				body: '',
				complete: false
			};
			service.received.push(entry);
			req.on('data', (chunk) => (entry.body += chunk));
			req.on('error', () => {});
			req.on('end', () => {
				entry.complete = true;
				service.answer(res, req);
			});
		});
		server.on('connection', () => service.connections++);
		service.url = await listen(server);
		return service;
	}
}

export interface Reply {
	status: number;
	headers: http.IncomingHttpHeaders;
	body: Buffer;
}

interface FrontOptions {
	/** What adapter-node's `getClientAddress` returns; `null` makes it throw, as it does. */
	address?: string | null;
	routeId?: string | null;
	bodySizeLimit?: number;
	/** `false` for `vite dev` and `vite preview`, which do not hand over the Node request. */
	platform?: boolean;
}

/** Node in front, as adapter-node runs it: `handler` gets the event SvelteKit would build. */
export async function startFront(
	handler: (event: RequestEvent) => Response | Promise<Response>,
	{ address = '203.0.113.7', routeId = null, bodySizeLimit, platform = true }: FrontOptions = {}
) {
	const url = await listen(
		http.createServer(async (req, res) => {
			try {
				const request = await getRequest({ request: req, base: 'http://localhost', bodySizeLimit });
				const event = {
					request,
					url: new URL(request.url),
					route: { id: routeId },
					platform: platform ? { req } : undefined,
					getClientAddress: () => {
						if (address === null) throw new Error('Address header is absent from request');
						return address;
					}
				};
				await setResponse(res, await handler(event as unknown as RequestEvent));
			} catch {
				res.writeHead(400).end('Bad Request');
			}
		})
	);

	/** Sends `path` as written. */
	const open = (method: string, path: string, headers: OutgoingHttpHeaders = {}) =>
		http.request({ ...urlParts(url), method, path, headers, agent: false });

	const send = (
		method: string,
		path: string,
		headers: OutgoingHttpHeaders = {},
		body?: string | Buffer
	): Promise<Reply> =>
		new Promise((resolve, reject) => {
			const request = open(method, path, headers);
			request.on('error', reject);
			request.on('response', (res) => {
				const chunks: Buffer[] = [];
				res.on('data', (chunk) => chunks.push(chunk));
				res.on('error', reject);
				res.on('end', () =>
					resolve({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(chunks) })
				);
			});
			request.end(body);
		});

	return { url, open, send };
}

function urlParts(url: string): { host: string; port: string } {
	const { hostname, port } = new URL(url);
	return { host: hostname, port };
}
