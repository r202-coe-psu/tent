import { couchDbFetch } from './couch-db';

/** Options of one `_design/app` view read, sent as a JSON body so long `keys` never hit a URL limit. */
export interface ViewQuery {
	key?: unknown;
	keys?: readonly unknown[];
	startkey?: unknown;
	endkey?: unknown;
	/** Resume inside equal keys; needs `startkey`. */
	startkey_docid?: string;
	endkey_docid?: string;
	inclusive_end?: boolean;
	descending?: boolean;
	limit?: number;
	skip?: number;
	reduce?: boolean;
	group?: boolean;
	group_level?: number;
	include_docs?: boolean;
}

/** `id` is present on `reduce: false` rows only. */
export interface ViewRow<K = unknown, V = unknown> {
	id?: string;
	key: K;
	value: V;
}

interface ViewResponse<K, V> {
	rows: ViewRow<K, V>[];
}

const viewPath = (view: string) => `/_design/app/_view/${encodeURIComponent(view)}`;

/**
 * Rows of one `_design/app` view, read with the signed-in user's session. A view that is not
 * deployed yet throws `NotFoundError`: the caller must show an error, never "0" or "no data".
 */
export async function queryView<K = unknown, V = unknown>(
	dbName: string,
	view: string,
	query: ViewQuery
): Promise<ViewRow<K, V>[]> {
	const res = await couchDbFetch<ViewResponse<K, V>>(dbName, viewPath(view), {
		method: 'POST',
		body: JSON.stringify(query)
	});
	return res.rows;
}

/** Several reads of one view in a single request; the rows of each query, in query order. */
export async function queryViewBatch<K = unknown, V = unknown>(
	dbName: string,
	view: string,
	queries: readonly ViewQuery[]
): Promise<ViewRow<K, V>[][]> {
	if (queries.length === 0) return [];
	const res = await couchDbFetch<{ results: ViewResponse<K, V>[] }>(
		dbName,
		`${viewPath(view)}/queries`,
		{ method: 'POST', body: JSON.stringify({ queries }) }
	);
	return res.results.map((result) => result.rows);
}
