import {
	AUDIT_CENTRAL_SCOPE,
	AUDIT_LOG_WINDOW,
	auditViewKeys,
	chooseAuditView,
	matchesAuditQuery,
	toAuditEvent,
	type AuditEventData,
	type AuditLogPage,
	type AuditLogQuery,
	type AuditViewRange
} from '$lib/features/audit-log/server';
import { isAuditEntry, type AuditEntry } from '$lib/features/shared/server';
import { adminRaw, ServiceError } from './couch-admin';
import { AUDIT_LOG_DB } from './audit-log-design';
import { REGISTRY_DB, REGISTRY_DESIGN_ID } from './registry-design';
import { shelterDbName } from './shelter-access-design';
import { getDisplayNames } from './user-service';

const MAX_PARALLEL_READS = 8;
/** Index rows read from one database at a time, until the newest window is known. */
const MAX_INDEX_BATCH = 2_000;
const MIN_INDEX_BATCH = 100;

/** Many databases share the window, so each is asked for less; a busy one is read further. */
const indexBatch = (databases: number): number =>
	Math.min(
		MAX_INDEX_BATCH,
		Math.max(MIN_INDEX_BATCH, Math.ceil((2 * AUDIT_LOG_WINDOW) / databases))
	);

type Source = { db: string; shelterCode: string | null };
/** An index row: enough to order, filter and count an entry without reading its document. */
type Row = { at: string; db: string; id: string; event: AuditEventData; doc?: AuditEntry };
type Lane = Source & { rows: Row[]; exhausted: boolean; last?: IndexRow };

/** One order for every database, so the same query always cuts pages at the same place. */
function comparePosition(a: Row, b: Row): number {
	if (a.at !== b.at) return a.at > b.at ? -1 : 1;
	if (a.db !== b.db) return a.db < b.db ? -1 : 1;
	if (a.id !== b.id) return a.id > b.id ? -1 : 1;
	return 0;
}

async function auditSources(query: AuditLogQuery): Promise<Source[]> {
	const { shelter_code: code } = query;
	if (code === AUDIT_CENTRAL_SCOPE) return [{ db: AUDIT_LOG_DB, shelterCode: null }];
	if (code) {
		if (!/^[A-Za-z0-9_-]+$/.test(code)) {
			throw new ServiceError('VALIDATION', 'shelter_code is not valid');
		}
		return [{ db: shelterDbName(code), shelterCode: code.toUpperCase() }];
	}
	const res = await adminRaw(`/${REGISTRY_DB}/${REGISTRY_DESIGN_ID}/_view/by_code`, 'GET');
	if (res.status >= 400) {
		throw new ServiceError('INTERNAL', `shelter list read failed (${res.status})`);
	}
	const rows = (res.data as { rows?: { key: string }[] } | null)?.rows ?? [];
	const codes = [...new Set(rows.map((row) => row.key))];
	return [
		{ db: AUDIT_LOG_DB, shelterCode: null },
		...codes.map((shelterCode) => ({ db: shelterDbName(shelterCode), shelterCode }))
	];
}

/** Entries about people never store a name (schema.md §2.12): these targets are named on read. */
function nameDocIdOf(doc: AuditEntry): string | null {
	if (doc.target_label) return null;
	if (doc.target_type === 'evacuee' || doc.target_type === 'household') return doc.target_id;
	const owner = doc.target_type === 'medical' ? doc.context?.evacuee_id : null;
	return typeof owner === 'string' ? owner : null;
}

function toRow(source: Source, doc: AuditEntry): Row {
	return {
		at: doc.occurred_at,
		db: source.db,
		id: doc._id,
		event: toAuditEvent(doc, source.shelterCode)
	};
}

type IndexRow = {
	id: string;
	key: string | string[];
	value: Pick<AuditEntry, 'created_by' | 'action' | 'event' | 'target_type' | 'target_id'>;
};

/**
 * `audit_log` holds entries of no shelter. A doc with a `shelter_code`, or the worker's own copy,
 * is an old copy of an entry whose original is in the shelter's database.
 */
const isShelterCopy = (doc: AuditEntry): boolean =>
	Boolean((doc as { shelter_code?: string }).shelter_code) ||
	(doc.source as string | undefined) === 'worker_copy';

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
	const rows = (res.data as { rows?: { doc?: AuditEntry | null }[] } | null)?.rows ?? [];
	const [type, id] = range.view === 'audit_by_target' ? range.prefix : [];
	return rows
		.map((row) => row.doc)
		.filter((doc): doc is AuditEntry => isAuditEntry(doc) && Boolean(doc.created_by))
		.filter((doc) => lane.shelterCode !== null || !isShelterCopy(doc))
		.filter(
			(doc) =>
				!type ||
				(doc.target_type === type && doc.target_id === id) ||
				(doc.target_type === 'medical' && type === 'evacuee' && doc.context?.evacuee_id === id)
		)
		.map((doc) => ({ ...toRow(lane, doc), doc }))
		.filter((row) => !(query.to && row.at > query.to) && !(query.from && row.at < query.from));
}

