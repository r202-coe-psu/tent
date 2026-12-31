import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RoleGrant } from '$lib/auth/role-grants';
import * as couchAdmin from './couch-admin';
import * as grantAudit from './role-grant-audit';
import {
	readDeletedVolunteerAccount,
	removeVolunteerAccount,
	restoreVolunteerWithGrant,
	type CouchUserDoc
} from './user-service';

type FakeUserDoc = CouchUserDoc & { password?: string; derived_key?: string };

const NAME = 'vol@example.com';
const VOLUNTEER = 'volunteer:V1';
const REASON = 'จบภารกิจแล้ว';
const idOf = (name: string) => `org.couchdb.user:${name}`;
const grantIn = (code: string, role: RoleGrant['role'] = 'kitchen_staff'): RoleGrant => ({
	shelter_code: code,
	role,
	expires_at: '2026-12-30T16:59:59.999Z',
	granted_by: 'vc01',
	granted_at: '2026-12-23T03:00:00.000Z'
});

let db: Record<string, FakeUserDoc>;
let revs = 0;

beforeEach(() => {
	db = {};
	vi.restoreAllMocks();
	vi.spyOn(couchAdmin, 'adminRaw').mockImplementation(async (path, method = 'GET', body) => {
		const clean = path.split('?')[0];
		if (clean === '/_users/_all_docs') {
			if (method === 'POST') {
				const keys = ((body ?? {}) as { keys?: string[] }).keys ?? [];
				return {
					status: 200,
					data: { rows: keys.map((key) => (db[key] ? { key, doc: db[key] } : { key })) }
				};
			}
			return {
				status: 200,
				data: { rows: Object.values(db).map((doc) => ({ id: doc._id, key: doc._id, doc })) }
			};
		}
		if (clean.startsWith('/_users/org.couchdb.user:')) {
			const id = decodeURIComponent(clean.slice('/_users/'.length));
			if (method === 'GET') {
				return db[id]
					? { status: 200, data: structuredClone(db[id]) }
					: { status: 404, data: { error: 'not_found', reason: 'missing' } };
			}
			if (method === 'PUT') {
				const doc = structuredClone(body) as FakeUserDoc;
				if (db[id] && doc._rev !== db[id]._rev) {
					return { status: 409, data: { error: 'conflict' } };
				}
				db[id] = { ...doc, _id: id, _rev: `${++revs}-x` };
				return { status: 201, data: { ok: true } };
			}
		}
		return { status: 200, data: { ok: true } };
	});
});

function seed(over: Partial<FakeUserDoc> = {}, name = NAME): FakeUserDoc {
	const doc = {
		_id: idOf(name),
		_rev: '1-a',
		type: 'user',
		name,
		display_name: 'สมชาย ใจดี',
		personnel_type: 'volunteer',
		volunteer_id: VOLUNTEER,
		active: true,
		roles: ['shelter:SH001', 'SH001:kitchen_staff'],
		edge_shelters: ['SH001'],
		...over
	} as FakeUserDoc;
	db[doc._id] = doc;
	return doc;
}

const ACTORS = {
	SA: { actor: 'sa01', actorIsSA: true, asCoordinator: false },
	SM: { actor: 'sm01', actorIsSA: false, asCoordinator: false },
	VC: { actor: 'vc01', actorIsSA: false, asCoordinator: true }
};
const remove = (
	who: keyof typeof ACTORS,
	over: Partial<Parameters<typeof removeVolunteerAccount>[0]> = {}
) =>
	removeVolunteerAccount({
		name: NAME,
		volunteer_id: VOLUNTEER,
		shelter_code: 'SH001',
		reason: REASON,
		closingProfile: false,
		...ACTORS[who],
		...over
	});
const everyone = ['SA', 'SM', 'VC'] as const;

