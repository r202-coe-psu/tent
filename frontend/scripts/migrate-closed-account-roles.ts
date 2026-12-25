/**
 * One-off, re-runnable migration for accounts closed (`active: false`) before closing did this
 * itself (CR-221 A3-10; GitHub #1735): replace the password so the account cannot sign in, and take
 * its shelter roles and grants.
 *
 * Usage (from frontend/):
 *   pnpm migrate:closed-account-roles                    # dry-run (default): report only
 *   pnpm migrate:closed-account-roles --write --confirm  # apply
 *
 * Needs: COUCHDB_ADMIN_URL in the environment or frontend/.env
 *
 * Password: every closed account, whatever its roles. It is replaced with a random one, which also
 * ends open sessions; an account opened again needs a new password (A3-8).
 *
 * Roles (A3-10): every closed volunteer account, and a closed staff account of a single shelter.
 * A soft-deleted account is skipped: deleting it took its roles, it cannot be opened from the user
 * page, and the grants left on it are replaced if it is ever restored.
 * A closed staff account that holds or ever held several shelters is listed and keeps its roles: a
 * manager's close takes only their own shelter (A3-7) and the account does not say who closed it.
 * A system admin decides those one by one. To take some shelters' roles and keep others, edit the
 * account under system-management. Neither that form nor `PUT /api/v1/users` `roles` can leave an
 * account with no shelter, so to take them all open the account and close it again as a system
 * admin (`PUT /api/v1/users` `active: true`, then `active: false`): that close takes every
 * shelter's roles and writes their audits (A3-7). Leaving the roles in place needs no action.
 *
 * Run it after the code that closes accounts the new way is deployed (staging before production,
 * central before edge), so no account is closed with the old code in between.
 * Each account is re-read and re-planned against its latest `_rev` before it is written, then one
 * `role_grant.revoked` audit (`context.cause: account_disabled`) per role goes to the `shelter_*`
 * database of that shelter. A failed audit write is retried, then reported with its fields so it
 * can be backfilled; the account stays changed. Safe to run again: roles already taken are not
 * audited twice, and a closed account only gets another random password. Exits non-zero if the users could not be read or a write failed.
 */

import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { ulid } from '$lib/db/ulid';
import {
	ambiguousShelters,
	closedRoleAuditDoc,
	needsPasswordLock,
	parseMigrationArgs,
	planClosedAccountRoles,
	withLockedPassword,
	type ClosedAccountDoc
} from './migrations/closed-account-roles';

