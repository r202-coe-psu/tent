/**
 * Which CouchDB requests the `legacy` route forwards. Everything else is refused.
 *
 * A copy of `backend/apiapp/modules/couch_gateway/allowlist.py`, which explains each rule; the same
 * cases run against both (`backend/tests/fixtures/couch_gateway_cases.json`). It goes away with the
 * `legacy` route.
 */

const RAW_PATH = /^(?:\/(?:[A-Za-z0-9\-_.~!*'():]|%[0-9A-Fa-f]{2})+)+$/;
const RAW_QUERY = /^[\x21-\x7e]*$/;
const ESCAPE = /%[0-9A-Fa-f]{2}/;

const DATABASE = /^(?:registry|catalog|shelter_sh[0-9]{3,})$/;
const VIEW = /^[A-Za-z0-9_-]+$/;

const FEED_PARAMS = new Map([
	['feed', /^longpoll$/],
	['since', /^[A-Za-z0-9\-_.~%]+$/],
	['include_docs', /^(?:true|false)$/],
	['timeout', /^[1-9][0-9]{0,4}$/]
]);
const MAX_FEED_TIMEOUT_MS = 30_000;

/** `path` is the path below the gateway's prefix, exactly as it arrived. */
export function isCouchRequestAllowed(method: string, path: string, query: string): boolean {
	if (!RAW_PATH.test(path) || !RAW_QUERY.test(query)) return false;

	const [first, ...rest] = path.split('/').slice(1);
	if (first === '_up') return rest.length === 0 && method === 'GET';
	if (first === '_session') return rest.length === 0 && ['GET', 'POST', 'DELETE'].includes(method);
	return DATABASE.test(first) && isAllowedInDatabase(method, rest, query);
}

function isAllowedInDatabase(method: string, rest: string[], query: string): boolean {
	const [name, second] = rest;
	if (rest.length === 1) {
		switch (name) {
			case '_all_docs':
				return method === 'GET' || method === 'POST';
			case '_find':
			case '_bulk_docs':
				return method === 'POST';
			case '_changes':
				return method === 'GET' && isBrowserLongpoll(query);
		}
		return ['GET', 'PUT', 'DELETE'].includes(method) && isPlainName(name);
	}
	if (rest.length === 2) {
		return ['GET', 'PUT'].includes(method) && isPlainName(name) && isPlainName(second);
	}
	return (
		method === 'POST' &&
		rest.length === 5 &&
		rest.slice(0, 3).join('/') === '_design/app/_view' &&
		VIEW.test(rest[3]) &&
		rest[4] === 'queries'
	);
}

/** True for a document id or attachment name that means the same to every reader. */
function isPlainName(segment: string): boolean {
	let name: string;
	try {
		name = decodeURIComponent(segment);
	} catch {
		return false;
	}
	return !(
		name.startsWith('_') ||
		ESCAPE.test(name) ||
		/\p{Cc}/u.test(name) ||
		name.split('/').some((part) => part === '' || part === '.' || part === '..')
	);
}

function isBrowserLongpoll(query: string): boolean {
	const values = new Map<string, string>();
	for (const pair of query.split('&')) {
		const at = pair.indexOf('=');
		const name = at < 0 ? pair : pair.slice(0, at);
		const value = at < 0 ? '' : pair.slice(at + 1);
		if (values.has(name) || !FEED_PARAMS.get(name)?.test(value)) return false;
		values.set(name, value);
	}
	return values.has('feed') && Number(values.get('timeout')) <= MAX_FEED_TIMEOUT_MS;
}
