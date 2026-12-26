/**
 * Re-runnable backfill of `volunteer.skill_verifications` (CR-281 part E, #1635): every controlled
 * skill a volunteer holds without a review entry gets `{ status: 'pending' }`, so the person shows
 * in "รอตรวจอาสา". Run it in every shelter before the paged volunteer list goes live.
 *
 * Usage (from frontend/):
 *   pnpm backfill:volunteer-skill-review                       # dry-run (default), writes nothing
 *   pnpm backfill:volunteer-skill-review --write               # apply to every shelter
 *   pnpm backfill:volunteer-skill-review --write --shelter SH004
 *
 * Needs: COUCHDB_ADMIN_URL in the environment or frontend/.env
 *
 * Which skills are controlled follows each shelter's effective catalog (the central list without
 * the items it switched off, plus its own). Only `skill_verifications` changes and existing entries
 * are kept, so a second run finds nothing. Documents are written by `_rev`; one changed meanwhile
 * is read again. Prints counts and document ids only, never names.
 */

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
	controlledSkillsFromMaster,
	effectiveSkillItems,
	skillsMissingReview,
	withPendingSkillReviews,
	type ControlledSkill,
	type SkillCatalogDoc
} from '$lib/features/volunteers/domain/skill-review';
import type { VerificationRecord } from '$lib/features/volunteers/domain/verification';

const READ_PAGE = 500;
const WRITE_BATCH = 50;
const ATTEMPTS = 3;
const CATALOG_ID = 'master_data:volunteer_skills';

