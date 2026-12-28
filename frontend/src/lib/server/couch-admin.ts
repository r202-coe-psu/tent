import { env } from '$env/dynamic/private';
import { error, json, isHttpError, type HttpError } from '@sveltejs/kit';
import {
	COUCH_ADMIN,
	SHELTER_MANAGER,
	SYSTEM_ADMIN,
	isShelterManager,
	isStaffOnly,
	isSystemAdmin,
	managerShelterCodes,
	parseCompoundCapability,
	shelterCodeFromRoles,
	shelterCodesFromRoles
} from '$lib/auth/roles';
import {
	ServiceError,
	centralCouchBase,
	readSessionUserCtx,
	requireShelterScopeOrSA,
	serviceErrorStatus,
	type Caller,
	type ServiceErrorCode
} from './session-auth';
import { resolveActiveShelter } from './active-shelter';
import { prepareAdminWrite, setRequestActor } from './request-actor';

// The credential-free session helpers live in `session-auth.ts` (printer code must not import
// this module, CR-222 FR-2a); re-exported so every existing caller keeps working unchanged.
export {
	ServiceError,
	centralCouchBase,
	readSessionUserCtx,
	requireShelterScopeOrSA,
	serviceErrorStatus,
	type Caller,
	type ServiceErrorCode
};

/**
 * Server-only CouchDB admin client.
 *
 * The admin URL (with embedded credentials) lives in COUCHDB_ADMIN_URL, a
 * PRIVATE env var that is never bundled into the browser. All privileged
 * CouchDB calls (create DB, write _security, manage _users, etc.) go through
 * here so the admin password stays on the server.
 */

function adminConfig(): { base: string; authHeader: string; user: string } {
	const url = env.COUCHDB_ADMIN_URL ?? '';
	const match = url.match(/^(https?:\/\/)([^:]+):([^@]+)@(.+)$/);
	if (!match) {
		throw error(500, 'COUCHDB_ADMIN_URL is not set or missing credentials');
	}
	const [, scheme, user, pass, host] = match;
	return {
		base: `${scheme}${host}`.replace(/\/$/, ''),
		authHeader: 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64'),
		user: decodeURIComponent(user)
	};
}

/** Username of the CouchDB server admin from `COUCHDB_ADMIN_URL` (typically `admin`). */
export function bootstrapAdminName(): string {
	return adminConfig().user;
}

/**
 * True when the `_users` doc is the immutable CouchDB bootstrap admin:
 * username matches {@link bootstrapAdminName} or the doc holds `_admin`.
 */
export function isProtectedBootstrapAdmin(
	doc: { name: string; roles?: readonly string[] },
	bootstrapName: string = bootstrapAdminName()
): boolean {
	return doc.name === bootstrapName || (doc.roles ?? []).includes(COUCH_ADMIN);
}

/** Raw admin request — returns status + parsed body, never throws on HTTP error. */
export const ADMIN_RAW_TIMEOUT_MS = 30_000;

export async function adminRaw(
	path: string,
	method: string,
	body?: unknown,
	signal?: AbortSignal
): Promise<{ status: number; data: unknown }> {
	const { base, authHeader } = adminConfig();
	const req = prepareAdminWrite(path, method, body);
	body = req.body;
	const res = await fetch(`${base}${req.path}`, {
		method: req.method,
		signal: signal ?? AbortSignal.timeout(ADMIN_RAW_TIMEOUT_MS),
		headers: {
			Authorization: authHeader,
			'Content-Type': 'application/json',
			Accept: 'application/json'
		},
		...(body !== undefined ? { body: JSON.stringify(body) } : {})
	});
	const data = await res.json().catch(() => null);
	return { status: res.status, data };
}

/** Admin GET of one attachment's raw bytes — avoids pulling every attachment via `?attachments=true`. */
export async function adminAttachment(
	path: string
): Promise<{ status: number; bytes: ArrayBuffer | null; contentType: string | null }> {
	const { base, authHeader } = adminConfig();
	const res = await fetch(`${base}${path}`, { headers: { Authorization: authHeader } });
	if (!res.ok) return { status: res.status, bytes: null, contentType: null };
	return {
		status: res.status,
		bytes: await res.arrayBuffer(),
		contentType: res.headers.get('content-type')
	};
}

/** A JSON string request body as a value (so it can be stamped); anything else as `undefined`. */
function parseJsonBody(body: RequestInit['body']): unknown {
	if (typeof body !== 'string') return undefined;
	try {
		return JSON.parse(body);
	} catch {
		return undefined;
	}
}

