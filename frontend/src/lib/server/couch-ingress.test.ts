import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const nginx = readFileSync(resolve(process.cwd(), '../nginx/nginx.conf'), 'utf8');
const blocks = (path: string) =>
	new RegExp(`location\\s+\\^~\\s+${path}\\s*\\{\\s*return\\s+404;`).test(nginx);

describe('CouchDB admin page (_utils) from outside', () => {
	it('is closed on the replication path', () => {
		expect(blocks('/sync/_utils')).toBe(true);
	});

	// Planned with the new architecture. Turn into a plain `it` once nginx closes it.
	it.fails('is closed on the staff path', () => {
		expect(blocks('/couch/_utils')).toBe(true);
	});
});
