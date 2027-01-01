import { endpointStore } from '$lib/stores/endpoint.svelte';
import { AppError, AuthError, CannotConnectError, NotFoundError } from '$lib/utils/errors';

const ATTEMPTS = 3;
const RETRY_BASE_MS = 200;

/** FastAPI `staff` answered, and said no. `message` is meant for the user. */
export class StaffApiRefusal extends AppError {
	constructor(message: string, code: string) {
		super(message, code);
		this.name = 'StaffApiRefusal';
	}
}

export interface StaffApiOptions {
	method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
	query?: Record<string, string>;
	body?: unknown;
	/**
	 * Whether sending it twice does no more than sending it once. Only then is it sent again when the
	 * connection fails, because a lost answer does not say whether the write happened.
	 */
	repeatable?: boolean;
	fetchFn?: typeof fetch;
}

/**
 * One request to a task endpoint of FastAPI `staff` (`/api/v1/*`, through Node).
 *
 * It fails with the errors `$lib/db/couch-db.ts` fails with, so a screen does not notice which path
 * its feature takes: `AuthError` opens the login, `CannotConnectError` shows the banner.
 */
export async function staffApi<T>(path: string, options: StaffApiOptions = {}): Promise<T> {
	const { method = 'GET', query, body, repeatable = method === 'GET', fetchFn = fetch } = options;
	const url = query ? `${path}?${new URLSearchParams(query)}` : path;
	const init: RequestInit = {
		method,
		credentials: 'include',
		headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
		...(body === undefined ? {} : { body: JSON.stringify(body) })
	};

	for (let attempt = 1; ; attempt++) {
		const res = await fetchFn(url, init).catch(() => null);
		if (res && res.status < 500) {
			endpointStore.markConnected();
			return read<T>(res);
		}
		if (!repeatable || attempt === ATTEMPTS) break;
		await new Promise((done) => setTimeout(done, RETRY_BASE_MS * attempt));
	}
	endpointStore.markDisconnected();
	throw new CannotConnectError();
}

async function read<T>(res: Response): Promise<T> {
	const data = await res.json().catch(() => null);
	if (res.ok && data !== null) return data as T;

	const error = (data as { error?: { code: string; message: string } } | null)?.error;
	if (res.status === 401) throw new AuthError(401);
	if (error?.code === 'NOT_FOUND') throw new NotFoundError();
	// No error of FastAPI's: the group went back to its old path while this tab was open.
	if (!error) throw new StaffApiRefusal('ระบบมีการเปลี่ยนแปลง กรุณาโหลดหน้านี้ใหม่', 'UNEXPECTED');
	throw new StaffApiRefusal(error.message, error.code);
}