/** Reads the lane's next batch of index rows. */
async function extendLane(
	lane: Lane,
	range: AuditViewRange,
	query: AuditLogQuery,
	batch: number
): Promise<void> {
	const { startkey, endkey } = auditViewKeys(range, query);
	const params = new URLSearchParams({
		descending: 'true',
		// One more than needed tells a full last batch from an unfinished one.
		limit: String(batch + 1),
		startkey: JSON.stringify(lane.last?.key ?? startkey),
		endkey: JSON.stringify(endkey)
	});
	// From the last row, not by count: an entry written between two reads would shift a count.
	if (lane.last) {
		params.set('startkey_docid', lane.last.id);
		params.set('skip', '1');
	}
	const res = await adminRaw(`/${lane.db}/_design/app/_view/${range.view}?${params}`, 'GET');
	if (res.status === 404) {
		lane.rows = await readWithoutView(lane, range, query);
		lane.exhausted = true;
		return;
	}
	if (res.status >= 400) {
		throw new ServiceError('INTERNAL', `audit read failed in ${lane.db} (${res.status})`);
	}
	const rows = (res.data as { rows?: IndexRow[] } | null)?.rows ?? [];
	for (const { id, key, value } of rows) {
		const occurred_at = typeof key === 'string' ? key : key[key.length - 1];
		lane.rows.push(toRow(lane, { ...value, _id: id, occurred_at } as AuditEntry));
	}
	lane.last = rows.at(-1) ?? lane.last;
	lane.exhausted = rows.length <= batch;
}

/** The newest {@link AUDIT_LOG_WINDOW} entries of all databases, in order. */
async function readWindow(
	lanes: Lane[],
	range: AuditViewRange,
	query: AuditLogQuery
): Promise<{ rows: Row[]; capped: boolean }> {
	const batch = indexBatch(lanes.length);
	for (let pending = lanes; ;) {
		await runParallel(pending, (lane) => extendLane(lane, range, query, batch));
		const rows = lanes.flatMap((lane) => lane.rows).sort(comparePosition);
		const oldest = rows.at(AUDIT_LOG_WINDOW - 1);
		// Unread rows of a database come after its last one: they matter only inside the window.
		pending = lanes.filter((lane) => {
			const last = lane.rows.at(-1);
			return !lane.exhausted && (!oldest || !last || comparePosition(last, oldest) < 0);
		});
		if (pending.length === 0) {
			const capped = rows.length > AUDIT_LOG_WINDOW || lanes.some((lane) => !lane.exhausted);
			return { rows: rows.slice(0, AUDIT_LOG_WINDOW), capped };
		}
	}
}

/** `{db}/{doc id}` → document, for the rows of one page. */
async function readEntries(rows: readonly Row[]): Promise<Map<string, AuditEntry>> {
	const entries = new Map<string, AuditEntry>();
	const idsByDb = new Map<string, string[]>();
	for (const { db, id, doc } of rows) {
		if (doc) entries.set(`${db}/${id}`, doc);
		else idsByDb.set(db, [...(idsByDb.get(db) ?? []), id]);
	}
	await runParallel([...idsByDb], async ([db, keys]) => {
		const res = await adminRaw(`/${db}/_all_docs?include_docs=true`, 'POST', { keys });
		if (res.status >= 400) {
			throw new ServiceError('INTERNAL', `audit read failed in ${db} (${res.status})`);
		}
		const found = (res.data as { rows?: { doc?: AuditEntry | null }[] } | null)?.rows ?? [];
		for (const { doc } of found) if (isAuditEntry(doc)) entries.set(`${db}/${doc._id}`, doc);
	});
	return entries;
}

async function runParallel<T>(items: readonly T[], run: (item: T) => Promise<void>) {
	const queue = [...items];
	const reader = async () => {
		for (let item = queue.shift(); item; item = queue.shift()) await run(item);
	};
	await Promise.all(Array.from({ length: MAX_PARALLEL_READS }, reader));
}

type NamedDoc = {
	_id: string;
	type?: string;
	anonymized?: boolean;
	first_name?: string;
	last_name?: string;
	label?: string;
};

function currentName(doc: NamedDoc): string | null {
	if (doc.anonymized) return null;
	const name =
		doc.type === 'household' ? doc.label : `${doc.first_name ?? ''} ${doc.last_name ?? ''}`;
	return name?.trim() || null;
}

