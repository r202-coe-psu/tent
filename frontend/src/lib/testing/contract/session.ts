import { COUCH_URL } from '$lib/db/couch';
import { authStore } from '$lib/stores/auth.svelte';
import { CONTRACT_PASSWORD, type ContractAccount } from './accounts';

/**
 * Sign in the way the app does (`authStore.login`), and keep the session cookie the way a browser
 * would. Node's `fetch` has no cookie jar, so requests to the app endpoint get one here; nothing
 * else about them changes.
 */
let cookie: string | null = null;
const nodeFetch = globalThis.fetch;

function urlOf(input: Parameters<typeof fetch>[0]): string {
	return input instanceof Request ? input.url : String(input);
}

export function installCookieJar(): void {
	globalThis.fetch = async (input, init) => {
		const headers = new Headers(
			init?.headers ?? (input instanceof Request ? input.headers : undefined)
		);
		// The server's own calls carry a credential; CouchDB would let the cookie win over it.
		if (!urlOf(input).startsWith(COUCH_URL) || headers.has('Authorization')) {
			return nodeFetch(input, init);
		}
		if (cookie) headers.set('Cookie', cookie);
		const res = await nodeFetch(input, { ...init, headers });
		for (const line of res.headers.getSetCookie()) {
			const [pair] = line.split(';');
			const value = pair.slice(pair.indexOf('=') + 1);
			cookie = value ? pair : null;
		}
		return res;
	};
}

export async function signIn(account: ContractAccount): Promise<void> {
	cookie = null;
	await authStore.login({ name: account.name, password: CONTRACT_PASSWORD });
}

/** Leave no session behind: neither the cookie nor the identity `updated_by` is stamped from. */
export async function signOut(): Promise<void> {
	if (cookie) await authStore.logout();
	cookie = null;
}
