#!/usr/bin/env tsx
/**
 * Remove the bulk evacuee volume written by seed-bulk-evacuees.ts: evacuees in the reserved bulk
 * ULID window (`seed/seed-ulid.ts`, #1678) plus `seed-bulk:` households and movements. Evacuees
 * written before #1678 (`evacuee:seed-bulk:…`) are removed too, so an old volume can be cleared
 * before re-seeding. The staging volume, people registered through the app and everything else in
 * the shelter DB are left untouched.
 *
 * Usage (from frontend/):
 *   pnpm unseed:bulk-evacuees --shelter=SH001              (dry-run: counts only)
 *   pnpm unseed:bulk-evacuees --shelter=SH001 --confirm    (delete)
 *
 * Needs: CouchDB running + COUCHDB_ADMIN_URL in frontend/.env
 */
import { shelterDbName } from '$lib/server/shelter-access-design';
import { isLargeVolume, LARGE_VOLUME_WARNING } from './seed/bulk-volume';
import { assertLocalCouch, couchReq, displayCouchUrl } from './seed/couch';
import { isSeedEvacueeId, seedEvacueeIdRange } from './seed/seed-ulid';
import { findDocsByPrefix, type CouchReq } from './unseed-stock';

const ID_PREFIX = 'seed-bulk';
const DELETE_CHUNK = 500;
const DOC_KINDS = ['evacuee', 'household', 'movement'] as const;

/**
 * Bulk seed evacuees (`evacuee:{ULID}` in the bulk window) of one shelter DB. The window is shared
 * by every shelter: this stays per-shelter only because each shelter's bulk volume is written to
 * its own `shelter_{code}` DB, so the range read never sees another shelter's people.
 */
async function findBulkSeedEvacuees(
	db: string,
	req: CouchReq
): Promise<Array<{ id: string; rev: string }>> {
	const range = seedEvacueeIdRange('bulk');
	const startkey = encodeURIComponent(JSON.stringify(range.startkey));
	const endkey = encodeURIComponent(JSON.stringify(range.endkey));
	const { status, data } = await req(
		'GET',
		`/${encodeURIComponent(db)}/_all_docs?startkey=${startkey}&endkey=${endkey}`
	);
	if (status === 404) return [];
	if (status !== 200) throw new Error(`Cannot list bulk seed evacuees in "${db}" (HTTP ${status})`);
	const rows = (data as { rows?: Array<{ id?: string; value?: { rev?: string } }> })?.rows ?? [];
	return rows
		.filter((r): r is { id: string; value: { rev: string } } =>
			Boolean(r.id && isSeedEvacueeId(r.id, 'bulk') && r.value?.rev)
		)
		.map((r) => ({ id: r.id, rev: r.value.rev }));
}

export async function unseedBulkEvacuees(
	shelter: string,
	options: { confirm?: boolean; req?: CouchReq } = {}
): Promise<{ db: string; counts: Record<string, number> }> {
	const req = options.req ?? couchReq;
	const db = shelterDbName(shelter);
	const codeSlug = shelter.toLowerCase();
	const counts: Record<string, number> = {};
	const docs: Array<{ id: string; rev: string }> = [];

	for (const kind of DOC_KINDS) {
		// Households and movements keep the prefix; for evacuees it finds the pre-#1678 ids.
		const found = await findDocsByPrefix(db, `${kind}:${ID_PREFIX}:${codeSlug}:`, req);
		if (kind === 'evacuee') found.push(...(await findBulkSeedEvacuees(db, req)));
		counts[kind] = found.length;
		docs.push(...found);
	}

	console.log(`\nBulk evacuee volume in ${db} → ${displayCouchUrl()}`);
	for (const kind of DOC_KINDS) console.log(`  ${kind}: ${counts[kind]}`);

	if (isLargeVolume(docs.length)) console.log(`\n${LARGE_VOLUME_WARNING}`);

	if (!options.confirm) {
		console.log(`\nDry-run only. Add --confirm to delete ${docs.length} docs.\n`);
		return { db, counts };
	}

	let deleted = 0;
	const failures: string[] = [];
	for (let i = 0; i < docs.length; i += DELETE_CHUNK) {
		const chunk = docs.slice(i, i + DELETE_CHUNK);
		const { status, data } = await req('POST', `/${db}/_bulk_docs`, {
			docs: chunk.map((d) => ({ _id: d.id, _rev: d.rev, _deleted: true }))
		});
		if (status !== 201 || !Array.isArray(data)) {
			throw new Error(`Cannot delete docs from ${db} (HTTP ${status})`);
		}
		for (const row of data as Array<{ id?: string; ok?: boolean; error?: string }>) {
			if (row.ok) deleted += 1;
			else failures.push(`${row.id}: ${row.error ?? 'unknown'}`);
		}
	}
	console.log(`\n  ✓ deleted ${deleted} of ${docs.length} docs from ${db}\n`);
	if (failures.length > 0) {
		throw new Error(
			`${failures.length} docs failed to delete, e.g. ${failures.slice(0, 3).join('; ')}`
		);
	}
	return { db, counts };
}

async function main(): Promise<void> {
	const argv = process.argv.slice(2);
	assertLocalCouch();
	const shelter = argv
		.find((a) => a.startsWith('--shelter='))
		?.split('=')[1]
		?.trim();
	if (!shelter) throw new Error('--shelter=<code> is required');
	await unseedBulkEvacuees(shelter, { confirm: argv.includes('--confirm') });
}

if (process.argv[1]?.endsWith('unseed-bulk-evacuees.ts')) {
	main().catch((err: unknown) => {
		console.error('\nUnseed bulk evacuees failed:', err);
		process.exit(1);
	});
}
