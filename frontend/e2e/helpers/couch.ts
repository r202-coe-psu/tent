/**
 * CouchDB admin helpers for E2E tests.
 *
 * Used to:
 * 1. Create temporary test users with specific roles (setup)
 * 2. Delete test users after each test (cleanup)
 * 3. Obtain AuthSession cookies for different roles so the BFF sees the correct caller
 *
 * Communicates directly with CouchDB on port 5984 (bypasses the SvelteKit BFF)
 * so we can set up state before hitting the actual endpoints under test.
 */

import type { Page } from '@playwright/test';
import process from 'node:process';

const COUCH_URL = process.env.COUCHDB_ADMIN_URL ?? 'http://admin:password@localhost:5984';
const USER_PREFIX = 'org.couchdb.user:';

/** Parse embedded-credentials URL into base + Basic auth header. */
function parseCouchUrl(raw: string): { base: string; auth: string } {
	const m = raw.match(/^(https?:\/\/)([^:]+):([^@]+)@(.+)$/);
	if (!m) throw new Error(`Invalid COUCHDB_ADMIN_URL: ${raw}`);
	const [, scheme, user, pass, host] = m;
	return {
		base: `${scheme}${host}`.replace(/\/$/, ''),
		auth: 'Basic ' + btoa(`${user}:${pass}`)
	};
}

export const { base: COUCH_BASE, auth: COUCH_AUTH } = parseCouchUrl(COUCH_URL);

/** CouchDB server-admin credentials from `COUCHDB_ADMIN_URL` (never mintable via the app). */
export function couchBootstrapAdmin(): { name: string; password: string } {
	const m = COUCH_URL.match(/^(https?:\/\/)([^:]+):([^@]+)@(.+)$/);
	if (!m) throw new Error(`Invalid COUCHDB_ADMIN_URL: ${COUCH_URL}`);
	return { name: decodeURIComponent(m[2]), password: decodeURIComponent(m[3]) };
}

/**
 * AuthSession for the CouchDB server admin from `COUCHDB_ADMIN_URL` — the only
 * identity allowed to provision shelters (`POST /api/back-office/shelter` requires
 * `_admin`). Pass the result to `injectSession`.
 */
export async function bootstrapAdminSession(): Promise<{
	user: { name: string; roles: string[] };
	cookie: string;
}> {
	const { name, password } = couchBootstrapAdmin();
	return { user: { name, roles: ['_admin'] }, cookie: await couchLogin(name, password) };
}

export async function couchReq(
	method: string,
	path: string,
	body?: unknown
): Promise<{ status: number; data: unknown }> {
	const res = await fetch(`${COUCH_BASE}${path}`, {
		method,
		headers: {
			Authorization: COUCH_AUTH,
			'Content-Type': 'application/json',
			Accept: 'application/json'
		},
		...(body !== undefined ? { body: JSON.stringify(body) } : {})
	});
	const data = await res.json().catch(() => null);
	return { status: res.status, data };
}

// ─── User Lifecycle ────────────────────────────────────────────────────────────

export interface TestUser {
	name: string;
	password: string;
	roles: string[];
	display_name?: string;
	consent?: {
		agreed: boolean;
		agreed_at: string;
		version: string;
	} | null;
}

/**
 * Create a user in CouchDB _users (upsert — delete first if exists).
 * This handles leftover users from previously crashed test runs.
 */
export async function createCouchUser(user: TestUser): Promise<void> {
	// Delete first in case a previous run crashed before cleanup
	await deleteCouchUser(user.name);
	const { name, password, roles, display_name, consent } = user;
	const res = await couchReq('PUT', `/_users/${USER_PREFIX}${encodeURIComponent(name)}`, {
		name,
		password,
		roles,
		display_name: display_name ?? name,
		type: 'user',
		shelter_id: roles.find((r) => r.startsWith('shelter:'))?.slice('shelter:'.length) ?? null,
		affiliation_tags: [],
		consent:
			consent !== undefined
				? consent
				: {
						agreed: true,
						agreed_at: new Date().toISOString(),
						version: '1.0'
					}
	});
	if (res.status >= 400)
		throw new Error(`Could not create test user "${name}" (HTTP ${res.status})`);
}

