/**
 * One-off, re-runnable migration: rewrite "ศูนย์อพยพ" → "ศูนย์พักพิง" in stored data (GitHub #1717).
 *
 * Usage (from frontend/):
 *   pnpm migrate:shelter-term                          # dry-run (default): report only
 *   pnpm migrate:shelter-term --scan-all               # dry-run + report leftovers in every DB
 *   pnpm migrate:shelter-term --write --confirm        # apply
 *
 * Needs: COUCHDB_ADMIN_URL in the environment or frontend/.env
 *
 * Scope (written): `registry` docs of type `master_data` (item label_th / label / label_th_short /
 * description) and `shelter` (name, shelter_type). The sync worker re-projects changed shelters
 * into Mongo `public_shelters`, so Mongo needs no separate step.
 * Not written: any other doc (audit logs, history). `--scan-all` only lists where the old term
 * still appears, for a manual decision.
 * Each write re-reads the doc and re-plans it against its latest `_rev`. Idempotent: the new term
 * does not contain the old one, so a re-run changes nothing.
 * Exits non-zero if a DB could not be read or a write failed.
 */

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
	findOldTermPaths,
	parseMigrationArgs,
	planTermMigration,
	type CouchDoc,
	type TermChange
} from './migrations/shelter-term';

function loadEnv(): Record<string, string> {
	const envPath = resolve(process.cwd(), '.env');
	if (!existsSync(envPath)) return {};
	return Object.fromEntries(
		readFileSync(envPath, 'utf-8')
			.split('\n')
			.map((line) => line.trim())
			.filter((line) => line && !line.startsWith('#') && line.includes('='))
			.map((line) => {
				const separator = line.indexOf('=');
				return [
					line.slice(0, separator).trim(),
					line
						.slice(separator + 1)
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
	console.error(args.error);
	process.exit(1);
}
const env = loadEnv();
const rawCouchUrl = process.env.COUCHDB_ADMIN_URL ?? env.COUCHDB_ADMIN_URL;
if (!rawCouchUrl) throw new Error('COUCHDB_ADMIN_URL is not set in frontend/.env');
const { baseUrl, authHeader } = parseCouchUrl(rawCouchUrl);

const REGISTRY_DB = 'registry';
const PAGE = 1000;

async function couchReq(method: string, path: string, body?: unknown) {
	const headers: Record<string, string> = { 'Content-Type': 'application/json' };
	if (authHeader) headers.Authorization = authHeader;
	const response = await fetch(`${baseUrl}${path}`, {
		method,
		headers,
		...(body === undefined ? {} : { body: JSON.stringify(body) })
	});
	return { status: response.status, data: await response.json().catch(() => null) };
}

async function* allDocs(db: string): AsyncGenerator<CouchDoc> {
	let startkey: string | undefined;
	for (;;) {
		const params = new URLSearchParams({ include_docs: 'true', limit: String(PAGE + 1) });
		if (startkey !== undefined) params.set('startkey', JSON.stringify(startkey));
		const res = await couchReq('GET', `/${encodeURIComponent(db)}/_all_docs?${params}`);
		if (res.status >= 400) throw new Error(`โหลด ${db} ไม่สำเร็จ (${res.status})`);
		const rows = (res.data as { rows?: Array<{ id: string; doc?: CouchDoc }> })?.rows ?? [];
		for (const row of rows.slice(0, PAGE)) if (row.doc) yield row.doc;
		if (rows.length <= PAGE) return;
		startkey = rows[PAGE].id;
	}
}

type Result = 'would_update' | 'updated' | 'failed';
type ReportRow = {
	_id: string;
	type: unknown;
	changes: TermChange[];
	result: Result;
	error?: string;
};

async function writeOne(id: string, now: string, runId: string): Promise<ReportRow | null> {
	const path = `/${REGISTRY_DB}/${encodeURIComponent(id)}`;
	const latest = await couchReq('GET', path);
	if (latest.status >= 400) {
		return { _id: id, type: null, changes: [], result: 'failed', error: `read ${latest.status}` };
	}
	const plan = planTermMigration(latest.data as CouchDoc, now, runId);
	if (!plan) return null;
	const res = await couchReq('PUT', path, plan.doc);
	const row = { _id: id, type: plan.doc.type, changes: plan.changes };
	if (res.status < 300) return { ...row, result: 'updated' };
	const reason = (res.data as { reason?: string } | null)?.reason ?? 'unknown';
	return { ...row, result: 'failed', error: `${res.status}: ${reason}` };
}

async function main() {
	if (!args.ok) return;
	const now = new Date().toISOString();
	const runId = `shelter-term-${now.replace(/[-:.TZ]/g, '')}`;

	const report: ReportRow[] = [];
	for await (const doc of allDocs(REGISTRY_DB)) {
		const plan = planTermMigration(doc, now, runId);
		if (!plan) continue;
		if (!args.write) {
			report.push({ _id: doc._id, type: doc.type, changes: plan.changes, result: 'would_update' });
			continue;
		}
		const row = await writeOne(doc._id, now, runId);
		if (row) report.push(row);
	}

	const leftovers: Array<{ db: string; _id: string; type: unknown; fields: string[] }> = [];
	if (args.scanAll) {
		const dbs = await couchReq('GET', '/_all_dbs');
		if (dbs.status >= 400) throw new Error(`โหลดรายชื่อ DB ไม่สำเร็จ (${dbs.status})`);
		for (const db of (dbs.data as string[]).filter((name) => !name.startsWith('_'))) {
			for await (const doc of allDocs(db)) {
				// In dry-run the registry docs above would be rewritten; only list what stays behind.
				if (db === REGISTRY_DB && planTermMigration(doc, now, runId)) continue;
				const fields = findOldTermPaths(doc);
				if (fields.length) leftovers.push({ db, _id: doc._id, type: doc.type, fields });
			}
		}
	}

	console.log(
		JSON.stringify(
			{
				mode: args.write ? 'write' : 'dry-run',
				runId,
				count: report.length,
				docs: report,
				...(args.scanAll ? { leftovers } : {})
			},
			null,
			2
		)
	);
	if (report.some((row) => row.result === 'failed')) process.exitCode = 1;
}

main().catch((error) => {
	console.error('Fatal:', error instanceof Error ? error.message : error);
	process.exit(1);
});
