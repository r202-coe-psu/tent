/**
 * One-off, re-runnable migration: take the shelter roles and grants off accounts that
 * were closed (`active: false`) before closing started to do it (CR A3-10 of
 * draft-volunteer-access-notice; GitHub #1735).
 *
 * Usage (from frontend/):
 *   pnpm migrate:closed-account-roles                    # dry-run (default): report only
 *   pnpm migrate:closed-account-roles --write --confirm  # apply
 *
 * Needs: COUCHDB_ADMIN_URL in the environment or frontend/.env
 *
 * Scope (A3-10): every closed volunteer account, and a closed staff account of a single shelter.
 * A soft-deleted account is skipped: deleting it took its roles, it cannot be opened from the user
 * page, and the grants left on it are replaced if it is ever restored.
 * A closed staff account that holds or ever held several shelters is listed and never written: a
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
 * can be backfilled; the account stays changed. Idempotent: an account with nothing left to take is
 * skipped. Exits non-zero if the users could not be read or a write failed.
 */

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { ulid } from '$lib/db/ulid';
import {
	ambiguousShelters,
	closedRoleAuditDoc,
	parseMigrationArgs,
	planClosedAccountRoles,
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

const totals = { planned: 0, written: 0, skipped: 0, ambiguous: 0, problems: 0, auditsMissing: 0 };

async function main(): Promise<void> {
	console.log(
		WRITE
			? '— WRITE: taking shelter roles off closed accounts —'
			: '— DRY RUN (report only; nothing is written) —'
	);
	const list = await couchReq('GET', '/_users/_all_docs?include_docs=true');
	if (list.status >= 400) throw new Error(`could not read _users (${failure(list)})`);
	const rows = (list.data as { rows?: { id: string; doc?: ClosedAccountDoc }[] })?.rows ?? [];

	for (const row of rows) {
		if (row.id.startsWith('_design/') || !row.doc) continue;
		const plan = planClosedAccountRoles(row.doc);
		if (!plan) {
			totals.skipped += 1;
			continue;
		}
		const shelters = ambiguousShelters(row.doc);
		if (shelters) {
			totals.ambiguous += 1;
			console.log(
				`${row.doc.name}\n  ! left for a system admin, staff of several shelters: ${shelters.join(' · ')}`
			);
			continue;
		}
		totals.planned += 1;
		console.log(
			`${row.doc.name}\n  ${WRITE ? 'removing' : 'would remove'}: ${plan.removed.join(' · ')}`
		);
		if (!WRITE) continue;

		const path = `/_users/${encodeURIComponent(row.id)}`;
		const latest = await couchReq('GET', path);
		const fresh =
			latest.status < 400 ? planClosedAccountRoles(latest.data as ClosedAccountDoc) : null;
		if (latest.status >= 400) {
			totals.problems += 1;
			console.log(`  ✗ could not re-read (${failure(latest)})`);
			continue;
		}
		if (ambiguousShelters(latest.data as ClosedAccountDoc)) {
			totals.ambiguous += 1;
			console.log('  ! now holds several shelters; left for a system admin');
			continue;
		}
		if (!fresh) {
			console.log('  already fixed since read; nothing to write');
			continue;
		}
		const put = await couchReq('PUT', path, fresh.doc);
		if (put.status >= 400) {
			totals.problems += 1;
			console.log(`  ✗ write failed (${failure(put)})`);
			continue;
		}
		totals.written += 1;
		for (const audit of fresh.audits) {
			if (!(await writeAudit(fresh.doc.name, audit))) {
				totals.auditsMissing += 1;
				console.error(
					`  ✗ audit not written, backfill by hand: ${JSON.stringify({ user: fresh.doc.name, ...audit })}`
				);
			}
		}
	}

	console.log(
		`\n${WRITE ? 'WRITE' : 'DRY-RUN'} — to change ${totals.planned}, written ${totals.written}, ` +
			`left alone ${totals.skipped}, for a system admin ${totals.ambiguous}, failed ${totals.problems}, audits missing ${totals.auditsMissing}` +
			(WRITE ? '' : ' (re-run with --write --confirm)')
	);
	if (totals.problems > 0 || totals.auditsMissing > 0) process.exit(1);
}

main().catch((e) => {
	console.error(`✗ ${e instanceof Error ? e.message : String(e)}`);
	process.exit(1);
});
