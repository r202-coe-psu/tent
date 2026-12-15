/**
 * Moves the central `audit_log` database into `audit` entries of each `shelter_*` and `registry`
 * database (#1693).
 *
 *   pnpm migrate:audit-log                    # dry-run: counts only
 *   pnpm migrate:audit-log --write --confirm
 *   pnpm migrate:audit-log --drop --confirm   # deletes `audit_log`, cannot be undone
 *
 * Deploy the new design docs, the app and the worker first, so nothing writes to `audit_log` any
 * more. Idempotent: entries that are already there are skipped. `--drop` writes nothing and
 * refuses while any event is not in its new database.
 * Needs COUCHDB_ADMIN_URL in the environment or frontend/.env.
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
const drop = args.has('--drop');

async function main() {
	if (write && drop) throw new Error('run --write first, check the counts, then run --drop');
	if ((write || drop) && !args.has('--confirm')) {
		throw new Error(`${write ? '--write' : '--drop'} requires --confirm`);
	}
	const url = couchAdminUrl();
	const credentials = `${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`;
	const headers: Record<string, string> = { 'Content-Type': 'application/json' };
	if (url.username) headers.Authorization = `Basic ${Buffer.from(credentials).toString('base64')}`;
	const base = `${url.origin}${url.pathname.replace(/\/$/, '')}`;

	const mode = write ? 'write' : drop ? 'drop' : 'dry-run';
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
