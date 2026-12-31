import { afterAll, beforeAll } from 'vitest';
import { COUCH_URL } from '$lib/db/couch';
import { prepareServer } from './prepare';
import { installCookieJar, signOut } from './session';

// The app reads its endpoint at build time. Were it not the one asked for, every case would pass
// or fail for the wrong server.
if (COUCH_URL !== process.env.PUBLIC_COUCHDB_URL) {
	throw new Error(`The app talks to ${COUCH_URL}, not ${process.env.PUBLIC_COUCHDB_URL}`);
}

installCookieJar();

beforeAll(prepareServer);
afterAll(signOut);
