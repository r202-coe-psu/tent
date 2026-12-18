/**
 * Copies the `audit` entries that belong to no shelter from `registry` to `audit_log` (#1693).
 * Run with `pnpm migrate:audit-log`.
 *
 * An entry keeps its `_id`, so a second run finds it there and leaves it alone. Nothing is
 * deleted, and an old shelter copy (a `shelter_code`, source `worker_copy`, or no `created_by`)
 * stays where it is: its original is in the shelter's own database.
 */
import type { CouchReq } from './ensure-public-writer';
import { AUDIT_LOG_DB } from './audit-log-design';
import { REGISTRY_DB } from './registry-design';

const ENTRY_PREFIX = 'audit:';
const BATCH = 200;

type RegistryAudit = Record<string, unknown> & { _id: string; _rev?: string };

export interface AuditLogMigrationReport {
	/** `audit` docs in `registry`. */
	found: number;
	/** Old shelter copies: not for `audit_log`. */
	skipped: number;
	/** Entries `audit_log` does not hold yet. */
	to_copy: number;
	copied: number;
	failed: string[];
	/** Every entry of no shelter in `registry` is in `audit_log`. */
	complete: boolean;
}

function fail(action: string, res: { status: number; data: unknown }): never {
	const detail = (res.data as { reason?: string; error?: string } | null) ?? {};
	throw new Error(
		`${action} failed (${res.status}): ${detail.reason ?? detail.error ?? 'unknown'}`
	);
}

const isShelterCopy = (doc: RegistryAudit): boolean =>
	Boolean(doc.shelter_code) || doc.source === 'worker_copy' || !doc.created_by;

async function readRegistryEntries(couchReq: CouchReq): Promise<RegistryAudit[]> {
	const docs: RegistryAudit[] = [];
	for (let start = ENTRY_PREFIX; ;) {
		const params = new URLSearchParams({
			include_docs: 'true',
			limit: String(BATCH),
			startkey: JSON.stringify(start),
			endkey: JSON.stringify(`${ENTRY_PREFIX}￰`)
		});
		const res = await couchReq('GET', `/${REGISTRY_DB}/_all_docs?${params}`);
		if (res.status === 404) return [];
		if (res.status >= 400) fail(`reading ${REGISTRY_DB}`, res);
		const rows = (res.data as { rows: { id: string; doc?: RegistryAudit }[] }).rows;
		docs.push(...rows.flatMap((row) => (row.doc?.type === 'audit' ? [row.doc] : [])));
		if (rows.length < BATCH) return docs;
		start = `${rows[rows.length - 1].id}\u0000`;
	}
}

/** Which of `ids` `audit_log` holds already. */
async function heldIds(couchReq: CouchReq, ids: string[]): Promise<Set<string>> {
	const held = new Set<string>();
	for (let i = 0; i < ids.length; i += BATCH) {
		const keys = ids.slice(i, i + BATCH);
		const res = await couchReq('POST', `/${AUDIT_LOG_DB}/_all_docs?include_docs=true`, { keys });
		if (res.status === 404) {
			throw new Error(`${AUDIT_LOG_DB} does not exist: run pnpm db:sync first`);
		}
		if (res.status >= 400) fail(`reading ${AUDIT_LOG_DB}`, res);
		const rows = (res.data as { rows: { doc?: unknown }[] }).rows;
		keys.forEach((id, index) => {
			if (rows[index]?.doc) held.add(id);
		});
	}
	return held;
}

/** `dry-run` only counts. `write` copies what `audit_log` lacks, so it can be repeated. */
export async function migrateAuditLog(
	couchReq: CouchReq,
	mode: 'dry-run' | 'write'
): Promise<AuditLogMigrationReport> {
	const found = await readRegistryEntries(couchReq);
	const own = found.filter((doc) => !isShelterCopy(doc));
	const held = await heldIds(
		couchReq,
		own.map((doc) => doc._id)
	);
	const pending = own.filter((doc) => !held.has(doc._id));
	const report: AuditLogMigrationReport = {
		found: found.length,
		skipped: found.length - own.length,
		to_copy: pending.length,
		copied: 0,
		failed: [],
		complete: false
	};

	if (mode === 'write') {
		for (let i = 0; i < pending.length; i += BATCH) {
			// The registry's `_rev` is not the new database's: the copy starts at its own first.
			const docs = pending.slice(i, i + BATCH).map((doc) => {
				const copy = { ...doc };
				delete copy._rev;
				return copy;
			});
			const res = await couchReq('POST', `/${AUDIT_LOG_DB}/_bulk_docs`, { docs });
			if (res.status >= 400) fail(`writing ${AUDIT_LOG_DB}`, res);
			for (const row of res.data as { id: string; error?: string; reason?: string }[]) {
				if (!row.error) report.copied += 1;
				// Someone else wrote the same entry since the check above.
				else if (row.error !== 'conflict') {
					report.failed.push(`${AUDIT_LOG_DB}/${row.id}: ${row.reason ?? row.error}`);
				}
			}
		}
	}
	report.complete = (mode === 'write' ? report.failed.length : report.to_copy) === 0;
	return report;
}
