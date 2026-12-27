#!/usr/bin/env tsx
/**
 * Demo data for the "ของบริจาค" tab of the centre overview (`/back-office/overview/donations`).
 * Dates are relative to the moment it runs: run it again to bring them up to date.
 *
 * Usage: pnpm seed:donation-overview [SHELTER_CODE] [--delete]
 *   SHELTER_CODE   default SH001
 *   --delete       delete this script's docs and stop
 *
 * Needs `pnpm seed:master` (catalog). Every id starts with `seed-ov-`, so a re-run and --delete
 * touch only what this wrote.
 *
 * LOCAL DEV ONLY — refuses a non-local COUCHDB_ADMIN_URL host.
 */
import { listDonationPoints } from '$lib/features/shelters/server';
import { shelterDbName } from '$lib/server/shelter-access-design';
import { assertLocalCouch, bulkDocsBatched, couchReq, displayCouchUrl } from './seed/couch';
import { buildDonationOverviewDocs, seedIdPrefixes } from './seed/donation-overview';
import { ITEM_NAME } from './seed/types';

async function find<T>(db: string, selector: Record<string, unknown>): Promise<T | undefined> {
	const { status, data } = await couchReq('POST', `/${db}/_find`, { selector, limit: 1 });
	if (status !== 200) throw new Error(`Cannot read ${db} (HTTP ${status})`);
	return (data as { docs: T[] }).docs[0];
}

async function deleteSeeded(db: string, shelterCode: string): Promise<number> {
	const deletions: { _id: string; _rev: string; _deleted: true }[] = [];
	for (const prefix of seedIdPrefixes(shelterCode)) {
		const range = [prefix, `${prefix}\ufff0`].map((k) => encodeURIComponent(JSON.stringify(k)));
		const { status, data } = await couchReq(
			'GET',
			`/${db}/_all_docs?startkey=${range[0]}&endkey=${range[1]}`
		);
		if (status !== 200) throw new Error(`Cannot read ${db} (HTTP ${status})`);
		for (const row of (data as { rows: { id: string; value: { rev: string } }[] }).rows) {
			deletions.push({ _id: row.id, _rev: row.value.rev, _deleted: true });
		}
	}
	await bulkDocsBatched(db, deletions, 150, { allowConflicts: false });
	return deletions.length;
}

async function main(): Promise<void> {
	const args = process.argv.slice(2);
	const shelterCode = (args.find((a) => !a.startsWith('--')) ?? 'SH001').toUpperCase();
	assertLocalCouch();
	const db = shelterDbName(shelterCode);
	console.log(`\nDonation overview seed → ${displayCouchUrl()} ${db}`);

	const removed = await deleteSeeded(db, shelterCode);
	console.log(`  ✓ removed ${removed} earlier seed docs`);
	if (args.includes('--delete')) return;

	const master = await find<Parameters<typeof listDonationPoints>[0]>('registry', {
		type: 'shelter',
		code: shelterCode
	});
	const rice = await find<{ _id: string; base_unit?: string }>('catalog', {
		type: 'item_master',
		name: ITEM_NAME.rice
	});
	if (!rice?.base_unit) throw new Error('No rice in the catalog — run `pnpm seed:master` first');

	const { donations, campaigns } = buildDonationOverviewDocs({
		shelterCode,
		now: Date.now(),
		pointIds: listDonationPoints(master).map((point) => point.id),
		catalogItem: { id: rice._id, unit: rice.base_unit }
	});
	await bulkDocsBatched(db, [...campaigns, ...donations], 150, { allowConflicts: false });
	console.log(`  ✓ ${donations.length} donations, ${campaigns.length} campaigns\n`);
}

main().catch((e: unknown) => {
	console.error('\nDonation overview seed failed:', e);
	process.exit(1);
});
