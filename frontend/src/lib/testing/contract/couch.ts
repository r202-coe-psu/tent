/**
 * The CouchDB behind the system under test, read and written with the server admin.
 *
 * Contract cases act through the app's own data layer; they come here only to arrange documents
 * and to check what was really stored — the same documents the worker, the edge replicas and the
 * old client read.
 */
function adminUrl(): URL {
	const raw = process.env.COUCHDB_ADMIN_URL;
	if (!raw)
		throw new Error('COUCHDB_ADMIN_URL is not set — run the suite with `pnpm test:contract`');
	return new URL(raw);
}

export async function couchAdmin<T = Record<string, unknown>>(
	method: string,
	path: string,
	body?: unknown
): Promise<{ status: number; data: T }> {
	const url = adminUrl();
	const auth = Buffer.from(
		`${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`
	).toString('base64');
	const res = await fetch(`${url.protocol}//${url.host}${path}`, {
		method,
		headers: {
			Authorization: `Basic ${auth}`,
			Accept: 'application/json',
			'Content-Type': 'application/json'
		},
		...(body === undefined ? {} : { body: JSON.stringify(body) })
	});
	return { status: res.status, data: (await res.json().catch(() => null)) as T };
}

/** The stored document, or `null` when it does not exist (or was deleted). */
export async function storedDoc<T = Record<string, unknown>>(
	dbName: string,
	id: string
): Promise<T | null> {
	const { status, data } = await couchAdmin<T>('GET', `/${dbName}/${encodeURIComponent(id)}`);
	if (status === 404) return null;
	if (status !== 200) throw new Error(`Reading ${dbName}/${id} failed (${status})`);
	return data;
}

/** Store a fixture as the server admin, so it exists whatever the account under test may write. */
export async function arrangeDoc<T extends { _id: string; _rev?: string }>(
	dbName: string,
	doc: T
): Promise<T> {
	const { status, data } = await couchAdmin<{ rev?: string; reason?: string }>(
		'PUT',
		`/${dbName}/${encodeURIComponent(doc._id)}`,
		doc
	);
	if (status >= 300) throw new Error(`Fixture ${doc._id} refused (${status}): ${data?.reason}`);
	return { ...doc, _rev: data.rev };
}
