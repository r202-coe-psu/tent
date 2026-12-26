import { describe, expect, it } from 'vitest';
import { AUDIT_SCHEMA_V } from '$lib/features/shared/server';
import {
	MIGRATION_ACTOR,
	ambiguousShelters,
	closedRoleAuditDoc,
	needsPasswordLock,
	parseMigrationArgs,
	planClosedAccountRoles,
	withLockedPassword,
	type ClosedAccountDoc
} from './closed-account-roles';

const doc = (over: Partial<ClosedAccountDoc> = {}): ClosedAccountDoc => ({
	_id: 'org.couchdb.user:vol@example.com',
	name: 'vol@example.com',
	personnel_type: 'volunteer',
	active: false,
	roles: ['shelter:SH001', 'SH001:kitchen_staff', 'shelter:SH002', 'SH002:medical_staff', 'other'],
	role_grants: [
		{ shelter_code: 'SH001', role: 'kitchen_staff', expires_at: '2026-12-31T00:00:00Z' }
	],
	edge_shelters: ['SH001'],
	shelter_id: 'SH001',
	...over
});

describe('planClosedAccountRoles (CR A3-10)', () => {
	it('takes every shelter role and grant off a closed account', () => {
		const plan = planClosedAccountRoles(doc());
		expect(plan?.doc.roles).toEqual(['other']);
		expect(plan?.doc.role_grants).toEqual([]);
		expect(plan?.doc.shelter_id).toBeNull();
		expect(plan?.removed).toEqual([
			'shelter:SH001',
			'SH001:kitchen_staff',
			'shelter:SH002',
			'SH002:medical_staff'
		]);
	});

	it('keeps both shelters in edge_shelters so the edge learns of the revocation', () => {
		expect(planClosedAccountRoles(doc())?.doc.edge_shelters).toEqual(['SH001', 'SH002']);
	});

	it('owes an audit per role, a permanent one with no expiry too', () => {
		expect(planClosedAccountRoles(doc())?.audits).toEqual([
			{ shelter_code: 'SH001', role: 'kitchen_staff', expires_at: '2026-12-31T00:00:00Z' },
			{ shelter_code: 'SH002', role: 'medical_staff', expires_at: null }
		]);
	});

	it('removes a stale grant even when no shelter role is left', () => {
		const plan = planClosedAccountRoles(doc({ roles: ['other'] }));
		expect(plan?.doc.role_grants).toEqual([]);
		expect(plan?.audits).toEqual([]);
	});

	it.each([
		['an open account', doc({ active: true })],
		['an account with no active flag', doc({ active: undefined })],
		[
			'an edge replication account',
			doc({ roles: ['repl:SH001', 'shelter:SH001', 'SH001:kitchen_staff'] })
		],
		['a closed account with nothing left to take', doc({ roles: ['other'], role_grants: [] })],
		[
			'a deleted account with grants left on it',
			doc({ deleted_at: '2026-12-01T00:00:00.000Z', roles: [] })
		]
	])('leaves %s alone', (_label, input) => {
		expect(planClosedAccountRoles(input)).toBeNull();
	});

	it('still plans a live account, which stores deleted_at as null once restored', () => {
		expect(planClosedAccountRoles(doc({ deleted_at: null }))).not.toBeNull();
	});

	it('plans a closed staff account the same way', () => {
		const plan = planClosedAccountRoles(doc({ personnel_type: 'staff' }));
		expect(plan?.doc.roles).toEqual(['other']);
		expect(plan?.audits).toHaveLength(2);
	});

	it('keeps a role that is not a shelter capability, e.g. repl:SH001 shaped ones', () => {
		expect(
			planClosedAccountRoles(doc({ roles: ['SH001:unknown_thing', 'SH001:kitchen_staff'] }))?.doc
				.roles
		).toEqual(['SH001:unknown_thing']);
	});

	it('is idempotent: its own result plans nothing', () => {
		const plan = planClosedAccountRoles(doc());
		expect(planClosedAccountRoles(plan!.doc)).toBeNull();
	});

	it('names a grant left without its role, which owes no audit', () => {
		const plan = planClosedAccountRoles(doc({ roles: [], edge_shelters: [] }));
		expect(plan?.removed).toEqual(['grant SH001:kitchen_staff']);
		expect(plan?.audits).toEqual([]);
		expect(plan?.doc.role_grants).toEqual([]);
	});
});

