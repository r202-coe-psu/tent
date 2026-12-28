import { couchFetch, COUCH_URL } from './couch';
import {
	AuthError,
	CannotConnectError,
	ConflictError,
	CouchAuthError,
	CouchDocumentPolicyError,
	isCouchDocumentPolicyForbidden,
	NetworkError,
	NotFoundError,
	type AppError
} from '$lib/utils/errors';
import { authStore } from '$lib/stores/auth.svelte';
import { endpointStore } from '$lib/stores/endpoint.svelte';
import { isAuditedWriteDb } from './audited-db';

const MAX_RETRIES = 3;
const RETRY_BASE_MS = 200;
const TYPE_PREFIX_END = '\ufff0';

export interface CouchDbHttpError extends Error {
	status: number;
	couchError?: string;
	reason?: string;
}

interface PutResult {
	ok: boolean;
	id: string;
	rev: string;
}

interface BulkDocResult {
	ok?: boolean;
	id?: string;
	rev?: string;
	error?: string;
	status?: number;
	reason?: string;
}

interface AllDocsRow {
	id: string;
	doc?: unknown;
	value?: { rev?: string; deleted?: boolean };
}

interface AllDocsResponse {
	rows: AllDocsRow[];
}

/** Options for a limited type-prefix `_all_docs` page. Prefer `afterId` over deep `skip`. */
export type DocsByTypePageOptions = {
	limit: number;
	/** Resume after this `_id` (exclusive). */
	afterId?: string;
	/** Offset within the type prefix — slow for large offsets; prefer `afterId`. */
	skip?: number;
	/** Walk the prefix newest-first (`_id` descending). `afterId` then resumes downward. */
	descending?: boolean;
};

export type DocsByTypePageResult<T> = {
	items: T[];
	/** Pass as `afterId` on the next call; `null` when no further rows. */
	nextCursor: string | null;
};

/**
 * Split a `limit + 1` fetch into a page of `limit` items and an optional resume cursor.
 * Pure helper — unit-test without network.
 */
export function takePageWithCursor<T>(
	rows: T[],
	limit: number,
	idOf: (row: T) => string
): { items: T[]; nextCursor: string | null } {
	if (limit < 1) return { items: [], nextCursor: null };
	const hasMore = rows.length > limit;
	const items = hasMore ? rows.slice(0, limit) : rows;
	const last = items.length > 0 ? items[items.length - 1] : undefined;
	const nextCursor = hasMore && last !== undefined ? idOf(last) : null;
	return { items, nextCursor };
}

type CouchFetchInit = RequestInit & { fetch?: typeof fetch };

async function couchDbFetchRaw<T>(
	dbName: string,
	path: string,
	init: CouchFetchInit = {}
): Promise<{ data: T | null; status: number; ok: boolean }> {
	const { fetch: customFetch, ...rest } = init;
	const fetchFn = customFetch ?? fetch;
	const res = await fetchFn(`${COUCH_URL}/${dbName}${path}`, {
		credentials: 'include',
		...rest,
		headers: {
			'Content-Type': 'application/json',
			Accept: 'application/json',
			...rest.headers
		}
	});

	const data = (await res.json().catch(() => null)) as
		(T & { error?: string; reason?: string }) | null;

	return { data, status: res.status, ok: res.ok };
}

function toHttpError(
	status: number,
	data: { error?: string; reason?: string } | null,
	fallback: string,
	docContext?: { docId?: string; docType?: string }
): AppError {
	if (status === 404) return new NotFoundError();
	if (status === 409) return new ConflictError(undefined, { httpStatus: 409 });
	if (status === 401) return new CouchAuthError(401);
	if (status === 403) {
		if (isCouchDocumentPolicyForbidden(data)) {
			return new CouchDocumentPolicyError(
				data?.reason || fallback,
				403,
				data?.error,
				data?.reason,
				docContext?.docId,
				docContext?.docType
			);
		}
		return new CouchAuthError(403);
	}
	if (status >= 500 || status === 0) return new NetworkError();
	const message = data?.reason || data?.error || fallback;
	return new ConflictError(message);
}

