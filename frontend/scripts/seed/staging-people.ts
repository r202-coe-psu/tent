/**
 * Staging volume people: ~1,000 evacuees across SH001–SH003 with Thai faker names.
 */
import { shelterDbName } from '$lib/server/shelter-access-design';
import type { PeopleDoc } from '$lib/features/people/domain/people';
import { bulkDocsBatched, couchReq } from './couch';
import { assertNoLegacySeedEvacuees, legacyEvacueePrefix, type CouchGet } from './legacy-seed-ids';
import { buildPeople } from './people-builder';
import { initStagingFaker } from './people-faker';
import { seedEvacueeIdRange } from './seed-ulid';
import {
	masterCodes,
	SH001_CODE,
	SH002_CODE,
	SH003_CODE,
	STAGING_VOLUME,
	type MasterLookup
} from './types';

type ShelterVolume = {
	code: string;
	count: number;
	zones: string[];
};

const SHELTER_VOLUMES: ShelterVolume[] = [
	{ code: SH001_CODE, count: STAGING_VOLUME.SH001, zones: ['Z1', 'Z2', 'Z3', 'Z4'] },
	{ code: SH002_CODE, count: STAGING_VOLUME.SH002, zones: ['Z1', 'Z2'] },
	{ code: SH003_CODE, count: STAGING_VOLUME.SH003, zones: ['Z1', 'Z2'] }
];

/** How to clear an old (pre-#1678) staging volume before seeding again. */
export const STAGING_UNSEED_HINT =
	'`pnpm unseed --confirm` then `pnpm seed` ' +
	'(docker: `docker compose -f docker-compose.yml -f docker-compose.seed.yml --profile reset run --rm reset`)';

/** Any evacuee in the staging ULID window means this shelter's volume is already written. */
export async function alreadySeeded(db: string, req: CouchGet = couchReq): Promise<boolean> {
	const range = seedEvacueeIdRange('staging');
	const startkey = encodeURIComponent(JSON.stringify(range.startkey));
	const endkey = encodeURIComponent(JSON.stringify(range.endkey));
	const { status, data } = await req(
		'GET',
		`/${db}/_all_docs?startkey=${startkey}&endkey=${endkey}&limit=5`
	);
	if (status !== 200) return false;
	const rows = (data as { rows?: unknown[] }).rows ?? [];
	return rows.length > 0;
}

function buildShelterPeople(
	master: MasterLookup,
	shelter: ShelterVolume,
	faker: ReturnType<typeof initStagingFaker>,
	globalOffset: number
): PeopleDoc[] {
	return buildPeople(
		{
			shelterCode: shelter.code,
			idPrefix: 'seed-st',
			idKind: 'staging',
			padWidth: 4,
			zones: shelter.zones,
			faker,
			vulnerableGroupCode: (key) => masterCodes(master, 'vulnerable_group', key)[0],
			transferDestCode: shelter.code === SH001_CODE ? SH002_CODE : SH001_CODE,
			allowPets: shelter.code !== SH002_CODE,
			globalOffset
		},
		{ personIndex: 0, householdIndex: 0 },
		shelter.count,
		shelter.count
	).docs;
}

export async function seedStagingPeople(master: MasterLookup): Promise<void> {
	const faker = initStagingFaker();
	let offset = 0;

	for (const shelter of SHELTER_VOLUMES) {
		const db = shelterDbName(shelter.code);
		await assertNoLegacySeedEvacuees(
			db,
			legacyEvacueePrefix('seed-st'),
			STAGING_UNSEED_HINT,
			couchReq
		);
		if (await alreadySeeded(db)) {
			console.log(`  ✓ ${db}: staging volume already present, skipping`);
			offset += shelter.count;
			continue;
		}

		const docs = buildShelterPeople(master, shelter, faker, offset);
		await bulkDocsBatched(db, docs, 150, { allowConflicts: true });
		const evacueeCount = docs.filter((d) => d.type === 'evacuee').length;
		const hhCount = docs.filter((d) => d.type === 'household').length;
		const movCount = docs.filter((d) => d.type === 'movement').length;
		console.log(
			`  ✓ ${db}: ${evacueeCount} evacuees, ${hhCount} households, ${movCount} movements (staging volume)`
		);
		offset += shelter.count;
	}

	const total = SHELTER_VOLUMES.reduce((s, x) => s + x.count, 0);
	console.log(`  ✓ staging people: ${total} evacuees across ${SHELTER_VOLUMES.length} shelters`);
}