describe('ambiguousShelters (CR A3-10)', () => {
	const staff = (over: Partial<ClosedAccountDoc> = {}) =>
		doc({
			personnel_type: 'staff',
			roles: ['shelter:SH001', 'SH001:kitchen_staff'],
			role_grants: [],
			edge_shelters: ['SH001'],
			...over
		});

	it('lets a volunteer account through, whatever its shelters', () => {
		expect(ambiguousShelters(doc())).toBeNull();
	});

	it('lets a staff account of one shelter through', () => {
		expect(ambiguousShelters(staff())).toBeNull();
	});

	it.each([
		['roles in two shelters', { roles: ['SH001:kitchen_staff', 'SH002:medical_staff'] }],
		['one shelter left after a manager took the other', { edge_shelters: ['SH002', 'SH001'] }],
		[
			'a grant in another shelter',
			{ role_grants: [{ shelter_code: 'SH002', role: 'medical_staff' }] }
		],
		['no personnel type', { personnel_type: undefined, edge_shelters: ['SH001', 'SH002'] }]
	])('stops a staff account with %s', (_label, over) => {
		expect(ambiguousShelters(staff(over))?.toSorted()).toEqual(['SH001', 'SH002']);
	});

	it('does not list a deleted account: there is nothing a system admin can open', () => {
		const deleted = doc({
			personnel_type: 'staff',
			roles: [],
			edge_shelters: ['SH001', 'SH002'],
			deleted_at: '2026-12-01T00:00:00.000Z'
		});
		expect(ambiguousShelters(deleted)).toBeNull();
	});

	it('says nothing about an account the migration leaves alone anyway', () => {
		const shelters = { edge_shelters: ['SH001', 'SH002'] };
		expect(ambiguousShelters(staff({ ...shelters, active: true }))).toBeNull();
		expect(ambiguousShelters(staff({ ...shelters, roles: [] }))).toBeNull();
	});
});

describe('closedRoleAuditDoc', () => {
	it('keeps who issued a grant it takes back (CR-221 FR-19)', () => {
		const plan = planClosedAccountRoles(
			doc({
				role_grants: [
					{
						shelter_code: 'SH001',
						role: 'kitchen_staff',
						expires_at: '2026-12-31T00:00:00Z',
						granted_by: 'vc01'
					}
				]
			})
		);
		const [issued, permanent] = plan!.audits.map((audit) =>
			closedRoleAuditDoc('vol@example.com', audit, '01ABC', '2026-12-17T00:00:00.000Z')
		);
		expect(issued.context).toMatchObject({ role: 'kitchen_staff', granted_by: 'vc01' });
		expect(permanent.context).not.toHaveProperty('granted_by');
	});

	it('writes the role_grant.revoked audit with the account_disabled cause', () => {
		const out = closedRoleAuditDoc(
			'vol@example.com',
			{ shelter_code: 'SH001', role: 'kitchen_staff', expires_at: null },
			'01ABC',
			'2026-12-17T00:00:00.000Z'
		);
		expect(out).toMatchObject({
			_id: 'audit:01ABC',
			schema_v: AUDIT_SCHEMA_V,
			shelter_code: 'SH001',
			occurred_at: '2026-12-17T00:00:00.000Z',
			reason: 'role_grant.revoked',
			target_id: 'org.couchdb.user:vol@example.com',
			created_by: MIGRATION_ACTOR,
			context: { role: 'kitchen_staff', cause: 'account_disabled', actor: MIGRATION_ACTOR }
		});
	});
});

describe('locking the password of a closed account (A3-7)', () => {
	const closed = { _id: 'org.couchdb.user:a', name: 'a', active: false };

	it('covers every closed account: no roles left, or staff of several shelters', () => {
		expect(needsPasswordLock(closed)).toBe(true);
		const several = { ...closed, roles: ['shelter:SH001', 'shelter:SH002', 'SH002:kitchen_staff'] };
		expect(ambiguousShelters(several)).not.toBeNull();
		expect(needsPasswordLock(several)).toBe(true);
	});

	it('leaves an open, a deleted and a replication account alone', () => {
		expect(needsPasswordLock({ ...closed, active: true })).toBe(false);
		expect(needsPasswordLock({ ...closed, active: undefined })).toBe(false);
		expect(needsPasswordLock({ ...closed, deleted_at: '2026-12-01T00:00:00Z' })).toBe(false);
		expect(needsPasswordLock({ ...closed, roles: ['repl:SH001'] })).toBe(false);
	});

	it('drops the old salt so open sessions end, and keeps the rest', () => {
		const doc = { ...closed, salt: 'old', password_sha: 'old', roles: ['SH002:kitchen_staff'] };
		expect(withLockedPassword(doc, 'random')).toEqual({
			...closed,
			roles: ['SH002:kitchen_staff'],
			password: 'random'
		});
		expect(doc.salt).toBe('old');
	});
});

describe('parseMigrationArgs', () => {
	it('is a dry run by default and needs --confirm to write', () => {
		expect(parseMigrationArgs([])).toEqual({ ok: true, write: false });
		expect(parseMigrationArgs(['--write', '--confirm'])).toEqual({ ok: true, write: true });
		expect(parseMigrationArgs(['--write'])).toMatchObject({ ok: false });
		expect(parseMigrationArgs(['--confirm'])).toMatchObject({ ok: false });
	});
});