/** Test users require this setup to avoid the ordinary first-login gate. */
export async function seedSecurityQuestion(name: string): Promise<void> {
	const path = `/_users/${USER_PREFIX}${encodeURIComponent(name)}`;
	const got = await couchReq('GET', path);
	if (got.status >= 400 || !got.data || typeof got.data !== 'object') {
		throw new Error(`Could not load E2E user ${name} for setup`);
	}
	const current = got.data as Record<string, unknown>;
	const res = await couchReq('PUT', path, {
		...current,
		security_question: {
			question_id: 'high_school',
			answer_hash: 'e2e'.padEnd(64, '0'),
			salt: 'e2e'.padEnd(32, '0'),
			set_at: new Date().toISOString()
		},
		must_change_password: false,
		consent:
			current.consent !== undefined
				? current.consent
				: {
						agreed: true,
						agreed_at: new Date().toISOString(),
						version: '1.0'
					}
	});
	if (res.status >= 400) throw new Error(`Could not finish E2E user setup for ${name}`);
}

/** Delete a user from CouchDB _users. Silently ignores 404 (already gone). */
export async function deleteCouchUser(name: string): Promise<void> {
	const got = await couchReq('GET', `/_users/${USER_PREFIX}${encodeURIComponent(name)}`);
	if (got.status === 404) return; // already cleaned up
	if (got.status >= 400)
		throw new Error(`Could not fetch user "${name}" for deletion (HTTP ${got.status})`);
	const doc = got.data as { _rev: string };
	const del = await couchReq(
		'DELETE',
		`/_users/${USER_PREFIX}${encodeURIComponent(name)}?rev=${doc._rev}`
	);
	if (del.status >= 400 && del.status !== 404)
		throw new Error(`Could not delete user "${name}" (HTTP ${del.status})`);
}

/**
 * Login to CouchDB and return the `AuthSession` cookie value.
 * The SvelteKit BFF reads this cookie from the incoming request to resolve the caller.
 */
export async function couchLogin(name: string, password: string): Promise<string> {
	const res = await fetch(`${COUCH_BASE}/_session`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
		body: JSON.stringify({ name, password })
	});
	if (!res.ok) throw new Error(`CouchDB login failed for "${name}" (HTTP ${res.status})`);
	// Extract the AuthSession value from Set-Cookie header
	const setCookie = res.headers.get('set-cookie') ?? '';
	const match = setCookie.match(/AuthSession=([^;]+)/);
	if (!match) throw new Error(`No AuthSession cookie returned for "${name}"`);
	return match[1];
}

// ─── Pre-built role sets ───────────────────────────────────────────────────────

/** Roles for a System Admin user. */
export const SA_ROLES = ['system_admin'];

/** Roles for a Shelter Manager of SH001. */
export const SM_SH001_ROLES = ['shelter:SH001', 'shelter_manager'];

/** Roles for a Shelter Manager of SH002. */
export const SM_SH002_ROLES = ['shelter:SH002', 'shelter_manager'];

/** Roles for a Registration Staff member of SH001. */
export const STAFF_SH001_ROLES = ['shelter:SH001', 'registration_staff'];

/** Shelter-scoped registration desk roles for any `E2E` shelter code. */
export function registrationStaffRoles(shelterCode: string): string[] {
	return [`shelter:${shelterCode}`, 'registration_staff'];
}

/** Shelter-scoped manager roles (Station 2 + shelter edit) for any `E2E` shelter code. */
export function shelterManagerRoles(shelterCode: string): string[] {
	return [`shelter:${shelterCode}`, 'shelter_manager'];
}

// ─── App proxy ─────────────────────────────────────────────────────────────────

/** Base URL of the previewed app; keep in sync with `playwright.config.ts`. */
export const APP_BASE_URL = process.env.PLAYWRIGHT_TEST_BASE_URL ?? 'http://localhost:4173';

/**
 * Where the app's browser code reaches CouchDB: `PUBLIC_COUCH_PROXY` of the build under test
 * (`.env.test`, `Dockerfile.prod`). Node serves it. The only place in `e2e/` that names it.
 */
export const COUCH_PATH = '/api/couch';

/** `page.route` / `page.unroute` glob of every CouchDB request the browser makes. */
export const BROWSER_COUCH = `**${COUCH_PATH}/**`;

/** The CouchDB path of a browser request (`/<db>/<doc>`), or null when it is another request. */
export function couchPathOf(url: string | URL): string | null {
	const { pathname } = new URL(url);
	return pathname.startsWith(`${COUCH_PATH}/`) ? pathname.slice(COUCH_PATH.length) : null;
}

/**
 * For a build with an empty PUBLIC_COUCH_PROXY only: its browser code calls `COUCH_BASE` directly,
 * which has no CORS, so those requests are sent through the app. The build the suites use calls
 * `COUCH_PATH` by itself and this matches nothing. Call before the first navigation.
 */