function isRetryable(err: unknown): boolean {
	if (err instanceof CouchAuthError || err instanceof AuthError) return false;
	if (err instanceof ConflictError) return false;
	if (err instanceof CannotConnectError) return false;
	if (err instanceof TypeError) return true;
	if (err instanceof DOMException && err.name === 'AbortError') return true;
	if (err instanceof Error && err.message.includes('fetch')) return true;
	return err instanceof NetworkError;
}

async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
	let lastError: unknown;
	for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
		try {
			const result = await fn();
			endpointStore.markConnected();
			return result;
		} catch (err) {
			lastError = err;
			if (err instanceof CouchAuthError) {
				// The server answered, so it is reachable — a lingering "disconnected" state is wrong.
				endpointStore.markConnected();
				// 401 = expired; 403 is confirmed against `/_session` (fire-and-forget: the caller
				// still gets the original error; a valid-session 403 is a permission denial).
				void authStore.handleAuthFailure(err);
				throw err;
			}
			if (!isRetryable(err) || attempt === MAX_RETRIES - 1) break;
			await new Promise((r) => setTimeout(r, RETRY_BASE_MS * (attempt + 1)));
		}
	}
	if (isRetryable(lastError)) {
		endpointStore.markDisconnected();
		throw new CannotConnectError();
	}
	throw lastError;
}

/** Low-level CouchDB database fetch — throws typed AppError on failure. */
export async function couchDbFetch<T>(
	dbName: string,
	path: string,
	init: CouchFetchInit = {}
): Promise<T> {
	return withRetry(async () => {
		const { data, status, ok } = await couchDbFetchRaw<T>(dbName, path, init);
		if (!ok) {
			throw toHttpError(
				status,
				data as { error?: string; reason?: string } | null,
				`CouchDB request failed (${status})`
			);
		}
		return data as T;
	});
}

export async function getDoc<T extends { _id: string }>(
	dbName: string,
	id: string,
	init?: CouchFetchInit
): Promise<T | null> {
	try {
		return await couchDbFetch<T>(dbName, `/${encodeURIComponent(id)}`, init);
	} catch (err) {
		if (err instanceof NotFoundError) return null;
		throw err;
	}
}

export type CouchDocumentConflictMetadata = {
	_conflicts?: string[];
};

export async function getDocWithConflicts<T extends { _id: string }>(
	dbName: string,
	id: string,
	init?: CouchFetchInit
): Promise<(T & CouchDocumentConflictMetadata) | null> {
	try {
		return await couchDbFetch<T & CouchDocumentConflictMetadata>(
			dbName,
			`/${encodeURIComponent(id)}?conflicts=true`,
			init
		);
	} catch (err) {
		if (err instanceof NotFoundError) return null;
		throw err;
	}
}

function stampWriter<T extends object>(dbName: string, doc: T): T {
	const name = authStore.user?.name;
	if (!name || !isAuditedWriteDb(dbName)) return doc;
	return { ...doc, updated_by: name };
}

export interface PutDocOptions {
	onConflict?: 'return-existing' | 'throw';
}

export async function putDoc<T extends { _id: string; _rev?: string; type?: string }>(
	dbName: string,
	doc: T,
	init?: CouchFetchInit,
	options: PutDocOptions = {}
): Promise<T> {
	const isCreate = !doc._rev;
	const onConflict = options.onConflict ?? 'return-existing';
	const stamped = stampWriter(dbName, doc);
	try {
		const res = await withRetry(async () => {
			const { data, status, ok } = await couchDbFetchRaw<PutResult>(
				dbName,
				`/${encodeURIComponent(doc._id)}`,
				{
					method: 'PUT',
					body: JSON.stringify(stamped),
					...init
				}
			);
			if (!ok) {
				throw toHttpError(
					status,
					data as { error?: string; reason?: string } | null,
					`CouchDB request failed (${status})`,
					{ docId: doc._id, docType: doc.type }
				);
			}
			return data as PutResult;
		});
		return { ...stamped, _rev: res.rev };
	} catch (err) {
		if (err instanceof ConflictError && isCreate && onConflict === 'return-existing') {
			const existing = await getDoc<T>(dbName, doc._id, init);
			if (existing) return existing;
		}
		throw err;
	}
}