/** Admin request that parses JSON and throws CouchDB's reason on HTTP error. */
export async function adminFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
	const { base, authHeader } = adminConfig();
	const req = prepareAdminWrite(path, init.method ?? 'GET', parseJsonBody(init.body));
	const res = await fetch(`${base}${req.path}`, {
		...init,
		method: req.method,
		...(req.body !== undefined ? { body: JSON.stringify(req.body) } : {}),
		headers: {
			Authorization: authHeader,
			'Content-Type': 'application/json',
			Accept: 'application/json',
			...init.headers
		}
	});
	const data = (await res.json().catch(() => null)) as
		(T & { error?: string; reason?: string }) | null;
	if (!res.ok) {
		throw error(res.status, data?.reason ?? data?.error ?? `CouchDB error (${res.status})`);
	}
	return data as T;
}

/**
 * Authorize the caller as a CouchDB server admin.
 *
 * Forwards the caller's AuthSession cookie to CouchDB `_session` and requires
 * the `_admin` role. Throws 401/403 otherwise. This keeps admin endpoints from
 * being usable by anonymous or non-admin authenticated users.
 */
export async function requireAdmin(cookie: string | null): Promise<string> {
	const { base } = adminConfig();
	const res = await fetch(`${base}/_session`, {
		headers: { Accept: 'application/json', ...(cookie ? { Cookie: cookie } : {}) }
	});
	const data = (await res.json().catch(() => null)) as {
		userCtx?: { name: string | null; roles: string[] };
	} | null;
	const name = data?.userCtx?.name;
	const roles = data?.userCtx?.roles ?? [];
	if (!name) throw error(401, 'Authentication required');
	if (!roles.includes('_admin')) throw error(403, 'Admin privileges required');
	setRequestActor(name);
	return name;
}

/**
 * Authorize a cross-shelter back-office operation as an app system admin or
 * CouchDB server admin. Unlike {@link requireAdmin}, this accepts the app's
 * `system_admin` role as well as CouchDB's `_admin` role.
 */
export async function requireSystemAdmin(cookie: string | null): Promise<Caller> {
	const { base } = adminConfig();
	const res = await fetch(`${base}/_session`, {
		headers: { Accept: 'application/json', ...(cookie ? { Cookie: cookie } : {}) }
	});
	const data = (await res.json().catch(() => null)) as {
		userCtx?: { name: string | null; roles: string[] };
	} | null;
	const name = data?.userCtx?.name;
	const roles = data?.userCtx?.roles ?? [];
	if (!name) throw error(401, 'Authentication required');
	if (!isSystemAdmin(roles)) throw error(403, 'System admin privileges required');
	setRequestActor(name);
	return { name, roles, isSA: true, shelterCode: shelterCodeFromRoles(roles) };
}

/**
 * Authorize a shelter-scoped write: SA can edit any shelter; shelter_manager
 * may only edit shelters matching their own `shelterCode` scope. Resolves the
 * caller from the session cookie and returns the {@link Caller} so the handler
 * can use the server-verified `shelterCode` rather than trusting the request
 * body (per the RBAC skill's "Write Path" rule).
 *
 * @param cookie  The request's `Cookie` header (may be null for anonymous).
 * @param code    The shelter code from the URL params. The caller's `shelterCode`
 *                must equal this value unless the caller is a system admin.
 */
export async function requireShelterManagerOrSA(
	cookie: string | null,
	code: string
): Promise<Caller> {
	const caller = await authorizeUserWrite(cookie);
	if (caller.isSA) return caller;
	if (isShelterManager(caller.roles, code)) return caller;
	throw error(403, `Caller is not authorised for shelter "${code}"`);
}

// ----------------------------------------------------------- service contract
//
// The /api/v1/* service plane (api-contract.md §2) speaks a stable contract the
// future FastAPI inherits: a `{ error: { code, message } }` envelope and
// session-cookie authorization. These helpers keep the BFF on that contract.

/**
 * Map a failed CouchDB admin response to {@link ServiceError} with a safe
 * `description` (status + error/reason, no admin URL / credentials).
 */
export function serviceErrorFromCouch(action: string, status: number, data: unknown): ServiceError {
	const body = data as { error?: string; reason?: string } | null;
	const couchError = typeof body?.error === 'string' ? body.error : undefined;
	const couchReason = typeof body?.reason === 'string' ? body.reason : undefined;
	const detail = [couchError, couchReason].filter(Boolean).join(': ') || `HTTP ${status}`;

	const missingDb =
		status === 404 &&
		(couchReason === 'Database does not exist.' ||
			couchReason === 'missing' ||
			couchError === 'not_found');

	if (missingDb) {
		return new ServiceError(
			'INTERNAL',
			`Could not ${action}`,
			`CouchDB database missing (${detail}). Run couchdb-init / POST _cluster_setup on this environment (creates _users and other system DBs).`
		);
	}
	if (status === 401 || status === 403) {
		return new ServiceError(
			'INTERNAL',
			`Could not ${action}`,
			`CouchDB rejected admin credentials (${detail}). Check COUCHDB_ADMIN_URL matches COUCHDB_USER/COUCHDB_PASSWORD.`
		);
	}
	return new ServiceError(
		'INTERNAL',
		`Could not ${action}`,
		`CouchDB responded ${status}: ${detail}`
	);
}