function loadEnv(): Record<string, string> {
	const envPath = resolve(process.cwd(), '.env');
	if (!existsSync(envPath)) return {};
	return Object.fromEntries(
		readFileSync(envPath, 'utf-8')
			.split('\n')
			.map((line) => line.trim())
			.filter((line) => line && !line.startsWith('#') && line.includes('='))
			.map((line) => {
				const eq = line.indexOf('=');
				return [
					line.slice(0, eq).trim(),
					line
						.slice(eq + 1)
						.trim()
						.replace(/^['"]|['"]$/g, '')
				];
			})
	);
}

function fail(message: string): never {
	console.error(`✗ ${message}`);
	process.exit(1);
}

interface Options {
	write: boolean;
	shelter: string | null;
}

/** An unknown flag stops the run: a typo in `--shelter` must not write to every shelter. */
function parseArgs(args: readonly string[]): Options {
	const options: Options = { write: false, shelter: null };
	let dryRun = false;
	for (let i = 0; i < args.length; i++) {
		if (args[i] === '--write') options.write = true;
		else if (args[i] === '--dry-run') dryRun = true;
		else if (args[i] === '--shelter') {
			const code = args[++i]?.trim().toUpperCase();
			if (!code || code.startsWith('--')) fail('--shelter needs a shelter code, e.g. SH004');
			options.shelter = code;
		} else fail(`unknown option: ${args[i]}`);
	}
	if (dryRun && options.write) fail('--dry-run and --write cannot be combined');
	return options;
}

const options = parseArgs(process.argv.slice(2));
const rawCouchUrl = process.env.COUCHDB_ADMIN_URL ?? loadEnv().COUCHDB_ADMIN_URL;
if (!rawCouchUrl) fail('COUCHDB_ADMIN_URL is not set (environment or frontend/.env)');

const couchUrl = new URL(rawCouchUrl);
const COUCH_AUTH = couchUrl.username
	? `Basic ${Buffer.from(`${decodeURIComponent(couchUrl.username)}:${decodeURIComponent(couchUrl.password)}`).toString('base64')}`
	: '';
couchUrl.username = '';
couchUrl.password = '';
const COUCH_URL = couchUrl.toString().replace(/\/$/, '');

/** Parsed body, or `null` for 404; any other failure throws. */
async function couch<T>(method: string, path: string, body?: unknown): Promise<T | null> {
	const res = await fetch(`${COUCH_URL}${path}`, {
		method,
		headers: {
			'Content-Type': 'application/json',
			Accept: 'application/json',
			...(COUCH_AUTH ? { Authorization: COUCH_AUTH } : {})
		},
		...(body === undefined ? {} : { body: JSON.stringify(body) })
	});
	if (res.status === 404) return null;
	const data = (await res.json().catch(() => null)) as (T & { reason?: string }) | null;
	if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${data?.reason ?? ''}`.trim());
	return data;
}

interface VolunteerDoc extends Record<string, unknown> {
	_id: string;
	_rev: string;
	type?: string;
	skills?: string[];
	skill_verifications?: Record<string, VerificationRecord>;
}
interface AllDocs<T> {
	rows: { id: string; doc?: T | null }[];
}

async function* volunteerPages(db: string): AsyncGenerator<VolunteerDoc[]> {
	let start = 'volunteer:';
	let skip = 0;
	for (;;) {
		const query = new URLSearchParams({
			include_docs: 'true',
			startkey: JSON.stringify(start),
			endkey: JSON.stringify('volunteer:\ufff0'),
			limit: String(READ_PAGE),
			skip: String(skip)
		});
		const page = await couch<AllDocs<VolunteerDoc>>('GET', `/${db}/_all_docs?${query}`);
		const rows = page?.rows ?? [];
		yield rows.flatMap((row) => (row.doc?.type === 'volunteer' ? [row.doc] : []));
		if (rows.length < READ_PAGE) return;
		start = rows[rows.length - 1].id;
		skip = 1;
	}
}

const missing = (doc: VolunteerDoc, controlled: readonly ControlledSkill[]) =>
	skillsMissingReview(doc.skills ?? [], doc.skill_verifications, controlled);

/** Write one batch by `_rev`; conflicted documents are read and planned again. Returns failures. */
async function writeBatch(
	db: string,
	batch: readonly VolunteerDoc[],
	controlled: readonly ControlledSkill[]
): Promise<string[]> {
	let docs = [...batch];
	let errors: string[] = [];
	for (let attempt = 1; attempt <= ATTEMPTS && docs.length > 0; attempt++) {
		const results = await couch<{ id: string; error?: string; reason?: string }[]>(
			'POST',
			`/${db}/_bulk_docs`,
			{
				docs: docs.map((doc) => ({
					...doc,
					skill_verifications: withPendingSkillReviews(
						doc.skills ?? [],
						doc.skill_verifications,
						controlled
					)
				}))
			}
		);
		if (!results) throw new Error(`${db} is gone`);
		const failed = results.filter((row) => row.error);
		errors = failed.map((row) => `${db}/${row.id}: ${row.error} ${row.reason ?? ''}`.trim());
		const conflicts = failed.filter((row) => row.error === 'conflict').map((row) => row.id);
		if (conflicts.length < failed.length || conflicts.length === 0) return errors;
		const fresh = await couch<AllDocs<VolunteerDoc>>('POST', `/${db}/_all_docs?include_docs=true`, {
			keys: conflicts
		});
		docs = (fresh?.rows ?? []).flatMap((row) =>
			row.doc && missing(row.doc, controlled).length > 0 ? [row.doc] : []
		);
		if (docs.length === 0) return [];
	}
	return errors;
}

interface ShelterDoc {
	type?: string;
	code?: string;
}

async function shelterCodes(): Promise<string[]> {
	const query = new URLSearchParams({
		include_docs: 'true',
		startkey: JSON.stringify('shelter:'),
		endkey: JSON.stringify('shelter:\ufff0')
	});
	const shelters = await couch<AllDocs<ShelterDoc>>('GET', `/registry/_all_docs?${query}`);
	const codes = (shelters?.rows ?? []).flatMap(({ doc }) =>
		doc?.type === 'shelter' && doc.code ? [doc.code.toUpperCase()] : []
	);
	if (!options.shelter) return [...new Set(codes)].sort();
	if (!codes.includes(options.shelter)) fail(`shelter ${options.shelter} is not in the registry`);
	return [options.shelter];
}

async function main(): Promise<void> {
	console.log('Backfill volunteer.skill_verifications (pending review of controlled skills)');
	console.log(`  couch: ${COUCH_URL}`);
	console.log(`  mode:  ${options.write ? 'WRITE' : 'DRY-RUN (pass --write to apply)'}`);

	const globalDoc = await couch<SkillCatalogDoc>('GET', `/registry/${CATALOG_ID}`);
	const errors: string[] = [];
	let total = 0;
	for (const code of await shelterCodes()) {
		const db = `shelter_${code.toLowerCase()}`;
		if (!(await couch('GET', `/${db}`))) {
			console.log(`  ${code}: no database, skipped`);
			continue;
		}
		const localDoc = await couch<SkillCatalogDoc>('GET', `/registry/${CATALOG_ID}:${code}`);
		const controlled = controlledSkillsFromMaster(effectiveSkillItems(globalDoc, localDoc));
		let scanned = 0;
		let changed = 0;
		for await (const page of volunteerPages(db)) {
			scanned += page.length;
			const todo = page.filter((doc) => missing(doc, controlled).length > 0);
			for (const doc of todo) {
				console.log(`    ${doc._id}: ${missing(doc, controlled).join(', ')}`);
			}
			if (options.write) {
				for (let i = 0; i < todo.length; i += WRITE_BATCH) {
					const batch = todo.slice(i, i + WRITE_BATCH);
					const failed = await writeBatch(db, batch, controlled);
					errors.push(...failed);
					changed += batch.length - failed.length;
				}
			} else changed += todo.length;
		}
		total += changed;
		console.log(
			`  ${code}: scanned ${scanned}, ${options.write ? 'updated' : 'would update'} ${changed}`
		);
	}
	console.log(`Total ${options.write ? 'updated' : 'to update'}: ${total}`);
	for (const line of errors) console.error(`✗ ${line}`);
	if (errors.length > 0) process.exit(1);
}

main().catch((error) => fail(error instanceof Error ? error.message : String(error)));
