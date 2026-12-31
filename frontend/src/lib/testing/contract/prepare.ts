import { ACCOUNTS, CONTRACT_PASSWORD, SHELTERS } from './accounts';
import { couchAdmin } from './couch';

/** Databases `pnpm sync:central` creates before this runs. Anything else is somebody's data. */
const CENTRAL_DBS = [
	'audit_log',
	'catalog',
	'central_ops',
	'registry',
	'scanner_secrets',
	'thailand_locations'
];

/**
 * Empty databases used as flags, because contract files run at the same time and share nothing but
 * the server: the file that manages to create the first prepares, the others wait for the second.
 */
const PREPARING_DB = 'contract_suite_preparing';
const READY_DB = 'contract_suite_ready';

/** The suite writes freely and never cleans up, so it only runs on a server that holds nothing. */
function assertDisposable(databases: readonly string[]): void {
	const known = [...CENTRAL_DBS, PREPARING_DB];
	const unexpected = databases.filter((db) => !db.startsWith('_') && !known.includes(db));
	if (unexpected.length > 0) {
		throw new Error(
			`Refusing to run: this CouchDB already holds ${unexpected.slice(0, 5).join(', ')}. ` +
				'Use `pnpm test:contract`, which starts an empty one.'
		);
	}
}

/** Whichever contract file comes first does the work; the others find it done. */
export async function prepareServer(): Promise<void> {
	for (;;) {
		const { status, data: databases } = await couchAdmin<string[]>('GET', '/_all_dbs');
		if (status !== 200) throw new Error(`CouchDB does not answer the admin account (${status})`);
		if (databases.includes(READY_DB)) return;
		if ((await couchAdmin('PUT', `/${PREPARING_DB}`)).status === 201) break;
		await new Promise((resolve) => setTimeout(resolve, 200));
	}
	try {
		assertDisposable((await couchAdmin<string[]>('GET', '/_all_dbs')).data);
		await provision();
		await couchAdmin('PUT', `/${READY_DB}`);
	} finally {
		// After a failure the next file takes over and fails for the same reason, not on a timeout.
		await couchAdmin('DELETE', `/${PREPARING_DB}`);
	}
}

/** The shelters and the accounts, all made by the code that makes them in production. */
async function provision(): Promise<void> {
	const { createShelterSchema } = await import('$lib/features/shelters/server');
	const { provisionShelter } = await import('$lib/features/shelters/server/provisioner');
	const { createUser } = await import('$lib/server/user-service');

	for (const { code } of SHELTERS) {
		const shelter = createShelterSchema.parse({
			name: `Contract ${code}`,
			site_kind: 'evacuation_center',
			capacity: 500,
			facilities: {},
			common_areas: {},
			utilities: {},
			risk: {},
			zones: [{ code: 'A', name: 'Zone A', capacity: 500, is_default: true }]
		});
		const provisioned = await provisionShelter(shelter, 'contract-suite');
		if (provisioned.code !== code) throw new Error(`Expected ${code}, got ${provisioned.code}`);
	}
	for (const { name, roles } of ACCOUNTS) {
		await createUser({
			name,
			password: CONTRACT_PASSWORD,
			display_name: name,
			roles: [...roles]
		});
	}
}
