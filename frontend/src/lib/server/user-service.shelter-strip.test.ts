import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as couchAdmin from './couch-admin';
import {
	countUsersHoldingShelter,
	stripShelterFromAllUsers,
	type CouchUserDoc
} from './user-service';

const key = (name: string) => `org.couchdb.user:${encodeURIComponent(name)}`;

describe('stripShelterFromAllUsers (CR-277 FR-14 step 1, FR-16)', () => {
	let db: Record<string, CouchUserDoc>;
	let puts: string[];
	let conflictOnce: Set<string>;

	function seed(name: string, doc: Partial<CouchUserDoc>) {
		db[key(name)] = {
			_id: key(name),
			_rev: '1-a',
			name,
			type: 'user',
			roles: [],
			...doc
		} as CouchUserDoc;
	}

	beforeEach(() => {
		db = {};
		puts = [];
		conflictOnce = new Set();
		vi.restoreAllMocks();
		vi.spyOn(couchAdmin, 'adminRaw').mockImplementation(async (path, method, body) => {
			if (path === '/_users/_all_docs?include_docs=true') {
				return {
					status: 200,
					data: { rows: Object.values(db).map((doc) => ({ id: doc._id, doc })) }
				};
			}
			const id = decodeURIComponent(path.replace('/_users/', ''));
			if (method === 'GET') {
				return db[id] ? { status: 200, data: db[id] } : { status: 404, data: {} };
			}
			if (method === 'PUT') {
				const next = body as CouchUserDoc;
				if (conflictOnce.delete(id)) {
					db[id] = { ...db[id], _rev: '2-other' };
					return { status: 409, data: { error: 'conflict' } };
				}
				if (next._rev !== db[id]?._rev) return { status: 409, data: { error: 'conflict' } };
				puts.push(next.name);
				db[id] = { ...next, _rev: `${Number(next._rev?.[0] ?? 0) + 1}-b` };
				return { status: 201, data: { ok: true } };
			}
			throw new Error(`unexpected ${method} ${path}`);
		});
	});

	it('takes the shelter off every account and keeps everything else', async () => {
		seed('mgr', {
			roles: ['shelter:SH010', 'SH010:shelter_manager', 'shelter:SH011', 'SH011:kitchen'],
			shelter_id: 'SH010',
			edge_shelters: ['SH010']
		});
		seed('sa', { roles: ['system_admin', 'shelter:SH010', 'SH010:kitchen'] });
		seed('vol', {
			roles: ['shelter:SH010', 'SH010:kitchen_staff'],
			role_grants: [
				{
					shelter_code: 'SH010',
					role: 'kitchen_staff',
					expires_at: '2026-12-31T00:00:00.000Z',
					granted_by: 'c',
					granted_at: '2026-12-01T00:00:00.000Z'
				}
			]
		});
		seed('other', { roles: ['shelter:SH011', 'SH011:kitchen'] });
		seed('repl', { roles: ['repl:SH010', 'shelter:SH010'] });

		expect(await countUsersHoldingShelter('SH010')).toBe(3);
		expect(await stripShelterFromAllUsers('SH010')).toBe(3);

		const mgr = db[key('mgr')];
		expect(mgr.roles).toEqual(['shelter:SH011', 'SH011:kitchen']);
		expect(mgr.shelter_id).toBe('SH011');
		// CR-171 FR-2: append-only.
		expect(mgr.edge_shelters).toEqual(['SH010', 'SH011']);

		expect(db[key('sa')].roles).toEqual(['system_admin']);

		// FR-16 (D-5): no shelter left, the account stays as it was otherwise.
		const vol = db[key('vol')];
		expect(vol.roles).toEqual([]);
		expect(vol.role_grants).toEqual([]);
		expect(vol.shelter_id).toBeNull();
		expect(vol.deleted_at).toBeUndefined();
		expect(vol.edge_shelters).toEqual(['SH010']);

		expect(puts).not.toContain('other');
		expect(puts).not.toContain('repl');
		expect(db[key('repl')].roles).toContain('shelter:SH010');
	});

	it('is idempotent: a second run changes nobody', async () => {
		seed('mgr', { roles: ['shelter:SH010', 'SH010:shelter_manager'] });
		await stripShelterFromAllUsers('SH010');
		puts = [];
		expect(await stripShelterFromAllUsers('SH010')).toBe(0);
		expect(puts).toEqual([]);
		expect(await countUsersHoldingShelter('SH010')).toBe(0);
	});

	it('re-reads and retries on a 409', async () => {
		seed('mgr', { roles: ['shelter:SH010', 'SH010:shelter_manager', 'shelter:SH011'] });
		conflictOnce.add(key('mgr'));
		expect(await stripShelterFromAllUsers('SH010')).toBe(1);
		expect(db[key('mgr')].roles).toEqual(['shelter:SH011']);
	});
});
