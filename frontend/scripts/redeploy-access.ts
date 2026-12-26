/**
 * Redeploy `_design/access` (validate_doc_update allowlist), and every shelter
 * Mango index family (referral, kiosk lookup, transfer ledger, people, requisition
 * ticket, Daily SOP role) on every shelter DB listed in the
 * registry, and grant the public writer user `_security.members` access.
 *
 * Run after allowlist changes (e.g. new doc types in shelter-access-design)
 * on existing staging/prod DBs — new shelters provisioned via
 * POST /api/back-office/shelter get the design and required indexes automatically;
 * seed also deploys them for local SH001/SH002.
 *
 * Usage (from frontend/):
 *   pnpm redeploy:access                 # dry-run
 *   pnpm redeploy:access --write --confirm
 *
 * Needs: COUCHDB_ADMIN_URL in frontend/.env
 *   Format: http://admin:<password>@<host>:<port>
 * Optional: COUCHDB_PUBLIC_WRITER_URL — when set, ensures the `_users` doc exists
 *   (idempotent; skipped when unset) and adds its username to each shelter's
 *   `_security.members.names`.
 * Optional: COUCHDB_PRINTING_SERVICE_URL — when set, ensures the roleless
 *   `printing_service` `_users` doc exists (idempotent; skipped when unset).
 *
 * Runs under plain `tsx` (not the SvelteKit runtime), so this script must NOT
 * import `$lib/server/couch-admin` / `shelters.admin` — those pull `$env` and
 * `@sveltejs/kit`. Couch HTTP + env loading live here; design payloads come
 * from the pure `$lib/server/shelter-access-design` module and credential
 * parsing from `$lib/server/couch-credentials`.
 */

import { existsSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';

import { couchUserFromUrl } from '$lib/server/couch-credentials';
import { ensurePrintingService } from '$lib/server/ensure-printing-service';
import { ensurePublicWriter } from '$lib/server/ensure-public-writer';
import { redeployRegistry } from '$lib/server/registry-redeploy';
import {
	buildSecurityMutationLock,
	type SecurityMutationLock
} from '$lib/server/security-mutation-lock';
import {
	BULK_RETURN_ENTRY_MANGO_INDEXES,
	DISTRIBUTION_LOG_DAY_MANGO_INDEX,
	DISTRIBUTION_LOG_RECIPIENT_MANGO_INDEX,
	buildValidateDocUpdate,
	DAILY_SOP_ROLE_MANGO_INDEX,
	DONATION_RECEIVED_MANGO_INDEX,
	DONATION_RECEIVED_PHONE_MANGO_INDEX,
	DONATION_BOOKING_REF_MANGO_INDEX,
	DONATION_PHOTO_ORPHAN_MANGO_INDEX,
	KIOSK_LOOKUP_WARMUP_SELECTORS,
	PEOPLE_MANGO_INDEXES,
	REFERRAL_MANGO_INDEXES,
	KIOSK_LOOKUP_MANGO_INDEXES,
	REQUISITION_TICKET_MANGO_INDEXES,
	ROLE_GRANT_AUDIT_MANGO_INDEX,
	shelterDbName,
	STOCK_LEDGER_LOT_NO_MANGO_INDEX,
	STOCK_LEDGER_OCCURRED_AT_MANGO_INDEX,
	TRANSFER_LEDGER_MANGO_INDEXES,
	VOLUNTEER_MANGO_INDEXES,
	VOLUNTEER_MANGO_WARMUP_SELECTORS
} from '$lib/server/shelter-access-design';

// ─── env loader ─────────────────────────────────────────────────────────────

function loadEnv(): Record<string, string> {
	const envPath = resolve(process.cwd(), '.env');
	if (!existsSync(envPath)) return {};
	const text = readFileSync(envPath, 'utf-8');
	return Object.fromEntries(
		text
			.split('\n')
			.map((l) => l.trim())
			.filter((l) => l && !l.startsWith('#') && l.includes('='))
			.map((l) => {
				const eq = l.indexOf('=');
				const k = l.slice(0, eq).trim();
				const v = l
					.slice(eq + 1)
					.trim()
					.replace(/^['"]|['"]$/g, '');
				return [k, v];
			})
	);
}

const env = loadEnv();
const rawCouchUrl = process.env.COUCHDB_ADMIN_URL ?? env.COUCHDB_ADMIN_URL;

if (!rawCouchUrl) {
	console.error('✗ COUCHDB_ADMIN_URL is not set');
	console.error('  Set it in the environment or frontend/.env');
	console.error('  Format: http://admin:<password>@<host>:<port>');
	process.exit(1);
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

const { baseUrl: COUCH_URL, authHeader: COUCH_AUTH } = parseCouchUrl(rawCouchUrl);

const PUBLIC_WRITER_NAME = couchUserFromUrl(
	process.env.COUCHDB_PUBLIC_WRITER_URL ?? env.COUCHDB_PUBLIC_WRITER_URL
);

const DRY_RUN = !process.argv.includes('--write');
const CONFIRMED = process.argv.includes('--confirm');

if (!DRY_RUN && !CONFIRMED) {
	console.error('✗ --write requires --confirm (a typo could write to production)');
	console.error('  Re-run with: pnpm redeploy:access --write --confirm');
	process.exit(1);
}

// ─── CouchDB helpers (tsx-safe; mirror seed/migrate-shelter) ────────────────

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

const SECURITY_LOCK_DB = 'registry';
const SECURITY_LOCK_PREFIX = 'shelter_security_lock:';
const SECURITY_LOCK_LEASE_MS = 30_000;

function securityLockPath(id: string): string {
	return `/${SECURITY_LOCK_DB}/${encodeURIComponent(id)}`;
}

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withSecurityMutationLock<T>(resource: string, mutate: () => Promise<T>): Promise<T> {
	const id = `${SECURITY_LOCK_PREFIX}${encodeURIComponent(resource)}`;
	const ownerId = `security:${randomUUID()}`;
	let lock: SecurityMutationLock | undefined;
	for (let attempt = 0; attempt < 8; attempt++) {
		const current = await couchReq('GET', securityLockPath(id));
		if (current.status !== 404 && current.status !== 200) {
			throw new Error(`Could not read _security mutation lock (${current.status})`);
		}
		const existing = current.status === 200 ? (current.data as SecurityMutationLock) : null;
		const leaseUntil = Date.parse(existing?.lease_until ?? '');
		if (existing && Number.isFinite(leaseUntil) && leaseUntil > Date.now()) {
			await sleep(25 + attempt * 25);
			continue;
		}
		const next = buildSecurityMutationLock({
			id,
			ownerId,
			resource,
			leaseUntil: new Date(Date.now() + SECURITY_LOCK_LEASE_MS).toISOString(),
			rev: existing?._rev
		});
		const put = await couchReq('PUT', securityLockPath(id), next);
		if (put.status === 409) continue;
		if (put.status >= 400)
			throw new Error(`Could not acquire _security mutation lock (${put.status})`);
		lock = { ...next, _rev: (put.data as { rev?: string }).rev };
		break;
	}
	if (!lock) throw new Error(`Could not serialize _security update for ${resource}`);

	let result!: T;
	let mutationFailed = false;
	let mutationError: unknown;
	try {
		result = await mutate();
	} catch (error) {
		mutationFailed = true;
		mutationError = error;
	}

	try {
		const current = await couchReq('GET', securityLockPath(lock._id));
		if (current.status === 200) {
			const document = current.data as SecurityMutationLock;
			if (document.owner_id === lock.owner_id) {
				const path = document._rev
					? `${securityLockPath(lock._id)}?rev=${encodeURIComponent(document._rev)}`
					: securityLockPath(lock._id);
				const deleted = await couchReq('DELETE', path);
				if (deleted.status >= 400 && deleted.status !== 404 && deleted.status !== 409) {
					throw new Error(`Could not release _security mutation lock (${deleted.status})`);
				}
			}
		}
	} catch (error) {
		if (!mutationFailed) throw error;
	}
	if (mutationFailed) throw mutationError;
	return result;
}

interface AccessRedeployOutcome {
	status: number;
	updated: boolean;
	reason: 'already_current' | 'created' | 'updated' | 'diff_will_update' | 'missing_will_create';
}

async function redeployShelterAccessDesign(
	db: string,
	shelterCode: string,
	dryRun: boolean
): Promise<AccessRedeployOutcome> {
	const existing = await couchReq('GET', `/${db}/_design/access`);
	const existingData =
		existing.status === 200
			? (existing.data as { _rev?: string; validate_doc_update?: string } | null)
			: null;
	const expectedValidate = buildValidateDocUpdate(shelterCode);

	if (existingData && existingData.validate_doc_update === expectedValidate) {
		return { status: 304, updated: false, reason: 'already_current' };
	}

	if (dryRun) {
		return {
			status: 200,
			updated: true,
			reason: existing.status === 404 ? 'missing_will_create' : 'diff_will_update'
		};
	}

	const rev = existingData?._rev;
	const res = await couchReq('PUT', `/${db}/_design/access`, {
		_id: '_design/access',
		...(rev ? { _rev: rev } : {}),
		validate_doc_update: expectedValidate
	});
	if (res.status >= 400) {
		const detail = (res.data as { reason?: string; error?: string } | null) ?? {};
		throw new Error(
			`validate_doc_update redeploy failed (${res.status}): ${detail.reason ?? detail.error ?? 'unknown'}`
		);
	}
	return { status: res.status, updated: true, reason: rev ? 'updated' : 'created' };
}

/**
 * Add `name` to `_security.members.names` without clobbering existing entries.
 *
 * Mirrors `mergeShelterSecurity()` in `$lib/server/shelters.admin` (which this
 * script cannot import — it pulls `$env`). Returns `false` when the name was
 * already present so the caller can report a no-op instead of a write.
 */
async function grantSecurityMember(db: string, name: string, dryRun: boolean): Promise<boolean> {
	const mutate = async (): Promise<boolean> => {
		const current = await couchReq('GET', `/${db}/_security`);
		if (current.status >= 400 && current.status !== 404) {
			const detail = (current.data as { reason?: string; error?: string } | null) ?? {};
			throw new Error(
				`Could not read _security (${current.status}): ${detail.reason ?? detail.error ?? 'unknown'}`
			);
		}
		const existing =
			(current.data as {
				admins?: { names?: string[]; roles?: string[] };
				members?: { names?: string[]; roles?: string[] };
			} | null) ?? {};

		const names = existing.members?.names ?? [];
		if (names.includes(name)) return false;
		if (dryRun) return true;

		const merged = {
			admins: {
				names: existing.admins?.names ?? [],
				roles: existing.admins?.roles ?? []
			},
			members: {
				names: [...names, name],
				roles: existing.members?.roles ?? []
			}
		};

		const put = await couchReq('PUT', `/${db}/_security`, merged);
		if (put.status >= 400) {
			const detail = (put.data as { reason?: string; error?: string } | null) ?? {};
			throw new Error(
				`_security write failed (${put.status}): ${detail.reason ?? detail.error ?? 'unknown'}`
			);
		}
		return true;
	};

	return dryRun ? mutate() : withSecurityMutationLock(db, mutate);
}

async function deployMangoIndexes(
	db: string,
	indexes: readonly { name: string }[],
	dryRun: boolean
): Promise<{ created: number; existing: number }> {
	let created = 0;
	let existing = 0;
	for (const def of indexes) {
		if (dryRun) {
			created++;
			continue;
		}
		const res = await couchReq('POST', `/${db}/_index`, def);
		if (res.status >= 400) {
			const detail = (res.data as { reason?: string; error?: string } | null) ?? {};
			throw new Error(
				`Mango index ${def.name} deploy failed (${res.status}): ${detail.reason ?? detail.error ?? 'unknown'}`
			);
		}
		const result = (res.data as { result?: string } | null)?.result;
		if (result === 'exists') {
			existing++;
		} else {
			created++;
		}
	}
	return { created, existing };
}

async function warmUpKioskLookupMangoIndexes(db: string): Promise<void> {
	for (const def of KIOSK_LOOKUP_MANGO_INDEXES) {
		try {
			const selector = KIOSK_LOOKUP_WARMUP_SELECTORS[def.name];
			if (!selector) {
				console.warn(`    ⚠ no kiosk lookup warm-up selector configured for ${def.name}`);
				continue;
			}
			const res = await couchReq('POST', `/${db}/_find`, {
				selector,
				limit: 1
			});
			if (res.status >= 400) {
				const detail = (res.data as { reason?: string; error?: string } | null) ?? {};
				console.warn(
					`    ⚠ kiosk lookup index warm-up failed for ${def.name} (${res.status}): ${detail.reason ?? detail.error ?? 'unknown'}`
				);
			}
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			console.warn(`    ⚠ kiosk lookup index warm-up failed for ${def.name}: ${message}`);
		}
	}
}

async function deployKioskLookupMangoIndexes(
	db: string,
	dryRun: boolean
): Promise<{ created: number; existing: number }> {
	let created = 0;
	let existing = 0;
	for (const def of KIOSK_LOOKUP_MANGO_INDEXES) {
		if (dryRun) {
			created++;
			continue;
		}
		const res = await couchReq('POST', `/${db}/_index`, def);
		if (res.status >= 400) {
			const detail = (res.data as { reason?: string; error?: string } | null) ?? {};
			throw new Error(
				`Mango index ${def.name} deploy failed (${res.status}): ${detail.reason ?? detail.error ?? 'unknown'}`
			);
		}
		const result = (res.data as { result?: string } | null)?.result;
		if (result === 'exists') {
			existing++;
		} else {
			created++;
		}
	}
	if (!dryRun) await warmUpKioskLookupMangoIndexes(db);
	return { created, existing };
}

/** Builds the stock movements index right after it is created, so the first page does not wait. */
async function warmUpStockLedgerOccurredAtMangoIndex(db: string): Promise<void> {
	const def = STOCK_LEDGER_OCCURRED_AT_MANGO_INDEX;
	try {
		const res = await couchReq('POST', `/${db}/_find`, {
			selector: { type: 'stock_ledger', occurred_at: { $gt: null } },
			sort: def.index.fields,
			use_index: [`_design/${def.ddoc}`, def.name],
			fields: ['_id'],
			limit: 1
		});
		if (res.status >= 400) {
			const detail = (res.data as { reason?: string; error?: string } | null) ?? {};
			console.warn(
				`    ⚠ stock movements index warm-up failed (${res.status}): ${detail.reason ?? detail.error ?? 'unknown'}`
			);
		}
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		console.warn(`    ⚠ stock movements index warm-up failed: ${message}`);
	}
}

/**
 * Builds each volunteer index with one `_find` right after it is created, so the first roster or
 * applicant page on a big shelter does not wait for the build (same as the kiosk warm-up, CR-229).
 */
async function warmUpVolunteerMangoIndexes(db: string): Promise<void> {
	for (const def of VOLUNTEER_MANGO_INDEXES) {
		try {
			const selector = VOLUNTEER_MANGO_WARMUP_SELECTORS[def.name];
			if (!selector) {
				console.warn(`    ⚠ no volunteer warm-up selector configured for ${def.name}`);
				continue;
			}
			const res = await couchReq('POST', `/${db}/_find`, {
				selector,
				limit: 1,
				use_index: [`_design/${def.ddoc}`, def.name]
			});
			if (res.status >= 400) {
				const detail = (res.data as { reason?: string; error?: string } | null) ?? {};
				console.warn(
					`    ⚠ volunteer index warm-up failed for ${def.name} (${res.status}): ${detail.reason ?? detail.error ?? 'unknown'}`
				);
			}
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			console.warn(`    ⚠ volunteer index warm-up failed for ${def.name}: ${message}`);
		}
	}
}

// ─── main ───────────────────────────────────────────────────────────────────

function logPublicWriterEnsure(result: Awaited<ReturnType<typeof ensurePublicWriter>>): void {
	switch (result.outcome) {
		case 'skipped':
			console.log('   public writer: ⚠️  COUCHDB_PUBLIC_WRITER_URL unset — skipping user + grant');
			return;
		case 'invalid_format':
			console.error(
				'   public writer: ✗ COUCHDB_PUBLIC_WRITER_URL is set but invalid (missing password?)'
			);
			return;
		case 'created':
			console.log(`   public writer: ✓ _users "${result.username}" created`);
			return;
		case 'already_exists':
			console.log(`   public writer: ✓ _users "${result.username}" already exists`);
			return;
		case 'would_create':
			console.log(`   public writer: would create _users "${result.username}"`);
			return;
	}
}

function logPrintingServiceEnsure(result: Awaited<ReturnType<typeof ensurePrintingService>>): void {
	switch (result.outcome) {
		case 'skipped':
			console.log('   printing service: ⚠️  COUCHDB_PRINTING_SERVICE_URL unset — skipping user');
			return;
		case 'invalid_format':
			console.error(
				'   printing service: ✗ COUCHDB_PRINTING_SERVICE_URL is set but invalid (missing password?)'
			);
			return;
		case 'created':
			console.log(`   printing service: ✓ _users "${result.username}" created`);
			return;
		case 'already_exists':
			console.log(`   printing service: ✓ _users "${result.username}" already exists`);
			return;
		case 'would_create':
			console.log(`   printing service: would create _users "${result.username}"`);
			return;
	}
}

async function main() {
	console.log(
		'🔄 Redeploy _design/access + shelter Mango indexes (referral, kiosk lookup, Daily SOP role) + public writer grant'
	);
	console.log(`   mode: ${DRY_RUN ? 'DRY-RUN (pass --write --confirm to apply)' : 'WRITE'}`);

	const writerUrl = process.env.COUCHDB_PUBLIC_WRITER_URL ?? env.COUCHDB_PUBLIC_WRITER_URL;
	const writerEnsure = await ensurePublicWriter(couchReq, writerUrl, { dryRun: DRY_RUN });
	logPublicWriterEnsure(writerEnsure);
	if (writerEnsure.outcome === 'invalid_format' && !DRY_RUN) {
		console.error(
			'✗ Cannot apply in write mode with invalid COUCHDB_PUBLIC_WRITER_URL (check COUCHDB_PUBLIC_WRITER_PASSWORD in .env)'
		);
		process.exit(1);
	}
	const printingUrl = process.env.COUCHDB_PRINTING_SERVICE_URL ?? env.COUCHDB_PRINTING_SERVICE_URL;
	const printingEnsure = await ensurePrintingService(couchReq, printingUrl, { dryRun: DRY_RUN });
	logPrintingServiceEnsure(printingEnsure);
	if (printingEnsure.outcome === 'invalid_format' && !DRY_RUN) {
		console.error(
			'✗ Cannot apply in write mode with invalid COUCHDB_PRINTING_SERVICE_URL (check the password in .env)'
		);
		process.exit(1);
	}
	if (PUBLIC_WRITER_NAME) {
		console.log(`   public writer grant: ${PUBLIC_WRITER_NAME}`);
	} else if (writerEnsure.outcome !== 'skipped' && writerEnsure.outcome !== 'invalid_format') {
		console.log('   public writer grant: ⚠️  username could not be parsed from URL');
	}
	console.log('');

	// Registry views must exist even on a fresh install with zero shelters, so
	// deploy them before the empty-registry early return.
	const { design: registryDesign, masters } = await redeployRegistry(couchReq, DRY_RUN);
	console.log(
		registryDesign === 'current'
			? '  ✓ registry _design/app (by_code) already current'
			: DRY_RUN
				? '  would deploy registry _design/app (by_code view)'
				: '  ✓ registry _design/app (by_code view) deployed'
	);
	console.log('');

	if (masters.length === 0) {
		console.log('⚠️  No shelter masters in registry — skipping shelter redeploy');
		return;
	}

	console.log(`📋 Found ${masters.length} shelter master(s)`);
	console.log('');

	let ok = 0;
	let failed = 0;

	for (const master of masters) {
		const code = master.code;
		const db = shelterDbName(code);
		console.log(`  → ${code} (${db})`);

		try {
			const accessResult = await redeployShelterAccessDesign(db, code, DRY_RUN);
			const writerGranted = PUBLIC_WRITER_NAME
				? await grantSecurityMember(db, PUBLIC_WRITER_NAME, DRY_RUN)
				: false;

			if (DRY_RUN) {
				if (accessResult.updated) {
					console.log(`    would redeploy _design/access (${accessResult.reason})`);
				} else {
					console.log(`    _design/access already current (skip PUT)`);
				}
				const indexCount =
					REFERRAL_MANGO_INDEXES.length +
					KIOSK_LOOKUP_MANGO_INDEXES.length +
					TRANSFER_LEDGER_MANGO_INDEXES.length +
					PEOPLE_MANGO_INDEXES.length +
					REQUISITION_TICKET_MANGO_INDEXES.length +
					BULK_RETURN_ENTRY_MANGO_INDEXES.length +
					VOLUNTEER_MANGO_INDEXES.length +
					// Daily SOP role, role-grant audit, the donor photo index, the four donation / ledger
					// indexes of #821, the distribution log day + recipient indexes, and the ledger
					// movements index (CR-281).
					10;
				console.log(`    would ensure ${indexCount} shelter Mango indexes`);
				if (PUBLIC_WRITER_NAME) {
					console.log(
						writerGranted
							? `    would grant _security member "${PUBLIC_WRITER_NAME}"`
							: `    _security member "${PUBLIC_WRITER_NAME}" already granted`
					);
				}
				ok++;
				continue;
			}

			if (accessResult.updated) {
				console.log(`    ✓ _design/access (${accessResult.reason}, HTTP ${accessResult.status})`);
			} else {
				console.log(`    ✓ _design/access (already current, skipped PUT)`);
			}

			const referralIndexResult = await deployMangoIndexes(db, REFERRAL_MANGO_INDEXES, false);
			console.log(
				`    ✓ referral mango indexes (${referralIndexResult.created} created, ${referralIndexResult.existing} existing)`
			);
			const ticketIndexResult = await deployMangoIndexes(
				db,
				REQUISITION_TICKET_MANGO_INDEXES,
				false
			);
			console.log(
				`    ✓ requisition_ticket mango indexes (${ticketIndexResult.created} created, ${ticketIndexResult.existing} existing)`
			);
			const bulkReturnEntryIndexResult = await deployMangoIndexes(
				db,
				BULK_RETURN_ENTRY_MANGO_INDEXES,
				false
			);
			console.log(
				`    ✓ bulk_return_entry mango indexes (${bulkReturnEntryIndexResult.created} created, ${bulkReturnEntryIndexResult.existing} existing)`
			);
			const distributionLogIndexResult = await deployMangoIndexes(
				db,
				[DISTRIBUTION_LOG_DAY_MANGO_INDEX, DISTRIBUTION_LOG_RECIPIENT_MANGO_INDEX],
				false
			);
			console.log(
				`    ✓ distribution_log mango indexes (${distributionLogIndexResult.created} created, ${distributionLogIndexResult.existing} existing)`
			);
			const dailySopIndexResult = await deployMangoIndexes(db, [DAILY_SOP_ROLE_MANGO_INDEX], false);
			console.log(
				`    ✓ Daily SOP role mango index (${dailySopIndexResult.created} created, ${dailySopIndexResult.existing} existing)`
			);
			const donationReceivedIndexResult = await deployMangoIndexes(
				db,
				[
					DONATION_RECEIVED_MANGO_INDEX,
					DONATION_RECEIVED_PHONE_MANGO_INDEX,
					DONATION_BOOKING_REF_MANGO_INDEX,
					STOCK_LEDGER_LOT_NO_MANGO_INDEX
				],
				false
			);
			console.log(
				`    ✓ donation received / phone / ledger lot mango indexes (${donationReceivedIndexResult.created} created, ${donationReceivedIndexResult.existing} existing)`
			);
			const roleGrantAuditIndexResult = await deployMangoIndexes(
				db,
				[ROLE_GRANT_AUDIT_MANGO_INDEX],
				false
			);
			console.log(
				`    ✓ role-grant audit mango index (${roleGrantAuditIndexResult.created} created, ${roleGrantAuditIndexResult.existing} existing)`
			);
			const donationPhotoIndexResult = await deployMangoIndexes(
				db,
				[DONATION_PHOTO_ORPHAN_MANGO_INDEX],
				false
			);
			console.log(
				`    ✓ donor photo mango index (${donationPhotoIndexResult.created} created, ${donationPhotoIndexResult.existing} existing)`
			);
			const kioskIndexResult = await deployKioskLookupMangoIndexes(db, false);
			console.log(
				`    ✓ kiosk lookup mango indexes (${kioskIndexResult.created} created, ${kioskIndexResult.existing} existing)`
			);
			const ledgerIndexResult = await deployMangoIndexes(db, TRANSFER_LEDGER_MANGO_INDEXES, false);
			console.log(
				`    ✓ transfer ledger mango indexes (${ledgerIndexResult.created} created, ${ledgerIndexResult.existing} existing)`
			);
			const ledgerMovementsIndexResult = await deployMangoIndexes(
				db,
				[STOCK_LEDGER_OCCURRED_AT_MANGO_INDEX],
				false
			);
			await warmUpStockLedgerOccurredAtMangoIndex(db);
			console.log(
				`    ✓ stock movements mango index (${ledgerMovementsIndexResult.created} created, ${ledgerMovementsIndexResult.existing} existing, warmed up)`
			);
			const peopleIndexResult = await deployMangoIndexes(db, PEOPLE_MANGO_INDEXES, false);
			console.log(
				`    ✓ people mango indexes (${peopleIndexResult.created} created, ${peopleIndexResult.existing} existing)`
			);
			const volunteerIndexResult = await deployMangoIndexes(db, VOLUNTEER_MANGO_INDEXES, false);
			await warmUpVolunteerMangoIndexes(db);
			console.log(
				`    ✓ volunteer mango indexes (${volunteerIndexResult.created} created, ${volunteerIndexResult.existing} existing, warmed up)`
			);
			if (PUBLIC_WRITER_NAME) {
				console.log(
					writerGranted
						? `    ✓ _security member "${PUBLIC_WRITER_NAME}" granted`
						: `    ✓ _security member "${PUBLIC_WRITER_NAME}" (already granted, skipped PUT)`
				);
			}
			ok++;
		} catch (e: unknown) {
			const msg = e instanceof Error ? e.message : String(e);
			console.error(`    ✗ ${msg}`);
			failed++;
		}
	}

	console.log('');
	console.log(`📊 Summary: ok=${ok} failed=${failed}`);
	if (DRY_RUN && ok > 0) {
		console.log('');
		console.log('💡 Re-run with --write --confirm to apply on this CouchDB');
	}
	if (failed > 0) process.exit(1);
}

main().catch((e) => {
	console.error('Fatal:', e);
	process.exit(1);
});
