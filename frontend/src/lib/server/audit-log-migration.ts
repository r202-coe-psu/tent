/**
 * Brings the audit entries an earlier version stored elsewhere into the places the readers look
 * (#1693). Run with `pnpm migrate:audit-log`. Two sources:
 *
 *  - `audit` entries of no shelter in `registry` are copied to `audit_log`, keeping their `_id`.
 *  - `audit_event` documents in `audit_log` (what the BFF and the worker wrote before the `audit`
 *    shape) become `audit` entries: `audit:{same ulid}` in the shelter's own `shelter_{code}`
 *    database when the event has a `shelter_code`, in `audit_log` when it has none. A
 *    `worker_copy` event is not converted: its original is in the shelter's database.
 *
 * The target `_id` is fixed, so a second run finds the entry there and leaves it alone. Nothing
 * is deleted: the old `registry` entries and `audit_event` documents stay where they are, and
 * the new design of `audit_log` no longer lists them.
 */
import {
	buildAuditEntry,
	type AuditAction,
	type AuditActorKind,
	type AuditChange,
	type AuditEntry
} from '$lib/features/shared/server';
import type { CouchReq } from './ensure-public-writer';
import { AUDIT_LOG_DB } from './audit-log-design';
import { REGISTRY_DB } from './registry-design';
import { shelterDbName } from './shelter-access-design';

const ENTRY_PREFIX = 'audit:';
const EVENT_PREFIX = 'audit_event:';
const BATCH = 200;

type StoredDoc = Record<string, unknown> & { _id: string; _rev?: string };

export interface AuditLogMigrationReport {
	/** `audit` docs in `registry`. */
	found: number;
	/** Old shelter copies: not for `audit_log`. */
	skipped: number;
	/** Entries `audit_log` does not hold yet. */
	to_copy: number;
	copied: number;
	/** `audit_event` docs in `audit_log`. */
	events_found: number;
	/** `worker_copy` events: the original is in the shelter's database. */
	events_skipped: number;
	/** Events whose `audit` entry its target database does not hold yet. */
	events_to_convert: number;
	events_converted: number;
	failed: string[];
	/** Every entry of no shelter in `registry` and every event is in its target database. */
	complete: boolean;
}

function fail(action: string, res: { status: number; data: unknown }): never {
	const detail = (res.data as { reason?: string; error?: string } | null) ?? {};
	throw new Error(
		`${action} failed (${res.status}): ${detail.reason ?? detail.error ?? 'unknown'}`
	);
}

const isShelterCopy = (doc: StoredDoc): boolean =>
	Boolean(doc.shelter_code) || doc.source === 'worker_copy' || !doc.created_by;

/** Every document of `type` whose `_id` starts with `prefix`, or `null` when `db` is missing. */
async function readDocs(
	couchReq: CouchReq,
	db: string,
	prefix: string,
	type: string
): Promise<StoredDoc[] | null> {
	const docs: StoredDoc[] = [];
	for (let start = prefix; ;) {
		const params = new URLSearchParams({
			include_docs: 'true',
			limit: String(BATCH),
			startkey: JSON.stringify(start),
			endkey: JSON.stringify(`${prefix}￰`)
		});
		const res = await couchReq('GET', `/${db}/_all_docs?${params}`);
		if (res.status === 404) return null;
		if (res.status >= 400) fail(`reading ${db}`, res);
		const rows = (res.data as { rows: { id: string; doc?: StoredDoc }[] }).rows;
		docs.push(...rows.flatMap((row) => (row.doc?.type === type ? [row.doc] : [])));
		if (rows.length < BATCH) return docs;
		start = `${rows[rows.length - 1].id}\u0000`;
	}
}

/** Which of `ids` `db` holds already; `null` when `db` does not exist. */
async function heldIds(couchReq: CouchReq, db: string, ids: string[]): Promise<Set<string> | null> {
	const held = new Set<string>();
	for (let i = 0; i < ids.length; i += BATCH) {
		const keys = ids.slice(i, i + BATCH);
		const res = await couchReq('POST', `/${db}/_all_docs?include_docs=true`, { keys });
		if (res.status === 404) return null;
		if (res.status >= 400) fail(`reading ${db}`, res);
		const rows = (res.data as { rows: { doc?: unknown }[] }).rows;
		keys.forEach((id, index) => {
			if (rows[index]?.doc) held.add(id);
		});
	}
	return held;
}

const text = (value: unknown): string | undefined =>
	typeof value === 'string' && value.length > 0 ? value : undefined;

/**
 * The `audit` entry of an `audit_event`, with the event's own `_id` suffix and timestamps.
 * Throws on an event that is not whole: it is reported, never written half.
 */
