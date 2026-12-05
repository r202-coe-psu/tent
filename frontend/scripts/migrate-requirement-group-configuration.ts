/** One-time cutover: move catalog baselines and shelter overrides into one central CAS document.
 * Dry-run by default (read-only; run it BEFORE deploying the guards so duplicates can still be fixed through the app).
 * --write --confirm creates central_ops/requirement_group_configuration:central with a plain PUT, so it is refused if the
 * document exists. Before --write: editing is frozen, a backup exists and the legacy write guards are live; the script does
 * not check the guards, the operator must (a session write to a legacy requirement_group must return 403).
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
	findActiveItemMapConflicts,
	isRequirementGroup,
	normalizeRequirementGroup,
	requirementGroupInputSchema,
	type RequirementGroup
} from '$lib/features/sop-ratios/domain/requirement-group';
import type { RequirementGroupConfiguration } from '$lib/features/sop-ratios/domain/requirement-group-configuration';

function loadEnv(): Record<string, string> {
	const path = resolve(process.cwd(), '.env');
	if (!existsSync(path)) return {};
	return Object.fromEntries(
		readFileSync(path, 'utf8')
			.split('\n')
			.map((line) => line.trim())
			.filter((line) => line && !line.startsWith('#') && line.includes('='))
			.map((line) => {
				const index = line.indexOf('=');
				return [
					line.slice(0, index).trim(),
					line
						.slice(index + 1)
						.trim()
						.replace(/^['"]|['"]$/g, '')
				];
			})
	);
}

const rawUrl = process.env.COUCHDB_ADMIN_URL ?? loadEnv().COUCHDB_ADMIN_URL;
if (!rawUrl) throw new Error('COUCHDB_ADMIN_URL is not set');
const couch = new URL(rawUrl);
const auth = `Basic ${Buffer.from(`${decodeURIComponent(couch.username)}:${decodeURIComponent(couch.password)}`).toString('base64')}`;
couch.username = '';
couch.password = '';
const base = couch.toString().replace(/\/$/, '');
const write = process.argv.includes('--write');
if (write && !process.argv.includes('--confirm')) throw new Error('--write requires --confirm');
const docPath = '/central_ops/requirement_group_configuration%3Acentral';

async function request(method: string, path: string, body?: unknown) {
	const response = await fetch(`${base}${path}`, {
		method,
		headers: {
			Authorization: auth,
			Accept: 'application/json',
			'Content-Type': 'application/json'
		},
		...(body === undefined ? {} : { body: JSON.stringify(body) })
	});
	const data = await response.json().catch(() => null);
	if (!response.ok)
		throw new Error(
			`${method} ${path} failed (${response.status}): ${(data as { reason?: string } | null)?.reason ?? 'unknown'}`
		);
	return data as Record<string, unknown>;
}

function docs(data: Record<string, unknown>): Record<string, unknown>[] {
	return ((data.rows as { doc?: Record<string, unknown> }[] | undefined) ?? [])
		.map((row) => row.doc)
		.filter((doc): doc is Record<string, unknown> => !!doc && !doc._deleted);
}

function cleanGroup(
	value: unknown,
	source: 'SPHERE_BASELINE' | 'SHELTER_OVERRIDE',
	shelterCode?: string
): RequirementGroup {
	if (
		!isRequirementGroup(value) ||
		typeof value._id !== 'string' ||
		!value._id.startsWith('requirement_group:') ||
		value._id.length <= 'requirement_group:'.length ||
		value._id.length > 255 ||
		value._id.includes('/') ||
		(value.schema_v !== 1 && value.schema_v !== 2) ||
		value.source !== source ||
		value.shelter_code !== shelterCode ||
		!requirementGroupInputSchema.safeParse(value).success
	) {
		throw new Error('พบเอกสาร requirement_group ที่ schema ไม่ถูกต้อง');
	}
	const normalized = normalizeRequirementGroup(value);
	delete normalized._rev;
	return {
		...normalized,
		source,
		...(shelterCode ? { shelter_code: shelterCode } : { shelter_code: undefined })
	};
}

function assertUnique(groups: RequirementGroup[], scope: string): void {
	for (const candidate of groups) {
		const conflict = findActiveItemMapConflicts(candidate, groups)[0];
		if (conflict) {
			throw new Error(
				`${scope}: สินค้า ${conflict.item_id} ซ้ำระหว่างกลุ่ม ${candidate.name} และ ${conflict.group_name}`
			);
		}
	}
}

async function main() {
	const centralDb = await fetch(`${base}/central_ops`, {
		headers: { Authorization: auth, Accept: 'application/json' }
	});
	if (!centralDb.ok) throw new Error(`central_ops database is unavailable (${centralDb.status})`);
	const existing = await fetch(`${base}${docPath}`, {
		headers: { Authorization: auth, Accept: 'application/json' }
	});
	if (existing.status === 200)
		throw new Error('central configuration already exists; refusing to overwrite it');
	if (existing.status !== 404)
		throw new Error(`Cannot check central configuration (${existing.status})`);

	const range = `startkey=${encodeURIComponent(JSON.stringify('requirement_group:'))}&endkey=${encodeURIComponent(JSON.stringify('requirement_group:\ufff0'))}`;
	const catalog = docs(await request('GET', `/catalog/_all_docs?include_docs=true&${range}`));
	const baseline = catalog.map((doc) => cleanGroup(doc, 'SPHERE_BASELINE'));
	assertUnique(baseline, 'baseline');

	const registry = docs(await request('GET', '/registry/_all_docs?include_docs=true'));
	const codeByDatabase = new Map<string, string>();
	for (const doc of registry) {
		if (doc._id?.toString().startsWith('shelter:') && typeof doc.code === 'string') {
			codeByDatabase.set(doc.code.toLowerCase(), doc.code);
		}
	}
	const databaseResponse = await fetch(`${base}/_all_dbs`, {
		headers: { Authorization: auth, Accept: 'application/json' }
	});
	if (!databaseResponse.ok)
		throw new Error(`Cannot list shelter databases (${databaseResponse.status})`);
	const databaseNames: unknown = await databaseResponse.json().catch(() => null);
	if (!Array.isArray(databaseNames) || !databaseNames.every((name) => typeof name === 'string')) {
		throw new Error('CouchDB returned an invalid database list');
	}
	const shelters = databaseNames
		.filter(
			(name): name is string => name.startsWith('shelter_') && name !== 'shelter_import_audit'
		)
		.map((database) => {
			const code = codeByDatabase.get(database.slice('shelter_'.length));
			if (!code) throw new Error(`No registry shelter matches database ${database}`);
			return { code, database };
		})
		.sort((a, b) => a.code.localeCompare(b.code));
	const overrides: Record<string, RequirementGroup[]> = {};
	for (const { code, database } of shelters) {
		const localDocs = docs(
			await request('GET', `/${encodeURIComponent(database)}/_all_docs?include_docs=true&${range}`)
		);
		overrides[code] = localDocs.map((doc) => cleanGroup(doc, 'SHELTER_OVERRIDE', code));
		const effective = new Map(baseline.map((group) => [group._id, group]));
		for (const group of overrides[code]) effective.set(group._id, group);
		assertUnique([...effective.values()], code);
	}

	const configuration: RequirementGroupConfiguration = {
		_id: 'requirement_group_configuration:central',
		type: 'requirement_group_configuration',
		schema_v: 1,
		baseline,
		overrides
	};
	console.log(
		`validated ${baseline.length} baseline group(s), ${shelters.length} shelter(s), ${Object.values(overrides).reduce((n, groups) => n + groups.length, 0)} override(s)`
	);
	if (!write) {
		console.log('DRY RUN: pass --write --confirm to create the central document');
		return;
	}
	await request('PUT', docPath, configuration);
	console.log('created central configuration; legacy documents were retained read-only');
}

main().catch((error: unknown) => {
	console.error(error instanceof Error ? error.message : String(error));
	process.exitCode = 1;
});