/**
 * Render a caught error as the contract envelope
 * `{ error: { code, message, description? } }`.
 * Unknown errors collapse to a generic INTERNAL — never leak the admin URL.
 */
export function serviceError(e: unknown): Response {
	const err =
		e instanceof ServiceError ? e : new ServiceError('INTERNAL', 'Unexpected server error');
	const error: { code: ServiceErrorCode; message: string; description?: string } = {
		code: err.code,
		message: err.message
	};
	if (err.description) error.description = err.description;
	return json({ error }, { status: serviceErrorStatus(err.code) });
}

const CODE_BY_STATUS: Record<number, ServiceErrorCode> = {
	400: 'VALIDATION',
	401: 'UNAUTHENTICATED',
	403: 'FORBIDDEN',
	404: 'NOT_FOUND',
	409: 'CONFLICT',
	422: 'VALIDATION'
};

/**
 * Like {@link serviceError}, but a SvelteKit `error()` (thrown by the route guards, or a
 * deliberate 400) keeps its status and message in the contract envelope instead of collapsing
 * to a 500 — `serviceFetch` reads `error.message`, so the UI toasts the real reason.
 */
export function serviceOrHttpError(e: unknown): Response {
	if (!isHttpError(e)) return serviceError(e);
	const err = e as HttpError;
	const code = CODE_BY_STATUS[err.status] ?? 'INTERNAL';
	return json({ error: { code, message: err.body.message } }, { status: err.status });
}

/**
 * Authorize a user-management write. Forwards the caller's cookie to central
 * `/_session` (whoami), then requires SA or shelter_manager. Returns the caller
 * so the handler can scope the operation. Throws {@link ServiceError}.
 *
 * `requestedShelter` is the `?shelter_code=` the client works in (#477). When given (`null` =
 * the request named none) the manager capability is checked IN that shelter and the returned
 * caller's `shelterCode` IS that shelter, so the service layer acts on it instead of the first
 * `shelter:` role. Several managed shelters and none named → `VALIDATION` (422). Omitted
 * (`undefined`) = the route has no shelter to act on (app config, API keys, …): gate only.
 */
export async function authorizeUserWrite(
	cookie: string | null,
	requestedShelter?: string | null
): Promise<Caller> {
	const caller = await authorizeSession(cookie);
	if (!caller.isSA && !isShelterManager(caller.roles)) {
		throw new ServiceError('FORBIDDEN', 'Requires system_admin or shelter_manager');
	}
	if (requestedShelter === undefined) return caller;
	// Default among the shelters the caller MANAGES, not every shelter they belong to: a manager
	// of SH001 who is also staff in SH002 has one unambiguous default (CR FR-3).
	let requested = requestedShelter?.trim() || null;
	if (!caller.isSA && !requested) {
		const managed = managerShelterCodes(caller.roles);
		if (managed.length === 0) {
			throw new ServiceError('FORBIDDEN', 'Manager has no shelter scope');
		}
		if (managed.length === 1) requested = managed[0];
	}
	try {
		const active = resolveActiveShelter(
			caller.roles,
			caller.isSA,
			requested,
			[SHELTER_MANAGER],
			'Requires shelter_manager in the requested shelter'
		);
		return { ...caller, shelterCode: active ?? caller.shelterCode };
	} catch (e) {
		if (!isHttpError(e)) throw e;
		throw new ServiceError(e.status === 403 ? 'FORBIDDEN' : 'VALIDATION', e.body.message);
	}
}

/**
 * The shelter a manager's user write acts on: the one {@link authorizeUserWrite} resolved when
 * the caller manages it, else the first shelter they manage (a route that resolved none), else
 * the caller's own scope. Never a shelter the caller does not manage.
 */
export function activeManagerShelter(caller: Caller): string | null {
	const managed = managerShelterCodes(caller.roles);
	if (caller.shelterCode && managed.includes(caller.shelterCode)) return caller.shelterCode;
	return managed[0] ?? caller.shelterCode ?? null;
}

/** Any logged-in caller; the operation itself enforces capability. Throws {@link ServiceError}. */
export async function authorizeSession(cookie: string | null): Promise<Caller> {
	const { name, roles } = await readSessionUserCtx(cookie);
	if (!name) throw new ServiceError('UNAUTHENTICATED', 'Authentication required');
	return { name, roles, isSA: isSystemAdmin(roles), shelterCode: shelterCodeFromRoles(roles) };
}

