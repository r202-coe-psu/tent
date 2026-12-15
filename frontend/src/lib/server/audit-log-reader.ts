import {
	auditViewKeys,
	chooseAuditView,
	cursorWithinQuery,
	decodeAuditCursor,
	encodeAuditCursor,
	matchesAuditQuery,
	toAuditEvent,
	type AuditCursor,
	type AuditEventData,
	type AuditLogPage,
	type AuditLogQuery,
	type AuditViewRange
} from '$lib/features/audit-log/server';
import { isAuditEntry, type AuditEntry } from '$lib/features/shared/server';
import { adminRaw, ServiceError } from './couch-admin';
import { REGISTRY_DB, REGISTRY_DESIGN_ID } from './registry-design';
import { shelterDbName } from './shelter-access-design';
import { getDisplayNames } from './user-service';

const MAX_PARALLEL_READS = 8;
/** Batches one page may read per database before it returns what it has, with a cursor. */
const MAX_SCAN_ROUNDS = 5;

type Source = { db: string; shelterCode: string | null };
type Row = AuditCursor & { event: AuditEventData };
/** What is left of one database: rows already read, and where its next batch starts. */
type Lane = Source & { rows: Row[]; after: AuditCursor | null; exhausted: boolean };

/** The one order every database is merged in; see {@link AuditCursor}. */
function comparePosition(a: AuditCursor, b: AuditCursor): number {
	if (a.at !== b.at) return a.at > b.at ? -1 : 1;
	if (a.db !== b.db) return a.db < b.db ? -1 : 1;
	if (a.id !== b.id) return a.id > b.id ? -1 : 1;
	return 0;
}

async function auditSources(query: AuditLogQuery): Promise<Source[]> {
	const { shelter_code: code } = query;
	if (code) {
		if (!/^[A-Za-z0-9_-]+$/.test(code)) {
			throw new ServiceError('VALIDATION', 'shelter_code is not valid');
		}
		return [{ db: shelterDbName(code), shelterCode: code }];
	}
	const res = await adminRaw(`/${REGISTRY_DB}/${REGISTRY_DESIGN_ID}/_view/by_code`, 'GET');
	if (res.status >= 400) {
		throw new ServiceError('INTERNAL', `shelter list read failed (${res.status})`);
	}
	const rows = (res.data as { rows?: { key: string }[] } | null)?.rows ?? [];
	const codes = [...new Set(rows.map((row) => row.key))];
	return [
		{ db: REGISTRY_DB, shelterCode: null },
		...codes.map((shelterCode) => ({ db: shelterDbName(shelterCode), shelterCode }))
	];
}

function toRows(source: Source, docs: ReadonlyArray<AuditEntry | null | undefined>): Row[] {
	return docs
		.filter((doc): doc is AuditEntry => isAuditEntry(doc) && Boolean(doc.created_by))
		.map((doc) => ({
			at: doc.occurred_at,
			db: source.db,
			id: doc._id,
			event: toAuditEvent(doc, source.shelterCode)
		}));
}

function viewPath(lane: Lane, range: AuditViewRange, query: AuditLogQuery, limit: number): string {
	const { after } = lane;
	const { startkey, endkey } = auditViewKeys(range, query, after?.at ?? query.to);
	const params = new URLSearchParams({
		descending: 'true',
		include_docs: 'true',
		limit: String(limit),
		startkey: JSON.stringify(startkey),
		endkey: JSON.stringify(endkey)
	});
	if (after && after.db === lane.db) {
		params.set('startkey_docid', after.id);
		params.set('skip', '1');
	} else if (after && after.db > lane.db) {
		// Events of this database at that same instant were already shown: start below every id.
		params.set('startkey_docid', '0');
	}
	return `/${lane.db}/_design/app/_view/${range.view}?${params}`;
}

