/**
 * Writes that the `legacy` route of `/api/couch` refuses, because the group of the document runs in
 * FastAPI (FR-25).
 *
 * A copy of `backend/apiapp/modules/couch_gateway/moved.py`, which explains it; the same cases run
 * against both (`moved` in `backend/tests/fixtures/couch_gateway_cases.json`). It goes away with the
 * `legacy` route.
 */

const typeOf = (docId: string): string => docId.split(':', 1)[0];

/** For a path `isCouchRequestAllowed` accepts. */
export function writesMovedDocument(
	method: string,
	path: string,
	moved: ReadonlySet<string>
): boolean {
	if (method !== 'PUT' && method !== 'DELETE') return false;
	return moved.has(typeOf(decodeURIComponent(path.split('/')[2] ?? '')));
}

export const isBulkWrite = (path: string): boolean => path.endsWith('/_bulk_docs');

/** Throws when `body` is not the JSON of a `_bulk_docs` request. */
export function bulkWritesMovedDocument(body: Uint8Array, moved: ReadonlySet<string>): boolean {
	const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(body);
	const { docs } = JSON.parse(text) as { docs: { _id?: unknown; type?: unknown }[] };
	if (!Array.isArray(docs)) throw new TypeError('Not a _bulk_docs request');
	return docs.some((doc) => moved.has(typeOf(String(doc._id))) || moved.has(String(doc.type)));
}