export async function putDocStrict<T extends { _id: string; _rev?: string; type?: string }>(
	dbName: string,
	doc: T,
	init?: CouchFetchInit
): Promise<T> {
	return putDoc(dbName, doc, init, { onConflict: 'throw' });
}

export async function deleteDoc(
	dbName: string,
	doc: { _id: string; _rev?: string },
	init?: CouchFetchInit
): Promise<void> {
	if (!doc._rev) {
		const latest = await getDoc<{ _id: string; _rev?: string }>(dbName, doc._id, init);
		if (!latest?._rev) return;
		doc = { ...doc, _rev: latest._rev };
	}
	if (isAuditedWriteDb(dbName)) {
		const tombstone = stampWriter(dbName, {
			_id: doc._id,
			_rev: doc._rev,
			_deleted: true,
			updated_at: new Date().toISOString()
		});
		await couchDbFetch(dbName, `/${encodeURIComponent(doc._id)}`, {
			method: 'PUT',
			body: JSON.stringify(tombstone),
			...init
		});
		return;
	}
	await couchDbFetch(
		dbName,
		`/${encodeURIComponent(doc._id)}?rev=${encodeURIComponent(doc._rev!)}`,
		{
			method: 'DELETE',
			...init
		}
	);
}

function typePrefixKeys(type: string): { startkey: string; endkey: string } {
	return {
		startkey: JSON.stringify(`${type}:`),
		endkey: JSON.stringify(`${type}:${TYPE_PREFIX_END}`)
	};
}

export async function allDocsByType<T>(
	dbName: string,
	type: string,
	guard: (d: unknown) => d is T,
	init?: CouchFetchInit
): Promise<T[]> {
	const { startkey, endkey } = typePrefixKeys(type);
	const res = await couchDbFetch<AllDocsResponse>(
		dbName,
		`/_all_docs?include_docs=true&startkey=${encodeURIComponent(startkey)}&endkey=${encodeURIComponent(endkey)}`,
		init
	);
	return res.rows.map((r) => r.doc).filter((d): d is T => guard(d));
}

/**
 * Limited `_all_docs` by `{type}:` prefix with key-cursor pagination.
 * Fetches `limit + 1` rows so `nextCursor` is known without a second round-trip.
 */
export async function allDocsByTypePage<T extends { _id: string }>(
	dbName: string,
	type: string,
	guard: (d: unknown) => d is T,
	options: DocsByTypePageOptions,
	init?: CouchFetchInit
): Promise<DocsByTypePageResult<T>> {
	const limit = options.limit;
	if (limit < 1) return { items: [], nextCursor: null };

	const prefix = typePrefixKeys(type);
	const descending = options.descending === true;
	const afterId = options.afterId;
	// Descending swaps the range ends: CouchDB walks from startkey down to endkey.
	const startkey = afterId ? JSON.stringify(afterId) : descending ? prefix.endkey : prefix.startkey;
	const endkey = descending ? prefix.startkey : prefix.endkey;
	let skip = options.skip ?? 0;
	if (afterId) skip += 1;

	const params = [
		'include_docs=true',
		`startkey=${encodeURIComponent(startkey)}`,
		`endkey=${encodeURIComponent(endkey)}`,
		`limit=${limit + 1}`
	];
	if (descending) {
		params.push('descending=true');
	}
	if (afterId) {
		params.push(`startkey_docid=${encodeURIComponent(afterId)}`);
	}
	if (skip > 0) {
		params.push(`skip=${skip}`);
	}

	const res = await couchDbFetch<AllDocsResponse>(dbName, `/_all_docs?${params.join('&')}`, init);
	const matched = res.rows
		.filter((r) => !r.value?.deleted)
		.map((r) => r.doc)
		.filter((d): d is T => guard(d));
	return takePageWithCursor(matched, limit, (doc) => doc._id);
}