describe('removeVolunteerAccount (CR-221 2026-12-23)', () => {
	it.each(everyone)(
		'%s: soft-deletes an account used here only, permanent role included',
		async (who) => {
			const audit = vi
				.spyOn(grantAudit, 'recordRoleGrantAudit')
				.mockResolvedValue(undefined as never);
			seed({
				roles: ['shelter:SH001', 'SH001:kitchen_staff', 'SH001:registration_staff'],
				role_grants: [grantIn('SH001')]
			});
			expect((await remove(who)).outcome).toBe('deleted');
			expect(db[idOf(NAME)]).toMatchObject({
				roles: [],
				role_grants: [],
				active: false,
				deleted_by: ACTORS[who].actor,
				deleted_reason: REASON,
				edge_shelters: ['SH001']
			});
			expect(audit).toHaveBeenCalledTimes(1);
			expect(audit.mock.calls[0][0]).toMatchObject({ reason: 'role_grant.revoked' });
		}
	);

	it.each(everyone)('%s: leaves the roles and grants of another shelter working', async (who) => {
		vi.spyOn(grantAudit, 'recordRoleGrantAudit').mockResolvedValue(undefined as never);
		seed({
			roles: ['shelter:SH001', 'SH001:kitchen_staff', 'shelter:SH002', 'SH002:kitchen_staff'],
			role_grants: [grantIn('SH001'), grantIn('SH002')]
		});
		expect((await remove(who)).outcome).toBe('removed_here');
		const doc = db[idOf(NAME)];
		expect([...(doc.roles ?? [])].sort()).toEqual(['SH002:kitchen_staff', 'shelter:SH002']);
		expect(doc.role_grants).toEqual([grantIn('SH002')]);
		expect(doc.active).toBe(true);
		expect(doc.deleted_at ?? null).toBeNull();
	});

	it('soft-deletes an account whose role here has ended', async () => {
		seed({ roles: [], role_grants: [] });
		expect((await remove('VC')).outcome).toBe('deleted');
		expect(db[idOf(NAME)].deleted_at).toBeTruthy();
	});

	it('soft-deletes an account with legacy flat roles', async () => {
		seed({ name: '0891234567', roles: ['shelter:SH001', 'kitchen_staff'] }, '0891234567');
		expect((await remove('VC', { name: '0891234567' })).outcome).toBe('deleted');
	});

	it('writes nothing when it holds nothing here but is used elsewhere', async () => {
		const doc = seed({ roles: ['shelter:SH002', 'SH002:kitchen_staff'] });
		expect((await remove('SM')).outcome).toBe('removed_here');
		expect(db[idOf(NAME)]).toEqual(doc);
	});

	it.each([
		['a staff account', { personnel_type: 'staff' as const }],
		["another volunteer's account", { volunteer_id: 'volunteer:OTHER' }],
		['an account deleted before', { deleted_at: '2026-12-01T00:00:00.000Z' }]
	])('never touches %s the profile names', async (_what, over) => {
		const doc = seed(over);
		expect((await remove('SA', { reason: '' })).outcome).toBe('none');
		expect(db[idOf(NAME)]).toEqual(doc);
	});

	it('is `none` when the account does not exist', async () => {
		expect((await remove('VC')).outcome).toBe('none');
	});

	it.each([
		['the own account', 'SM' as const, { name: NAME }, { actor: NAME }],
		['a system admin', 'SA' as const, { roles: ['system_admin'] }, {}],
		['a manager, by SM', 'SM' as const, { roles: ['shelter:SH001', 'SH001:shelter_manager'] }, {}],
		[
			'a coordinator, by VC',
			'VC' as const,
			{ roles: ['shelter:SH001', 'SH001:volunteer_coordinator'] },
			{}
		],
		['a suspended account, by VC', 'VC' as const, { active: false }, {}]
	])('refuses %s', async (_what, who, over, input) => {
		const doc = seed(over);
		await expect(remove(who, input)).rejects.toMatchObject({ code: 'FORBIDDEN' });
		expect(db[idOf(NAME)]).toEqual(doc);
	});

	it('leaves a suspended account as it is when a coordinator closes the profile', async () => {
		const doc = seed({ active: false });
		expect((await remove('VC', { closingProfile: true, reason: '' })).outcome).toBe('suspended');
		expect(db[idOf(NAME)]).toEqual(doc);
	});

	it.each(['', 'สั้น', undefined])('needs a reason (%s)', async (reason) => {
		seed();
		await expect(remove('SA', { reason })).rejects.toMatchObject({ code: 'VALIDATION' });
		expect(db[idOf(NAME)].deleted_at ?? null).toBeNull();
	});
});

