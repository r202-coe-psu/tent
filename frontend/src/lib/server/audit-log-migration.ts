/**
 * Moves the `audit_event` docs of the retired central `audit_log` database to `audit` entries in
 * `shelter_{code}` or `registry` (#1693). Run with `pnpm migrate:audit-log`.
 */
import {
	AUDIT_SCHEMA_V,
	auditEntryBody,
	auditEntryInputSchema,
	type AuditActorKind,
	type AuditChange,
	type AuditEntry
} from '$lib/features/shared/server';
import type { CouchReq } from './ensure-public-writer';
import { REGISTRY_DB } from './registry-design';
import { shelterDbName } from './shelter-access-design';

const AUDIT_LOG_DB = 'audit_log';
const EVENT_PREFIX = 'audit_event:';
const BATCH = 200;

/** A doc of `audit_log` as the BFF and the worker wrote it (schema_v 1). */
export interface StoredAuditEvent {
	_id: string;
	_rev?: string;
	type: 'audit_event';
	schema_v: 1;
	occurred_at: string;
	created_at: string;
	updated_at: string;
	created_by: string;
	actor: { name: string; kind: AuditActorKind };
	action: 'create' | 'update' | 'delete' | 'status_change' | 'other';
	event: string;
	entity: { type: string; id: string; label: string | null };
	shelter_code: string | null;
	changes?: AuditChange[];
	changes_unknown?: boolean;
	reason?: string | null;
	source: 'bff' | 'worker_copy' | 'worker_diff';
	source_ref?: string | null;
}

type MigratedEntry = Omit<AuditEntry, 'shelter_code'> & { shelter_code?: string };

const entryId = (event: StoredAuditEvent) => `audit:${event._id.slice(EVENT_PREFIX.length)}`;
const targetDb = (event: StoredAuditEvent) =>
	event.shelter_code ? shelterDbName(event.shelter_code) : REGISTRY_DB;

export function toAuditEntry(event: StoredAuditEvent): MigratedEntry {
	const body = auditEntryInputSchema.parse({
		action: event.action === 'create' ? 'created' : event.action,
		target_type: event.entity.type,
		target_id: event.entity.id,
		target_label: event.entity.label,
		event: event.event,
		changes: event.changes,
		changes_unknown: event.changes_unknown,
		reason: event.reason || undefined,
		// v2 has no name for the worker; `source_ref` still says which doc it compared.
		source: event.source === 'bff' ? 'bff' : undefined,
		source_ref: event.source_ref ?? undefined,
		actor_kind: event.actor.kind
	});
	return {
		_id: entryId(event),
		type: 'audit',
		schema_v: AUDIT_SCHEMA_V,
		...(event.shelter_code ? { shelter_code: event.shelter_code } : {}),
		created_at: event.created_at,
		updated_at: event.updated_at,
		created_by: event.actor.name,
		...auditEntryBody(body, event.occurred_at)
	};
}

export interface AuditLogMigrationReport {
	events: number;
	/** `worker_copy` events: their original is already in the shelter database. */
	copies: number;
	/** Entries per target database, copies left out. */
	targets: Record<string, number>;
	to_write: number;
	written: number;
	failed: string[];
	missing_originals: string[];
	missing_databases: Record<string, number>;
	/** Every event of `audit_log` is in its new database. */
	complete: boolean;
	dropped: boolean;
}

function fail(action: string, res: { status: number; data: unknown }): never {
	const detail = (res.data as { reason?: string; error?: string } | null) ?? {};
	throw new Error(
		`${action} failed (${res.status}): ${detail.reason ?? detail.error ?? 'unknown'}`
	);
}

