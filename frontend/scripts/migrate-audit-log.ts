/**
 * Copies the `audit` entries of no shelter from `registry` to the `audit_log` database (#1693).
 *
 *   pnpm migrate:audit-log                    # dry-run: counts only
 *   pnpm migrate:audit-log --write --confirm
 *
 * Run `pnpm db:sync` first so `audit_log` exists with its design doc. Idempotent: an entry that
 * `audit_log` holds already is skipped. Nothing is deleted, and old shelter copies stay in
 * `registry`. Needs COUCHDB_ADMIN_URL in the environment or frontend/.env.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { migrateAuditLog } from '../src/lib/server/audit-log-migration';

function couchAdminUrl(): URL {
	const envPath = resolve(process.cwd(), '.env');
	const fromFile = existsSync(envPath)
		? /^COUCHDB_ADMIN_URL\s*=\s*['"]?([^'"\s]+)/m.exec(readFileSync(envPath, 'utf-8'))?.[1]
		: undefined;
	const raw = process.env.COUCHDB_ADMIN_URL ?? fromFile;
	if (!raw) throw new Error('COUCHDB_ADMIN_URL is not set in frontend/.env');
	return new URL(raw);
}

const args = new Set(process.argv.slice(2));
const write = args.has('--write');

async function main() {
	if (write && !args.has('--confirm')) throw new Error('--write requires --confirm');
	const url = couchAdminUrl();
	const credentials = `${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`;
	const headers: Record<string, string> = { 'Content-Type': 'application/json' };
	if (url.username) headers.Authorization = `Basic ${Buffer.from(credentials).toString('base64')}`;
	const base = `${url.origin}${url.pathname.replace(/\/$/, '')}`;

	const mode = write ? 'write' : 'dry-run';
	const report = await migrateAuditLog(async (method, path, body) => {
		const res = await fetch(`${base}${path}`, {
			method,
			headers,
			...(body === undefined ? {} : { body: JSON.stringify(body) })
		});
		return { status: res.status, data: await res.json().catch(() => null) };
	}, mode);
	console.log(JSON.stringify({ mode, ...report }, null, 2));
	if (mode === 'write' && !report.complete) process.exitCode = 1;
}

main().catch((error) => {
	console.error('Fatal:', error instanceof Error ? error.message : error);
	process.exit(1);
});
