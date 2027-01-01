import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The nginx files of this repo. Staging and production run an nginx of the host instead, which no
 * test here can see: docs/couchdb-replication/SETUP-CENTRAL.md step 6.
 */
function locationsOf(file: string): Map<string, string> {
	const nginx = readFileSync(resolve(process.cwd(), '..', file), 'utf8').replace(/#.*$/gm, '');
	return new Map(
		[...nginx.matchAll(/location\s+([^{]+?)\s*\{([^}]*)\}/g)].map(([, path, body]) => [path, body])
	);
}

const central = locationsOf('nginx/nginx.conf');
const edge = locationsOf('nginx-edge/default.conf');
const closed = (locations: Map<string, string>, path: string) =>
	/^\s*return\s+404;\s*$/.test(locations.get(`^~ ${path}`) ?? '');

describe('CouchDB admin page (_utils) from outside', () => {
	it('is closed on the replication path', () => {
		expect(closed(central, '/sync/_utils')).toBe(true);
	});

	it('is closed on the staff path', () => {
		expect(closed(central, '/couch/_utils')).toBe(true);
		expect(closed(edge, '/couch/_utils')).toBe(true);
	});
});

describe('CouchDB from outside', () => {
	it('is reached directly on the replication path only', () => {
		const direct = (locations: Map<string, string>) =>
			[...locations].filter(([, body]) => body.includes('couchdb:5984')).map(([path]) => path);

		expect(direct(central)).toEqual(['/sync/']);
		expect(direct(edge)).toEqual([]);
	});

	it.each([
		['central', central],
		['edge', edge]
	])('goes through the app for tabs with old code, with the user address (%s)', (_, locations) => {
		const old = locations.get('^~ /couch/');

		expect(old).toContain('proxy_pass http://frontend:3000/api/couch/;');
		// CouchDB locks an account per user name and address.
		expect(old).toContain('proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;');
	});
});
