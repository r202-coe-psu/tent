/**
 * One-off, re-runnable migration: move count-unit ingredients with a non-whole quantity
 * (e.g. 0.015 bottle of oil) out of recipe `ingredients` into `description`
 * (CR draft-recipe-description-field FR-7; GitHub #1553).
 *
 * Usage (from frontend/):
 *   pnpm migrate:recipe-whole-qty                    # dry-run (default): report only
 *   pnpm migrate:recipe-whole-qty --write --confirm  # apply
 *
 * Needs: COUCHDB_ADMIN_URL in the environment or frontend/.env
 *
 * Scope: every recipe in `catalog` and every `override` recipe in each `shelter_*` DB. A
 * shelter-authored (non-override) recipe with the same problem is outside FR-7: it is only
 * reported for a manual fix, never written.
 * Each moved ingredient becomes a `<item name> <quantity> <unit>` line appended to `description`.
 * A recipe is skipped and reported for a manual fix when removing the ingredients would leave
 * none, when `description` would exceed 2000 characters, or when an item_master is missing.
 * Each write re-reads the doc and re-plans it against its latest `_rev`. Idempotent: a migrated
 * recipe has no fractional count ingredient left, so a re-run changes nothing.
 * Exits non-zero if a DB could not be read or a write failed.
 */

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// The catalog barrel re-exports .svelte components, which plain `tsx` cannot load.
import { isItemMaster, isRecipe, type Recipe } from '$lib/features/catalog/domain/catalog';
import { isUnitOfMeasure, type UnitOfMeasure } from '$lib/features/catalog/domain/unit-of-measure';
import {
	parseMigrationArgs,
	planRecipeMigration,
	type RecipeMigrationContext
} from '$lib/server/recipe-whole-qty-migration';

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
	console.error('  Usage: pnpm migrate:recipe-whole-qty [--dry-run]');
	console.error('         pnpm migrate:recipe-whole-qty --write --confirm');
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

async function allDocs(db: string): Promise<unknown[]> {
	const res = await couchReq('GET', `/${encodeURIComponent(db)}/_all_docs?include_docs=true`);
	if (res.status >= 400) throw new Error(`could not read ${db} (${failure(res)})`);
	const rows = (res.data as { rows?: { id: string; doc?: unknown }[] })?.rows ?? [];
	return rows.filter((r) => !r.id.startsWith('_design/') && r.doc).map((r) => r.doc);
}

async function shelterDbs(): Promise<string[]> {
	const res = await couchReq('GET', '/_all_dbs');
	if (res.status >= 400) throw new Error(`could not list databases (${failure(res)})`);
	return ((res.data as string[] | null) ?? []).filter((db) => db.startsWith('shelter_'));
}

function itemNames(docs: unknown[]): Map<string, string> {
	return new Map(docs.filter(isItemMaster).map((item) => [item._id, item.name]));
}

const totals = { migrated: 0, skipped: 0, outOfScope: 0, problems: 0 };

async function migrateDb(
	db: string,
	recipes: Recipe[],
	ctx: Omit<RecipeMigrationContext, 'now'>
): Promise<void> {
	for (const recipe of recipes) {
		const label = `${db}/${recipe._id} (${recipe.label})`;
		const plan = planRecipeMigration(recipe, { ...ctx, now: new Date().toISOString() });
		if (plan.kind === 'unchanged') continue;
		if (plan.kind === 'skip') {
			totals.skipped += 1;
			console.log(`${label}\n  skipped (${plan.reason}): ${plan.detail.join(' · ')}`);
			continue;
		}
		if (!WRITE) {
			totals.migrated += 1;
			console.log(`${label}\n  would move: ${plan.moved.join(' · ')}`);
			continue;
		}

		const docPath = `/${encodeURIComponent(db)}/${encodeURIComponent(recipe._id)}`;
		const latest = await couchReq('GET', docPath);
		if (latest.status >= 400 || !isRecipe(latest.data)) {
			totals.problems += 1;
			console.log(`${label}\n  ✗ could not re-read (${failure(latest)})`);
			continue;
		}
		const fresh = planRecipeMigration(latest.data, { ...ctx, now: new Date().toISOString() });
		if (fresh.kind === 'unchanged') {
			console.log(`${label}\n  already fixed since read; nothing to write`);
			continue;
		}
		if (fresh.kind === 'skip') {
			totals.skipped += 1;
			console.log(`${label}\n  skipped (${fresh.reason}): ${fresh.detail.join(' · ')}`);
			continue;
		}
		const put = await couchReq('PUT', docPath, fresh.doc);
		if (put.status >= 400) {
			totals.problems += 1;
			console.log(`${label}\n  ✗ write failed (${failure(put)})`);
			continue;
		}
		totals.migrated += 1;
		console.log(`${label}\n  moved: ${fresh.moved.join(' · ')}`);
	}
}

/** Shelter-authored recipes are outside FR-7: list the broken ones so staff fix them by hand. */
function reportOutOfScope(
	db: string,
	recipes: Recipe[],
	ctx: Omit<RecipeMigrationContext, 'now'>
): void {
	for (const recipe of recipes) {
		const plan = planRecipeMigration(recipe, { ...ctx, now: new Date().toISOString() });
		if (plan.kind === 'unchanged') continue;
		totals.outOfScope += 1;
		const detail = plan.kind === 'migrate' ? plan.moved : plan.detail;
		console.log(
			`${db}/${recipe._id} (${recipe.label})\n  not migrated (shelter recipe, fix by hand): ${detail.join(' · ')}`
		);
	}
}

async function main(): Promise<void> {
	console.log(
		WRITE
			? '— WRITE: moving fractional count-unit ingredients into recipe descriptions —'
			: '— DRY RUN (report only; nothing is written) —'
	);

	const catalog = await allDocs('catalog');
	const units: UnitOfMeasure[] = catalog.filter(isUnitOfMeasure);
	const catalogItems = itemNames(catalog);
	await migrateDb('catalog', catalog.filter(isRecipe), {
		units,
		itemName: (id) => catalogItems.get(id)
	});

	for (const db of await shelterDbs()) {
		let docs: unknown[];
		try {
			docs = await allDocs(db);
		} catch (err) {
			totals.problems += 1;
			console.log(`${db}\n  ✗ ${err instanceof Error ? err.message : String(err)}`);
			continue;
		}
		const localItems = itemNames(docs);
		const ctx = { units, itemName: (id: string) => localItems.get(id) ?? catalogItems.get(id) };
		const recipes = docs.filter(isRecipe);
		await migrateDb(
			db,
			recipes.filter((r) => r.override),
			ctx
		);
		reportOutOfScope(
			db,
			recipes.filter((r) => !r.override),
			ctx
		);
	}

	console.log(
		`\n${WRITE ? 'Migrated' : 'Would migrate'} ${totals.migrated} recipe(s), ` +
			`skipped ${totals.skipped} (fix by hand), ` +
			`shelter recipes to fix by hand ${totals.outOfScope}, problems=${totals.problems}.`
	);
	if (totals.problems > 0) process.exitCode = 1;
}

main().catch((err) => {
	console.error('Fatal:', err instanceof Error ? err.message : err);
	process.exit(1);
});