async function readEvents(couchReq: CouchReq): Promise<StoredAuditEvent[]> {
	const events: StoredAuditEvent[] = [];
	for (let start = EVENT_PREFIX; ;) {
		const params = new URLSearchParams({
			include_docs: 'true',
			limit: String(BATCH),
			startkey: JSON.stringify(start),
			endkey: JSON.stringify(`${EVENT_PREFIX}￰`)
		});
		const res = await couchReq('GET', `/${AUDIT_LOG_DB}/_all_docs?${params}`);
		if (res.status === 404) return [];
		if (res.status >= 400) fail(`reading ${AUDIT_LOG_DB}`, res);
		const rows = (res.data as { rows: { id: string; doc: StoredAuditEvent }[] }).rows;
		events.push(...rows.map((row) => row.doc));
		if (rows.length < BATCH) return events;
		start = `${rows[rows.length - 1].id}\u0000`;
	}
}

/** Which of `ids` the database does not hold; `null` when there is no such database. */
async function missingIds(couchReq: CouchReq, db: string, ids: string[]): Promise<string[] | null> {
	const missing: string[] = [];
	for (let i = 0; i < ids.length; i += BATCH) {
		const keys = ids.slice(i, i + BATCH);
		const res = await couchReq('POST', `/${db}/_all_docs?include_docs=true`, { keys });
		if (res.status === 404) return null;
		if (res.status >= 400) fail(`reading ${db}`, res);
		const rows = (res.data as { rows: { doc?: unknown }[] }).rows;
		missing.push(...keys.filter((_, index) => !rows[index]?.doc));
	}
	return missing;
}

/**
 * `dry-run` only counts. `write` adds the entries that are not there yet, so it can be repeated.
 * `drop` writes nothing: it deletes `audit_log` after checking that every event has its entry.
 */
export async function migrateAuditLog(
	couchReq: CouchReq,
	mode: 'dry-run' | 'write' | 'drop'
): Promise<AuditLogMigrationReport> {
	const events = await readEvents(couchReq);
	const byDb = Map.groupBy(events, targetDb);
	const report: AuditLogMigrationReport = {
		events: events.length,
		copies: events.filter((event) => event.source === 'worker_copy').length,
		targets: {},
		to_write: 0,
		written: 0,
		failed: [],
		missing_originals: [],
		missing_databases: {},
		complete: false,
		dropped: false
	};

	for (const [db, dbEvents] of [...byDb].sort(([a], [b]) => (a < b ? -1 : 1))) {
		const missing = await missingIds(couchReq, db, dbEvents.map(entryId));
		if (!missing) {
			report.missing_databases[db] = dbEvents.length;
			continue;
		}
		const absent = new Set(missing);
		const own = dbEvents.filter((event) => event.source !== 'worker_copy');
		if (own.length > 0) report.targets[db] = own.length;
		report.missing_originals.push(
			...dbEvents
				.filter((event) => event.source === 'worker_copy' && absent.has(entryId(event)))
				.map((event) => `${db}/${entryId(event)}`)
		);
		const pending = own.filter((event) => absent.has(entryId(event)));
		report.to_write += pending.length;
		if (mode !== 'write') continue;

		for (let i = 0; i < pending.length; i += BATCH) {
			const docs = pending.slice(i, i + BATCH).map(toAuditEntry);
			const res = await couchReq('POST', `/${db}/_bulk_docs`, { docs });
			if (res.status >= 400) fail(`writing ${db}`, res);
			for (const row of res.data as { id: string; error?: string; reason?: string }[]) {
				if (!row.error) report.written += 1;
				// Someone else wrote the same entry since the check above.
				else if (row.error !== 'conflict')
					report.failed.push(`${db}/${row.id}: ${row.reason ?? row.error}`);
			}
		}
	}

	const unplaced =
		(mode === 'write' ? report.failed.length : report.to_write) +
		report.missing_originals.length +
		Object.values(report.missing_databases).reduce((sum, count) => sum + count, 0);
	report.complete = unplaced === 0;

	if (mode === 'drop') {
		if (!report.complete) {
			throw new Error(
				`${AUDIT_LOG_DB} not dropped: ${unplaced} of ${events.length} event(s) are not in their new database`
			);
		}
		const res = await couchReq('DELETE', `/${AUDIT_LOG_DB}`);
		if (res.status >= 400 && res.status !== 404) fail(`dropping ${AUDIT_LOG_DB}`, res);
		report.dropped = res.status < 400;
	}
	return report;
}