/** `{db}/{doc id}` → name. A name that cannot be read is left out: the reader then shows the id. */
async function readTargetNames(
	rows: readonly { db: string; nameDocId: string | null }[]
): Promise<Map<string, string>> {
	const idsByDb = new Map<string, Set<string>>();
	for (const { db, nameDocId } of rows) {
		if (!nameDocId) continue;
		idsByDb.set(db, (idsByDb.get(db) ?? new Set()).add(nameDocId));
	}
	const names = new Map<string, string>();
	await runParallel([...idsByDb], async ([db, ids]) => {
		const res = await adminRaw(`/${db}/_all_docs?include_docs=true`, 'POST', {
			keys: [...ids]
		}).catch(() => null);
		if (!res || res.status >= 400) return;
		const found = (res.data as { rows?: { doc?: NamedDoc | null }[] } | null)?.rows ?? [];
		for (const { doc } of found) {
			const name = doc && currentName(doc);
			if (name) names.set(`${db}/${doc._id}`, name);
		}
	});
	return names;
}

/**
 * One page of audit events, newest first, and how many there are. With `shelter_code` only that
 * shelter's database is read; without it `audit_log` and every shelter are, which the caller may
 * allow a system_admin only. A database that cannot be read fails the page: a partial log would
 * look complete.
 */
export async function queryAuditLog(query: AuditLogQuery): Promise<AuditLogPage> {
	const sources = await auditSources(query);
	const lanes: Lane[] = sources.map((source) => ({ ...source, rows: [], exhausted: false }));
	const { rows, capped } = await readWindow(lanes, chooseAuditView(query), query);
	const matched = rows.filter((row) => matchesAuditQuery(row.event, query));
	const start = (query.page - 1) * query.limit;
	const shown = matched.slice(start, start + query.limit);

	const entries = await readEntries(shown);
	const page = shown.flatMap(({ db, id, event }) => {
		const doc = entries.get(`${db}/${id}`);
		if (!doc) return [];
		return [{ db, event: toAuditEvent(doc, event.shelter_code), nameDocId: nameDocIdOf(doc) }];
	});
	const [actorNames, targetNames] = await Promise.all([
		getDisplayNames(page.map(({ event }) => event.actor.name)).catch(
			() => new Map<string, string>()
		),
		readTargetNames(page)
	]);
	return {
		items: page.map(({ event, db, nameDocId }) => ({
			...event,
			actor: {
				...event.actor,
				display_name: actorNames.get(event.actor.name) ?? event.actor.name
			},
			entity: {
				...event.entity,
				label: event.entity.label ?? targetNames.get(`${db}/${nameDocId}`) ?? null
			}
		})),
		total: matched.length,
		capped
	};
}

/**
 * Which of `names` wrote at least one entry in the shelter's log: one `audit_by_actor` row each.
 * A shelter database without views (external shelter) is scanned instead; a missing one has none.
 */
export async function auditAuthorsIn(
	shelterCode: string,
	names: readonly string[]
): Promise<Set<string>> {
	const db = shelterDbName(shelterCode);
	const authors = new Set<string>();
	let scan: Promise<Set<string>> | null = null;
	const scanAll = async (): Promise<Set<string>> => {
		const params = new URLSearchParams({
			include_docs: 'true',
			startkey: JSON.stringify('audit:'),
			endkey: JSON.stringify('audit:￰')
		});
		const res = await adminRaw(`/${db}/_all_docs?${params}`, 'GET');
		if (res.status === 404) return new Set();
		if (res.status >= 400) {
			throw new ServiceError('INTERNAL', `audit read failed in ${db} (${res.status})`);
		}
		const rows = (res.data as { rows?: { doc?: AuditEntry | null }[] } | null)?.rows ?? [];
		return new Set(
			rows.map((row) => row.doc).flatMap((doc) => (isAuditEntry(doc) ? [doc.created_by] : []))
		);
	};
	await runParallel(names, async (name) => {
		const params = new URLSearchParams({
			descending: 'true',
			startkey: JSON.stringify([name, {}]),
			endkey: JSON.stringify([name]),
			limit: '1'
		});
		const res = await adminRaw(`/${db}/_design/app/_view/audit_by_actor?${params}`, 'GET');
		if (res.status === 404) {
			scan ??= scanAll();
			if ((await scan).has(name)) authors.add(name);
			return;
		}
		if (res.status >= 400) {
			throw new ServiceError('INTERNAL', `audit read failed in ${db} (${res.status})`);
		}
		if (((res.data as { rows?: unknown[] } | null)?.rows ?? []).length > 0) authors.add(name);
	});
	return authors;
}