/**
 * Re-verify the CALLER'S OWN password against central CouchDB `_session` — a step-up
 * gate for a sensitive action while already logged in (e.g. revealing a partner client
 * secret), distinct from {@link requireAdmin}/{@link authorizeUserWrite} which only
 * check the existing session cookie. The username always comes from that existing
 * session, never from the request body, so this can only confirm "you are who your
 * cookie says" — never let a caller probe a different account's password.
 *
 * Deliberately does not forward CouchDB's `Set-Cookie` response back to the browser:
 * this is a one-off confirmation, not a new login, and must not disturb the caller's
 * active session.
 *
 * Throws {@link ServiceError} (`UNAUTHENTICATED`) on a missing session or wrong
 * password. Callers should rate-limit this — a real password oracle otherwise.
 */
export async function verifyOwnPassword(cookie: string | null, password: string): Promise<void> {
	const caller = await authorizeUserWrite(cookie);
	const { base } = adminConfig();
	const res = await fetch(`${base}/_session`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
		body: JSON.stringify({ name: caller.name, password })
	});
	if (!res.ok) {
		throw new ServiceError('UNAUTHENTICATED', 'Incorrect password');
	}
}

/**
 * Check `name` + `password` against central `_session` without a prior session
 * (CR-141 link-on-first-login). Like {@link verifyOwnPassword}, CouchDB's `Set-Cookie`
 * is not forwarded — the caller mints its own session after further checks.
 *
 * Throws {@link ServiceError} (`UNAUTHENTICATED`) on a wrong password or unknown
 * user. A password oracle — callers must rate-limit.
 */
export async function verifyCredentials(name: string, password: string): Promise<void> {
	const { base } = adminConfig();
	const res = await fetch(`${base}/_session`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
		body: JSON.stringify({ name, password })
	});
	if (!res.ok) {
		throw new ServiceError('UNAUTHENTICATED', 'Incorrect username or password');
	}
}

/**
 * Enforce what a caller may grant a new/edited user (least privilege). The
 * requested `roles[]` is validated against the caller — never trusted:
 *  - Minting `system_admin`: caller must be SA-equivalent (`system_admin` or
 *    Couch `_admin` — CR-075). The granted list must be exactly
 *    `["system_admin"]` (no shelter scope / capability mix). CR-074 exclusive.
 *  - Other grants: SA (or Couch `_admin`) may grant any roles except `_admin`,
 *    including multi-shelter compound roles (CR-093).
 *  - shelter_manager: requested roles may only touch shelters they manage, and
 *    only with staff capabilities (no manager/SA). Cross-shelter merge is done
 *    server-side in user-service — callers should pass the own-shelter slice.
 *
 * Throws {@link ServiceError} (FORBIDDEN/VALIDATION) on violation.
 */
export function assertCanGrant(caller: Caller, requestedRoles: readonly string[]): void {
	if (requestedRoles.includes(COUCH_ADMIN)) {
		throw new ServiceError('FORBIDDEN', 'Cannot grant the CouchDB server-admin role');
	}

	if (requestedRoles.includes(SYSTEM_ADMIN)) {
		if (!caller.isSA) {
			throw new ServiceError('FORBIDDEN', 'Only a system_admin may grant the system_admin role');
		}
		if (requestedRoles.length !== 1 || requestedRoles[0] !== SYSTEM_ADMIN) {
			throw new ServiceError('VALIDATION', 'system_admin cannot be combined with other roles');
		}
		return;
	}

	const shelterCodes = shelterCodesFromRoles(requestedRoles);
	if (shelterCodes.length === 0) {
		throw new ServiceError('VALIDATION', 'Shelter-scoped users require at least one shelter');
	}

	if (caller.isSA) return;

	const managed = managerShelterCodes(caller.roles);
	if (managed.length === 0) {
		throw new ServiceError('FORBIDDEN', 'Manager has no shelter scope');
	}
	if (shelterCodes.some((code) => !managed.includes(code))) {
		throw new ServiceError('FORBIDDEN', 'A manager may only add users to their own shelter');
	}
	// Only the shelter the manager is working in (#477): not every shelter they happen to manage.
	// `{code}:<capability>` counts too (CR-276 FR-5): an `SH001:…` role riding along with
	// `shelter:SH002` is dormant now but takes effect the moment someone adds `shelter:SH001`.
	const active = activeManagerShelter(caller);
	const capabilityCodes = requestedRoles.flatMap((r) => parseCompoundCapability(r)?.code ?? []);
	if ([...shelterCodes, ...capabilityCodes].some((code) => code !== active)) {
		throw new ServiceError(
			'FORBIDDEN',
			'A manager may only grant roles in the shelter they are working in'
		);
	}
	if (!isStaffOnly(requestedRoles)) {
		throw new ServiceError(
			'FORBIDDEN',
			'A manager may only grant staff capabilities in their own shelter, not shelter_manager or system_admin'
		);
	}
}