export async function routeBrowserCouchThroughApp(page: Page): Promise<void> {
	await page.route(`${COUCH_BASE}/**`, async (route) => {
		const request = route.request();
		const corsHeaders = {
			'access-control-allow-origin': new URL(APP_BASE_URL).origin,
			'access-control-allow-credentials': 'true',
			'access-control-allow-methods': 'GET, HEAD, POST, PUT, DELETE, OPTIONS',
			'access-control-allow-headers':
				request.headers()['access-control-request-headers'] ?? 'Content-Type, Accept',
			'access-control-expose-headers': 'ETag, Location, Content-Type'
		};
		if (request.method() === 'OPTIONS') {
			await route.fulfill({ status: 204, headers: corsHeaders });
			return;
		}
		const url = `${APP_BASE_URL}${COUCH_PATH}${request.url().slice(COUCH_BASE.length)}`;
		const response = await route.fetch({ url }).catch(() => null);
		// The page navigated or closed mid-request (a `_changes` long-poll): nobody waits for it.
		if (!response) return;
		await route
			.fulfill({ response, headers: { ...response.headers(), ...corsHeaders } })
			.catch(() => undefined);
	});
}

// ─── Document access ───────────────────────────────────────────────────────────

export type CouchDocument = Record<string, unknown> & { _id: string; _rev?: string };

export async function getDocument(db: string, id: string): Promise<CouchDocument | null> {
	const res = await couchReq('GET', `/${db}/${encodeURIComponent(id)}`);
	if (res.status === 404) return null;
	if (res.status >= 400 || !res.data || typeof res.data !== 'object') {
		throw new Error(`Could not read ${id} from ${db} (HTTP ${res.status})`);
	}
	return res.data as CouchDocument;
}

export async function putDocument(db: string, doc: CouchDocument): Promise<void> {
	const res = await couchReq('PUT', `/${db}/${encodeURIComponent(doc._id)}`, doc);
	if (res.status >= 400) {
		throw new Error(`Could not seed ${doc._id} in ${db} (HTTP ${res.status})`);
	}
}

export async function allDocuments(db: string): Promise<CouchDocument[]> {
	const res = await couchReq('GET', `/${db}/_all_docs?include_docs=true`);
	if (res.status >= 400 || !res.data || typeof res.data !== 'object') {
		throw new Error(`Could not list ${db} during E2E setup/cleanup`);
	}
	const rows = (res.data as { rows?: Array<{ doc?: CouchDocument }> }).rows ?? [];
	return rows.flatMap((row) => (row.doc ? [row.doc] : []));
}

/** The database's current update sequence, to pass later to `documentsChangedSince`. */
export async function updateSeq(db: string): Promise<string> {
	const res = await couchReq('GET', `/${db}`);
	const seq = (res.data as { update_seq?: unknown } | null)?.update_seq;
	if (res.status >= 400 || seq === undefined) {
		throw new Error(`Could not read the update sequence of ${db} (HTTP ${res.status})`);
	}
	return String(seq);
}

/**
 * Live documents written to `db` after `since`. Reads the changes feed, so the cost grows with
 * what the run wrote, not with the size of the database.
 */
export async function documentsChangedSince(db: string, since: string): Promise<CouchDocument[]> {
	const res = await couchReq(
		'GET',
		`/${db}/_changes?include_docs=true&since=${encodeURIComponent(since)}`
	);
	if (res.status >= 400 || !res.data || typeof res.data !== 'object') {
		throw new Error(`Could not read changes of ${db} (HTTP ${res.status})`);
	}
	const results =
		(res.data as { results?: Array<{ deleted?: boolean; doc?: CouchDocument }> }).results ?? [];
	return results.flatMap((row) => (row.doc && !row.deleted ? [row.doc] : []));
}

/** The documents one test run wrote, read from each database's changes feed since `start`. */
export class RunChanges {
	#since = new Map<string, string>();

	async start(dbs: readonly string[]): Promise<void> {
		for (const db of dbs) this.#since.set(db, await updateSeq(db));
	}

	documents(db: string): Promise<CouchDocument[]> {
		const since = this.#since.get(db);
		if (since === undefined) {
			throw new Error(`No start sequence for ${db}: cannot find this run's documents`);
		}
		return documentsChangedSince(db, since);
	}
}

export async function deleteDocument(db: string, doc: CouchDocument): Promise<void> {
	const rev = doc._rev;
	if (typeof rev !== 'string') return;
	const res = await couchReq(
		'DELETE',
		`/${db}/${encodeURIComponent(doc._id)}?rev=${encodeURIComponent(rev)}`
	);
	if (res.status >= 400 && res.status !== 404) {
		throw new Error(`Could not remove E2E document ${doc._id} (HTTP ${res.status})`);
	}
}