/** An external shelter has no `_design/app` (CR-252 FR-11) and next to no docs: read them all. */
async function readWithoutView(
	lane: Lane,
	range: AuditViewRange,
	query: AuditLogQuery
): Promise<Row[]> {
	const params = new URLSearchParams({
		include_docs: 'true',
		startkey: JSON.stringify('audit:'),
		endkey: JSON.stringify('audit:￰')
	});
	const res = await adminRaw(`/${lane.db}/_all_docs?${params}`, 'GET');
	if (res.status === 404) return [];
	if (res.status >= 400) {
		throw new ServiceError('INTERNAL', `audit read failed in ${lane.db} (${res.status})`);
	}
	const docs = (res.data as { rows?: { doc?: AuditEntry | null }[] } | null)?.rows ?? [];
	const [type, id] = range.view === 'audit_by_target' ? range.prefix : [];
	const onTarget = docs
		.map((row) => row.doc)
		.filter(
			(doc) =>
				!type ||
				(doc?.target_type === type && doc.target_id === id) ||
				(doc?.target_type === 'medical' && type === 'evacuee' && doc.context?.evacuee_id === id)
		);
	const { after } = lane;
	return toRows(lane, onTarget)
		.filter((row) => !after || comparePosition(row, after) > 0)
		.filter((row) => !(query.to && row.at > query.to) && !(query.from && row.at < query.from))
		.sort(comparePosition);
}

async function fillLane(
	lane: Lane,
	range: AuditViewRange,
	query: AuditLogQuery,
	limit: number
): Promise<void> {
	const res = await adminRaw(viewPath(lane, range, query, limit), 'GET');
	if (res.status === 404) {
		lane.rows = await readWithoutView(lane, range, query);
		lane.exhausted = true;
		return;
	}
	if (res.status >= 400) {
		throw new ServiceError('INTERNAL', `audit read failed in ${lane.db} (${res.status})`);
	}
	const rows = (res.data as { rows?: { doc?: AuditEntry | null }[] } | null)?.rows ?? [];
	lane.rows = toRows(
		lane,
		rows.map((row) => row.doc)
	);
	lane.exhausted = rows.length < limit;
	lane.after = lane.rows.at(-1) ?? lane.after;
}

async function fillLanes(lanes: readonly Lane[], fill: (lane: Lane) => Promise<void>) {
	const queue = [...lanes];
	const reader = async () => {
		for (let lane = queue.shift(); lane; lane = queue.shift()) await fill(lane);
	};
	await Promise.all(Array.from({ length: MAX_PARALLEL_READS }, reader));
}

/**
 * Audit events newest first. With `shelter_code` only that shelter's database is read; without it
 * `registry` and every shelter are, which the caller may allow a system_admin only. A database
 * that cannot be read fails the page: a partial log would look complete.
 */
export async function queryAuditLog(query: AuditLogQuery): Promise<AuditLogPage> {
	const cursor = decodeAuditCursor(query.cursor);
	if (query.cursor && !cursor) {
		throw new ServiceError('VALIDATION', 'cursor is not a valid page marker');
	}
	const sources = await auditSources(query);
	if (
		cursor &&
		!(cursorWithinQuery(query, cursor) && sources.some((source) => source.db === cursor.db))
	) {
		throw new ServiceError('VALIDATION', 'cursor does not belong to this query');
	}
	const range = chooseAuditView(query);
	const batch = query.limit + 1;
	const lanes: Lane[] = sources.map((source) => ({
		...source,
		rows: [],
		after: cursor,
		exhausted: false
	}));
	const matched: AuditEventData[] = [];
	let last: AuditCursor | null = cursor;

	for (let round = 0; round < MAX_SCAN_ROUNDS && matched.length < query.limit; round++) {
		await fillLanes(
			lanes.filter((lane) => lane.rows.length === 0 && !lane.exhausted),
			(lane) => fillLane(lane, range, query, batch)
		);
		// The newest event is only known while every unfinished database has a row to compare.
		while (
			matched.length < query.limit &&
			lanes.every((lane) => lane.exhausted || lane.rows.length > 0)
		) {
			const next = lanes
				.filter((lane) => lane.rows.length > 0)
				.sort((a, b) => comparePosition(a.rows[0], b.rows[0]))[0];
			const row = next?.rows.shift();
			if (!row) break;
			last = { at: row.at, db: row.db, id: row.id };
			if (matchesAuditQuery(row.event, query)) matched.push(row.event);
		}
		if (lanes.every((lane) => lane.exhausted && lane.rows.length === 0)) break;
	}

	const finished = lanes.every((lane) => lane.exhausted && lane.rows.length === 0);
	const names = await getDisplayNames(matched.map((event) => event.actor.name)).catch(
		() => new Map<string, string>()
	);
	return {
		items: matched.map((event) => ({
			...event,
			actor: { ...event.actor, display_name: names.get(event.actor.name) ?? event.actor.name }
		})),
		next_cursor: !finished && last ? encodeAuditCursor(last) : null
	};
}