/**
 * Count docs under a `{type}:` prefix via `_all_docs` without `include_docs`
 * (IDs only — lighter than a full doc scan). Still O(n) over the prefix.
 */
export async function countDocsByType(
	dbName: string,
	type: string,
	init?: CouchFetchInit
): Promise<number> {
	const { startkey, endkey } = typePrefixKeys(type);
	const res = await couchDbFetch<AllDocsResponse>(
		dbName,
		`/_all_docs?include_docs=false&startkey=${encodeURIComponent(startkey)}&endkey=${encodeURIComponent(endkey)}`,
		init
	);
	return res.rows.filter((r) => r.id && !r.value?.deleted).length;
}

export async function allDocsByIds<T>(
	dbName: string,
	ids: readonly string[],
	guard: (d: unknown) => d is T,
	init?: CouchFetchInit
): Promise<T[]> {
	if (ids.length === 0) return [];
	const res = await couchDbFetch<AllDocsResponse>(dbName, '/_all_docs?include_docs=true', {
		method: 'POST',
		body: JSON.stringify({ keys: ids }),
		...init
	});
	return res.rows.map((r) => r.doc).filter((d): d is T => guard(d));
}

interface FindResponse<T> {
	docs: T[];
	bookmark?: string;
	warning?: string;
}

export type FindDocsPage<T> = { docs: T[]; bookmark: string | null };

export async function findDocsPage<T>(
	dbName: string,
	query: { selector: Record<string, unknown>; [key: string]: unknown },
	init?: CouchFetchInit
): Promise<FindDocsPage<T>> {
	const res = await couchDbFetch<FindResponse<T>>(dbName, '/_find', {
		method: 'POST',
		body: JSON.stringify(query),
		...init
	});
	if (res.warning) {
		console.warn(`[CouchDB Warning] /_find query on "${dbName}" produced warning: ${res.warning}`);
	}
	return { docs: res.docs, bookmark: res.bookmark ?? null };
}

export async function findDocs<T>(
	dbName: string,
	query: { selector: Record<string, unknown>; [key: string]: unknown },
	init?: CouchFetchInit
): Promise<T[]> {
	return (await findDocsPage<T>(dbName, query, init)).docs;
}

/**
 * Docs behind several key ranges of one `_design/app` view, in range order. `null` when the
 * database has no such view (an external shelter, or a design that is not deployed yet).
 */
export async function viewDocsByRanges<T>(
	dbName: string,
	view: string,
	ranges: { startkey: unknown; endkey: unknown }[]
): Promise<T[] | null> {
	if (ranges.length === 0) return [];
	try {
		const res = await couchDbFetch<{ results: { rows: { doc?: T | null }[] }[] }>(
			dbName,
			`/_design/app/_view/${view}/queries`,
			{
				method: 'POST',
				body: JSON.stringify({ queries: ranges.map((r) => ({ ...r, include_docs: true })) })
			}
		);
		return res.results.flatMap((r) => r.rows.flatMap((row) => (row.doc ? [row.doc] : [])));
	} catch (err) {
		if (err instanceof NotFoundError) return null;
		throw err;
	}
}