describe('restoreVolunteerWithGrant (CR-221 2026-12-23)', () => {
	const target = { name: NAME, volunteer_id: VOLUNTEER };
	const input = { ...target, password: 'Restore-Pass-123', grants: [grantIn('SH001')] };

	beforeEach(() => {
		vi.spyOn(grantAudit, 'recordRoleGrantAudit').mockResolvedValue(undefined as never);
	});

	it('brings a deleted account back with a role that expires, never a permanent one', async () => {
		seed();
		await remove('VC');
		await restoreVolunteerWithGrant(input);
		expect(db[idOf(NAME)]).toMatchObject({
			active: true,
			deleted_at: null,
			must_change_password: true,
			role_grants: [grantIn('SH001')],
			deletion_history: [{ deleted_reason: REASON, restored_by: 'vc01' }]
		});
		expect([...(db[idOf(NAME)].roles ?? [])].sort()).toEqual([
			'SH001:kitchen_staff',
			'shelter:SH001'
		]);
		expect(grantAudit.recordRoleGrantAudit).toHaveBeenLastCalledWith(
			expect.objectContaining({ reason: 'role_grant.issued' })
		);
	});

	it('brings it back with every role granted, each with its own grant', async () => {
		seed();
		await remove('VC');
		const grants = [grantIn('SH001'), { ...grantIn('SH001'), role: 'pr_staff' as const }];
		await restoreVolunteerWithGrant({ ...input, grants });
		expect(db[idOf(NAME)].role_grants).toEqual(grants);
		expect([...(db[idOf(NAME)].roles ?? [])].sort()).toEqual([
			'SH001:kitchen_staff',
			'SH001:pr_staff',
			'shelter:SH001'
		]);
		expect(grantAudit.recordRoleGrantAudit).toHaveBeenCalledTimes(2);
	});

	it.each([
		['a live account', {}, 'CONFLICT'],
		[
			'an account never in this shelter',
			{ deleted_at: '2026-12-01T00:00:00.000Z', edge_shelters: ['SH002'], roles: [] },
			'FORBIDDEN'
		],
		[
			'a staff account',
			{ deleted_at: '2026-12-01T00:00:00.000Z', personnel_type: 'staff' as const },
			'FORBIDDEN'
		],
		[
			"another volunteer's account",
			{ deleted_at: '2026-12-01T00:00:00.000Z', volunteer_id: 'volunteer:OTHER' },
			'FORBIDDEN'
		]
	])('refuses %s', async (_what, over, code) => {
		const doc = seed(over);
		await expect(restoreVolunteerWithGrant(input)).rejects.toMatchObject({ code });
		expect(db[idOf(NAME)]).toEqual(doc);
	});

	it.each([
		[
			'a volunteer here',
			{ roles: ['shelter:SH001', 'SH001:kitchen_staff'] },
			'บัญชีของ มานี (m01) แล้ว'
		],
		['a staff account here', { personnel_type: 'staff' }, 'บัญชีเจ้าหน้าที่ในศูนย์ของคุณแล้ว'],
		[
			'an account of another shelter',
			{ roles: ['shelter:SH002'] },
			'บัญชีที่อยู่นอกศูนย์ของคุณแล้ว'
		]
	] as const)('says whose phone it is to a coordinator: %s', async (_label, over, text) => {
		seed({ phone: '0821111111' });
		await remove('VC');
		seed(
			{ display_name: 'มานี', volunteer_id: null, phone: '0821111111', ...over } as never,
			'm01'
		);
		const err = await restoreVolunteerWithGrant(input).catch((e: Error) => e);
		expect(err).toMatchObject({ code: 'CONFLICT', message: expect.stringContaining(text) });
		if (!text.includes('มานี')) expect((err as Error).message).not.toMatch(/มานี|m01/);
		expect(db[idOf(NAME)].deleted_at).toBeTruthy();
	});

	it('tells a coordinator the name and date only (CR-273 FR-24)', async () => {
		seed();
		expect(await readDeletedVolunteerAccount({ ...target, shelter_code: 'SH001' })).toBeNull();
		await remove('SM');
		const deleted = await readDeletedVolunteerAccount({ ...target, shelter_code: 'SH001' });
		expect(Object.keys(deleted!).sort()).toEqual(['deleted_at', 'name']);
		expect(await readDeletedVolunteerAccount({ ...target, shelter_code: 'SH002' })).toBeNull();
	});
});
