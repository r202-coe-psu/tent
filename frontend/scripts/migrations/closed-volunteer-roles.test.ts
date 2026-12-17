import { describe, expect, it } from 'vitest';
import {
	MIGRATION_ACTOR,
	closedRoleAuditDoc,
	parseMigrationArgs,
	planClosedVolunteerRoles,
	type ClosedVolunteerDoc
} from './closed-volunteer-roles';

const doc = (over: Partial<ClosedVolunteerDoc> = {}): ClosedVolunteerDoc => ({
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

describe('planClosedVolunteerRoles (CR A3-10)', () => {
	it('takes every shelter role and grant off a closed volunteer account', () => {
		const plan = planClosedVolunteerRoles(doc());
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
		expect(planClosedVolunteerRoles(doc())?.doc.edge_shelters).toEqual(['SH001', 'SH002']);
	});

	it('owes an audit per role, a permanent one with no expiry too', () => {
		expect(planClosedVolunteerRoles(doc())?.audits).toEqual([
			{ shelter_code: 'SH001', role: 'kitchen_staff', expires_at: '2026-12-31T00:00:00Z' },
			{ shelter_code: 'SH002', role: 'medical_staff', expires_at: null }
		]);
	});

	it('removes a stale grant even when no shelter role is left', () => {
		const plan = planClosedVolunteerRoles(doc({ roles: ['other'] }));
		expect(plan?.doc.role_grants).toEqual([]);
		expect(plan?.audits).toEqual([]);
	});

	it.each([
		['an open account', doc({ active: true })],
		['an account with no active flag', doc({ active: undefined })],
		['a staff account', doc({ personnel_type: 'staff' })],
		['a closed account with nothing left to take', doc({ roles: ['other'], role_grants: [] })]
	])('leaves %s alone', (_label, input) => {
		expect(planClosedVolunteerRoles(input)).toBeNull();
	});

	it('is idempotent: its own result plans nothing', () => {
		const plan = planClosedVolunteerRoles(doc());
		expect(planClosedVolunteerRoles(plan!.doc)).toBeNull();
	});
});

describe('closedRoleAuditDoc', () => {
	it('writes the role_grant.revoked audit with the account_disabled cause', () => {
		const out = closedRoleAuditDoc(
			'vol@example.com',
			{ shelter_code: 'SH001', role: 'kitchen_staff', expires_at: null },
			'01ABC',
			'2026-12-17T00:00:00.000Z'
		);
		expect(out).toMatchObject({
			_id: 'audit:01ABC',
			reason: 'role_grant.revoked',
			target_id: 'org.couchdb.user:vol@example.com',
			created_by: MIGRATION_ACTOR,
			context: { role: 'kitchen_staff', cause: 'account_disabled', actor: MIGRATION_ACTOR }
		});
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