export async function bulkDocs<T extends { _id: string; _rev?: string }>(
	dbName: string,
	docs: T[],
	init?: CouchFetchInit
): Promise<T[]> {
	const stamped = docs.map((doc) => stampWriter(dbName, doc));
	const results = await couchDbFetch<BulkDocResult[]>(dbName, '/_bulk_docs', {
		method: 'POST',
		body: JSON.stringify({ docs: stamped }),
		...init
	});

	const failures = results.filter((r) => r.error);
	const idempotentConflicts = failures.every((r) => r.status === 409 || r.error === 'conflict');

	if (failures.length > 0 && !idempotentConflicts) {
		throw new Error(`bulkDocs: ${failures.length} doc(s) failed: ${JSON.stringify(failures)}`);
	}

	return stamped.map((doc) => {
		const res = results.find((r) => r.id === doc._id);
		if (res?.rev) return { ...doc, _rev: res.rev };
		return doc;
	});
}

/** Per-document outcome of one `_bulk_docs` request, in the order the docs were sent. */
export type BulkDocOutcome =
	| { id: string; ok: true; rev: string }
	| { id: string; ok: false; status: number | null; error: string; reason: string };

/**
 * `_bulk_docs` that reports every document on its own instead of throwing when
 * some of them are rejected (`bulkDocs` above throws on the first non-conflict
 * failure, hiding which docs DID land). A transport-level failure still throws —
 * the caller then cannot know what was written and must read back.
 *
 * A put-if-absent write (a deterministic `_id`, no `_rev`) that answers 409 means
 * the doc already exists; it is reported as a failure with `status: 409` so the
 * caller decides whether "already there" counts as done.
 */
export async function bulkDocsDetailed<T extends { _id: string; _rev?: string }>(
	dbName: string,
	docs: T[],
	init?: CouchFetchInit
): Promise<BulkDocOutcome[]> {
	if (docs.length === 0) return [];
	const results = await couchDbFetch<BulkDocResult[]>(dbName, '/_bulk_docs', {
		method: 'POST',
		body: JSON.stringify({ docs: docs.map((doc) => stampWriter(dbName, doc)) }),
		...init
	});

	return docs.map((doc, index): BulkDocOutcome => {
		// CouchDB answers in request order; fall back to matching by id.
		const res =
			results[index]?.id === doc._id ? results[index] : results.find((r) => r.id === doc._id);
		if (res && !res.error && res.rev) return { id: doc._id, ok: true, rev: res.rev };
		return {
			id: doc._id,
			ok: false,
			status: res?.status ?? (res?.error === 'conflict' ? 409 : null),
			error: res?.error ?? 'missing_result',
			reason: res?.reason ?? 'CouchDB returned no result for this document'
		};
	});
}

/**
 * Bulk save with MVCC conflict retry — used by sop-ratio version writes.
 */
export async function saveBulkAtomic<T extends { _id: string; _rev?: string }>(
	dbName: string,
	docs: T[],
	label: string,
	init?: CouchFetchInit,
	options: { onConflict?: 'refresh' | 'throw' } = {}
): Promise<T[]> {
	const MAX_BULK_RETRIES = 3;
	let attempts = 0;
	// Stamped once up front: the conflict refresh below only swaps `_rev`, so every
	// retry still names the writer the `_design/access` rule expects (CR-260).
	let currentDocs = docs.map((doc) => stampWriter(dbName, doc));

	while (attempts < MAX_BULK_RETRIES) {
		try {
			const results = await couchDbFetch<BulkDocResult[]>(dbName, '/_bulk_docs', {
				method: 'POST',
				body: JSON.stringify({ docs: currentDocs }),
				...init
			});

			const errors = results.filter((r) => r.error);
			const hasConflict = errors.some((e) => e.status === 409 || e.error === 'conflict');

			if (hasConflict) {
				throw new Error('409_CONFLICT');
			}
			if (errors.length > 0) {
				throw new Error(`Failed to save ${label} atomically: ${JSON.stringify(errors)}`);
			}

			return currentDocs.map((doc) => {
				const res = results.find((r) => r.ok && r.id === doc._id);
				return res?.rev ? { ...doc, _rev: res.rev } : doc;
			});
		} catch (error: unknown) {
			if (error instanceof Error && error.message === '409_CONFLICT') {
				// A newly-created immutable version must be regenerated by its repository
				// after a conflict. Refreshing it with an _rev would overwrite the winner.
				if (options.onConflict === 'throw') throw error;
				attempts++;
				if (attempts >= MAX_BULK_RETRIES) {
					throw new Error(`Max retries reached due to Document Conflicts (409) in ${label}.`, {
						cause: error
					});
				}
				await new Promise((resolve) => setTimeout(resolve, 50 * attempts));

				const refreshed: T[] = [];
				for (const doc of currentDocs) {
					const fresh = await getDoc<T>(dbName, doc._id, init);
					refreshed.push(fresh ? { ...doc, _rev: fresh._rev } : doc);
				}
				currentDocs = refreshed;
				continue;
			}
			throw error;
		}
	}
	throw new Error(`Unexpected error in saveBulkAtomic for ${label}`);
}