function convertEvent(doc: StoredDoc): AuditEntry {
	const actor = (doc.actor ?? {}) as { name?: unknown; kind?: unknown };
	const entity = doc.entity as { type?: unknown; id?: unknown; label?: unknown } | undefined;
	const createdBy = text(doc.created_by) ?? text(actor.name);
	if (!createdBy) throw new Error('no actor');
	if (!entity || !text(entity.type) || !text(entity.id)) throw new Error('no entity');
	const occurredAt = text(doc.occurred_at);
	if (!occurredAt) throw new Error('no occurred_at');
	const shelterCode = text(doc.shelter_code);
	// The stored `audit` doc names a create `created`; every other action keeps its name.
	const action = (doc.action === 'create' ? 'created' : doc.action) as AuditAction;

	const entry = buildAuditEntry({
		id: doc._id.slice(EVENT_PREFIX.length),
		entityType: String(entity.type),
		entityId: String(entity.id),
		label: typeof entity.label === 'string' ? entity.label : null,
		action,
		actor: createdBy,
		actorKind: text(actor.kind) as AuditActorKind | undefined,
		shelterCode: shelterCode ?? null,
		event: text(doc.event),
		changes: Array.isArray(doc.changes) ? (doc.changes as AuditChange[]) : undefined,
		changesUnknown: typeof doc.changes_unknown === 'boolean' ? doc.changes_unknown : undefined,
		reason: text(doc.reason),
		occurredAt,
		// The new entries allow only `bff` and `browser`: a `worker_diff` event keeps no source.
		source: doc.source === 'bff' ? 'bff' : undefined,
		sourceRef: text(doc.source_ref)
	});
	return {
		...entry,
		created_at: text(doc.created_at) ?? entry.created_at,
		updated_at: text(doc.updated_at) ?? entry.updated_at
	} as AuditEntry;
}

const withoutRev = <T extends { _rev?: string }>(doc: T): T => {
	// The source's `_rev` is not the target's: the copy starts at its own first.
	const copy = { ...doc };
	delete copy._rev;
	return copy;
};

/** Writes `docs` to `db` and counts what landed; a refused one goes to `failed`. */
async function writeBatches(
	couchReq: CouchReq,
	db: string,
	docs: StoredDoc[],
	failed: string[]
): Promise<number> {
	let written = 0;
	for (let i = 0; i < docs.length; i += BATCH) {
		const res = await couchReq('POST', `/${db}/_bulk_docs`, {
			docs: docs.slice(i, i + BATCH).map(withoutRev)
		});
		if (res.status >= 400) fail(`writing ${db}`, res);
		for (const row of res.data as { id: string; error?: string; reason?: string }[]) {
			if (!row.error) written += 1;
			// Someone else wrote the same entry since the check before.
			else if (row.error !== 'conflict') failed.push(`${db}/${row.id}: ${row.reason ?? row.error}`);
		}
	}
	return written;
}

interface EventPlan {
	/** `audit_event` docs in `audit_log` that are not `worker_copy`. */
	found: number;
	skipped: number;
	/** Converted entries the target does not hold yet, by target database. */
	pending: Map<string, StoredDoc[]>;
	failed: string[];
}

async function planEvents(couchReq: CouchReq): Promise<EventPlan> {
	const events = await readDocs(couchReq, AUDIT_LOG_DB, EVENT_PREFIX, 'audit_event');
	if (events === null) throw new Error(`${AUDIT_LOG_DB} does not exist: run pnpm db:sync first`);
	const own = events.filter((doc) => doc.source !== 'worker_copy');
	const plan: EventPlan = {
		found: events.length,
		skipped: events.length - own.length,
		pending: new Map(),
		failed: []
	};

	const byDb = new Map<string, StoredDoc[]>();
	for (const doc of own) {
		try {
			const entry = convertEvent(doc);
			const db = entry.shelter_code ? shelterDbName(entry.shelter_code) : AUDIT_LOG_DB;
			if (!/^[a-z0-9_-]+$/.test(db)) throw new Error(`${db} is not a database name`);
			byDb.set(db, [...(byDb.get(db) ?? []), entry as unknown as StoredDoc]);
		} catch (error) {
			const reason = error instanceof Error ? error.message : String(error);
			plan.failed.push(`${AUDIT_LOG_DB}/${doc._id}: cannot convert (${reason})`);
		}
	}
	for (const [db, entries] of byDb) {
		const held = await heldIds(
			couchReq,
			db,
			entries.map((entry) => entry._id)
		);
		if (held === null) {
			plan.failed.push(`${db}: database does not exist, ${entries.length} event(s) not converted`);
			continue;
		}
		const missing = entries.filter((entry) => !held.has(entry._id));
		if (missing.length > 0) plan.pending.set(db, missing);
	}
	return plan;
}

/** `dry-run` only counts. `write` copies what the targets lack, so it can be repeated. */
export async function migrateAuditLog(
	couchReq: CouchReq,
	mode: 'dry-run' | 'write'
): Promise<AuditLogMigrationReport> {
	const found =
		(await readDocs(couchReq, REGISTRY_DB, ENTRY_PREFIX, 'audit')) ?? ([] as StoredDoc[]);
	const own = found.filter((doc) => !isShelterCopy(doc));
	const held = await heldIds(
		couchReq,
		AUDIT_LOG_DB,
		own.map((doc) => doc._id)
	);
	if (held === null) throw new Error(`${AUDIT_LOG_DB} does not exist: run pnpm db:sync first`);
	const pending = own.filter((doc) => !held.has(doc._id));
	const plan = await planEvents(couchReq);
	const eventsToConvert = [...plan.pending.values()].reduce((sum, docs) => sum + docs.length, 0);
	const report: AuditLogMigrationReport = {
		found: found.length,
		skipped: found.length - own.length,
		to_copy: pending.length,
		copied: 0,
		events_found: plan.found,
		events_skipped: plan.skipped,
		events_to_convert: eventsToConvert,
		events_converted: 0,
		failed: plan.failed,
		complete: false
	};

	if (mode === 'write') {
		report.copied = await writeBatches(couchReq, AUDIT_LOG_DB, pending, report.failed);
		for (const [db, docs] of plan.pending) {
			report.events_converted += await writeBatches(couchReq, db, docs, report.failed);
		}
	}
	report.complete =
		report.failed.length === 0 && (mode === 'write' || pending.length + eventsToConvert === 0);
	return report;
}