function loadEnv(): Record<string, string> {
	const envPath = resolve(process.cwd(), '.env');
	if (!existsSync(envPath)) return {};
	return Object.fromEntries(
		readFileSync(envPath, 'utf-8')
			.split('\n')
			.map((l) => l.trim())
			.filter((l) => l && !l.startsWith('#') && l.includes('='))
			.map((l) => {
				const eq = l.indexOf('=');
				return [
					l.slice(0, eq).trim(),
					l
						.slice(eq + 1)
						.trim()
						.replace(/^['"]|['"]$/g, '')
				];
			})
	);
}

function parseCouchUrl(raw: string): { baseUrl: string; authHeader: string } {
	const url = new URL(raw);
	const authHeader =
		url.username || url.password
			? `Basic ${Buffer.from(`${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`).toString('base64')}`
			: '';
	url.username = '';
	url.password = '';
	return { baseUrl: url.toString().replace(/\/$/, ''), authHeader };
}

const args = parseMigrationArgs(process.argv.slice(2));
if (!args.ok) {
	console.error(`✗ ${args.error}`);
	console.error('  Usage: pnpm migrate:closed-account-roles [--dry-run]');
	console.error('         pnpm migrate:closed-account-roles --write --confirm');
	process.exit(1);
}
const WRITE = args.write;

const env = loadEnv();
const rawCouchUrl = process.env.COUCHDB_ADMIN_URL ?? env.COUCHDB_ADMIN_URL;
if (!rawCouchUrl) {
	console.error('✗ COUCHDB_ADMIN_URL is not set');
	console.error('  Set it in the environment or frontend/.env');
	console.error('  Format: http://admin:<password>@<host>:<port>');
	process.exit(1);
}
const { baseUrl: COUCH_URL, authHeader: COUCH_AUTH } = parseCouchUrl(rawCouchUrl);

async function couchReq(
	method: string,
	path: string,
	body?: unknown
): Promise<{ status: number; data: unknown }> {
	const headers: Record<string, string> = {
		'Content-Type': 'application/json',
		Accept: 'application/json'
	};
	if (COUCH_AUTH) headers['Authorization'] = COUCH_AUTH;
	const res = await fetch(`${COUCH_URL}${path}`, {
		method,
		headers,
		...(body !== undefined ? { body: JSON.stringify(body) } : {})
	});
	const data = res.status === 204 ? null : await res.json().catch(() => null);
	return { status: res.status, data };
}

function failure(res: { status: number; data: unknown }): string {
	const detail = (res.data as { reason?: string; error?: string } | null) ?? {};
	return `${res.status} ${detail.reason ?? detail.error ?? 'unknown'}`;
}

const AUDIT_ATTEMPTS = 3;

/** Same database name rule as `shelterDbName` (kept here: that module is not loadable by plain tsx). */
const shelterDb = (code: string) => `shelter_${code.toLowerCase()}`;

async function writeAudit(
	userName: string,
	audit: Parameters<typeof closedRoleAuditDoc>[1]
): Promise<boolean> {
	const doc = closedRoleAuditDoc(userName, audit, ulid(), new Date().toISOString());
	const path = `/${shelterDb(audit.shelter_code)}/${encodeURIComponent(String(doc._id))}`;
	for (let attempt = 1; attempt <= AUDIT_ATTEMPTS; attempt++) {
		const res = await couchReq('PUT', path, doc).catch(() => ({ status: 0, data: null }));
		if (res.status < 400 && res.status !== 0) return true;
		if (res.status === 409) return true;
		await new Promise((r) => setTimeout(r, 150 * attempt));
	}
	return false;
}

const totals = { locked: 0, planned: 0, written: 0, skipped: 0, kept: 0, problems: 0, audits: 0 };

/** The roles to take, or `null` when there are none or a system admin has to decide them. */
function rolesToTake(doc: ClosedAccountDoc) {
	return ambiguousShelters(doc) ? null : planClosedAccountRoles(doc);
}

async function main(): Promise<void> {
	console.log(
		WRITE
			? '— WRITE: locking closed accounts and taking their shelter roles —'
			: '— DRY RUN (report only; nothing is written) —'
	);
	const list = await couchReq('GET', '/_users/_all_docs?include_docs=true');
	if (list.status >= 400) throw new Error(`could not read _users (${failure(list)})`);
	const rows = (list.data as { rows?: { id: string; doc?: ClosedAccountDoc }[] })?.rows ?? [];

	for (const row of rows) {
		if (row.id.startsWith('_design/') || !row.doc) continue;
		if (!needsPasswordLock(row.doc)) {
			totals.skipped += 1;
			continue;
		}
		totals.planned += 1;
		console.log(`${row.doc.name}\n  ${WRITE ? 'locking' : 'would lock'} the password`);
		const shelters = ambiguousShelters(row.doc);
		const plan = rolesToTake(row.doc);
		if (shelters) {
			totals.kept += 1;
			console.log(
				`  ! roles left for a system admin, staff of several shelters: ${shelters.join(' · ')}`
			);
		} else if (plan) {
			console.log(`  ${WRITE ? 'removing' : 'would remove'}: ${plan.removed.join(' · ')}`);
		}
		if (!WRITE) continue;

		const path = `/_users/${encodeURIComponent(row.id)}`;
		const latest = await couchReq('GET', path);
		if (latest.status >= 400) {
			totals.problems += 1;
			console.log(`  ✗ could not re-read (${failure(latest)})`);
			continue;
		}
		const doc = latest.data as ClosedAccountDoc;
		if (!needsPasswordLock(doc)) {
			console.log('  opened or deleted since read; nothing to write');
			continue;
		}
		const fresh = rolesToTake(doc);
		const put = await couchReq(
			'PUT',
			path,
			withLockedPassword(fresh?.doc ?? doc, randomBytes(32).toString('hex'))
		);
		if (put.status >= 400) {
			totals.problems += 1;
			console.log(`  ✗ write failed (${failure(put)})`);
			continue;
		}
		totals.locked += 1;
		if (fresh) totals.written += 1;
		for (const audit of fresh?.audits ?? []) {
			if (!(await writeAudit(doc.name, audit))) {
				totals.audits += 1;
				console.error(
					`  ✗ audit not written, backfill by hand: ${JSON.stringify({ user: doc.name, ...audit })}`
				);
			}
		}
	}

	console.log(
		`\n${WRITE ? 'WRITE' : 'DRY-RUN'} — closed accounts ${totals.planned}, locked ${totals.locked}, ` +
			`roles taken ${totals.written}, roles left for a system admin ${totals.kept}, ` +
			`not closed ${totals.skipped}, failed ${totals.problems}, audits missing ${totals.audits}` +
			(WRITE ? '' : ' (re-run with --write --confirm)')
	);
	if (totals.problems > 0 || totals.audits > 0) process.exit(1);
}

main().catch((e) => {
	console.error(`✗ ${e instanceof Error ? e.message : String(e)}`);
	process.exit(1);
});