interface AttachmentPutResult {
	ok: boolean;
	id: string;
	rev: string;
}

/**
 * PUT a binary attachment onto an existing doc revision. Bypasses
 * `couchDbFetchRaw` because the request body is binary, not JSON.
 *
 * Not stamped (CR-260 exception): an attachment PUT cannot change the doc body,
 * so the new revision keeps the `updated_by` of the revision it attaches to, and
 * the `_design/access` rule rejects it unless that is the caller. Only attach to
 * a revision this caller just wrote through a stamped write (as `saveImage` does).
 */
export async function putAttachment(
	dbName: string,
	docId: string,
	rev: string,
	attachmentName: string,
	blob: Blob,
	contentType: string,
	init?: CouchFetchInit
): Promise<AttachmentPutResult> {
	return withRetry(async () => {
		const { fetch: customFetch, ...rest } = init ?? {};
		const fetchFn = customFetch ?? fetch;
		const url = `${COUCH_URL}/${dbName}/${encodeURIComponent(docId)}/${encodeURIComponent(attachmentName)}?rev=${encodeURIComponent(rev)}`;
		const res = await fetchFn(url, {
			method: 'PUT',
			credentials: 'include',
			body: blob,
			...rest,
			headers: { 'Content-Type': contentType, ...rest.headers }
		});
		const data = (await res.json().catch(() => null)) as
			(AttachmentPutResult & { error?: string; reason?: string }) | null;
		if (!res.ok) {
			throw toHttpError(res.status, data, `CouchDB attachment PUT failed (${res.status})`);
		}
		return data as AttachmentPutResult;
	});
}

/** Fetch a binary attachment. Returns `null` when the doc/attachment is absent (404). */
export async function getAttachment(
	dbName: string,
	docId: string,
	attachmentName: string,
	init?: CouchFetchInit
): Promise<Blob | null> {
	try {
		return await withRetry(async () => {
			const { fetch: customFetch, ...rest } = init ?? {};
			const fetchFn = customFetch ?? fetch;
			const url = `${COUCH_URL}/${dbName}/${encodeURIComponent(docId)}/${encodeURIComponent(attachmentName)}`;
			const res = await fetchFn(url, { credentials: 'include', ...rest });
			if (!res.ok) {
				const data = (await res.json().catch(() => null)) as {
					error?: string;
					reason?: string;
				} | null;
				throw toHttpError(res.status, data, `CouchDB attachment GET failed (${res.status})`);
			}
			return res.blob();
		});
	} catch (err) {
		if (err instanceof NotFoundError) return null;
		throw err;
	}
}

/** Probe central CouchDB reachability. */
export async function probeCentral(init?: CouchFetchInit): Promise<boolean> {
	try {
		await couchFetch('/_up', init);
		return true;
	} catch {
		return false;
	}
}
