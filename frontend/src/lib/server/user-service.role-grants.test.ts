import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as couchAdmin from './couch-admin';
import {
	createOrMergeUser,
	createUser,
	deleteUser,
	getSecurityQuestionChallenge,
	grantCoordinatorRoles,
	readShelterVolunteerAccounts,
	readVolunteerAccount,
	resetUserPasswordByAdmin,
	revokeCoordinatorGrants,
	setupSecurityQuestionAndResetPassword,
	updateUser,
	verifySecurityQuestionAndResetPassword,
	type CouchUserDoc
} from './user-service';
import { hashSecurityAnswer } from './security-questions';
import type { RoleGrant } from '$lib/auth/role-grants';

/** Saves that add no volunteer role never call it; the A1-7 cases pass their own. */
const noCheck = { verifyVolunteerRoles: async () => {} };

type FakeUserDoc = CouchUserDoc & { password?: string; derived_key?: string };

const key = (name: string) => `org.couchdb.user:${encodeURIComponent(name)}`;
const EMAIL = 'vol@example.com';
const PASSWORD = 'Temp-Pass-123!';

const grant = (role = 'kitchen_staff', over: Partial<RoleGrant> = {}): RoleGrant => ({
	shelter_code: 'SH001',
	role,
	expires_at: '2026-10-31T16:59:59.999Z',
	granted_by: 'staff03',
	granted_at: '2026-10-28T01:30:00.000Z',
	...over
});

const input = (g: RoleGrant | RoleGrant[] = grant(), over: Record<string, unknown> = {}) => ({
	name: EMAIL,
	password: PASSWORD,
	display_name: 'สมชาย ใจดี',
	organization: null,
	phone: null,
	volunteer_id: 'volunteer:V1',
	linked_user_name: null,
	grants: Array.isArray(g) ? g : [g],
	...over
});

describe('coordinator role grants on _users (#955)', () => {
	let db: Record<string, FakeUserDoc>;
	/** Docs written outside `_users`: the shelter audits, as `[database, doc]`. */
	let written: [string, Record<string, unknown>][];

	const audits = () =>
		written.map(([database, doc]) => ({
			db: database,
			reason: doc.reason,
			target: doc.target_id,
			context: doc.context
		}));

	function seed(name: string, doc: Partial<FakeUserDoc>) {
		db[key(name)] = {
			_id: key(name),
			_rev: '1-a',
			name,
			type: 'user',
			roles: [],
			personnel_type: 'volunteer',
			volunteer_id: 'volunteer:V1',
			active: true,
			password_scheme: 'pbkdf2',
			derived_key: 'keep-me',
			salt: 'keep-salt',
			...doc
		} as FakeUserDoc;
	}

	beforeEach(() => {
		db = {};
		written = [];
		vi.spyOn(couchAdmin, 'bootstrapAdminName').mockReturnValue('admin');
		vi.spyOn(couchAdmin, 'adminRaw').mockImplementation(async (path, method = 'GET', body) => {
			const clean = path.split('?')[0];
			if (!clean.startsWith('/_users/')) {
				written.push([clean.split('/')[1], body as Record<string, unknown>]);
				return { status: 201, data: { ok: true } };
			}
			if (method === 'GET' && clean === '/_users/_all_docs') {
				return {
					status: 200,
					data: { rows: Object.values(db).map((doc) => ({ id: doc._id, doc })) }
				};
			}
			if (method === 'POST' && clean === '/_users/_find') {
				// Mirror `selector._id.$in` and `fields`: only the asked-for fields come back.
				const { selector, fields } = body as {
					selector: { _id: { $in: string[] } };
					fields: string[];
				};
				const stored = (k: string) => db[`org.couchdb.user:${encodeURIComponent(k.slice(17))}`];
				return {
					status: 200,
					data: {
						docs: selector._id.$in.flatMap((k) =>
							stored(k)
								? [
										{
											...Object.fromEntries(
												fields.map((f) => [f, stored(k)[f as keyof FakeUserDoc]])
											),
											// Couch answers the raw id, not the path-encoded key the fake stores.
											_id: k
										}
									]
								: []
						)
					}
				};
			}
			if (method === 'POST' && clean === '/_users/_all_docs') {
				// Keys are raw ids (`org.couchdb.user:a@b`); the fake stores them path-encoded.
				const keys = (body as { keys: string[] }).keys;
				const stored = (k: string) => db[`org.couchdb.user:${encodeURIComponent(k.slice(17))}`];
				return {
					status: 200,
					data: {
						rows: keys.map((k) =>
							stored(k) ? { key: k, doc: stored(k) } : { key: k, error: 'not_found' }
						)
					}
				};
			}
			const id = clean.slice('/_users/'.length);
			if (method === 'GET') {
				return db[id]
					? { status: 200, data: { ...db[id] } }
					: { status: 404, data: { error: 'not_found', reason: 'missing' } };
			}
			if (method === 'PUT') {
				const doc = (body ?? {}) as FakeUserDoc;
				if (db[id] && !doc._rev) return { status: 409, data: { error: 'conflict' } };
				db[id] = { ...doc, _id: id, _rev: '2-b' };
				return { status: 201, data: { ok: true } };
			}
			if (method === 'DELETE') {
				delete db[id];
				return { status: 200, data: { ok: true } };
			}
			return { status: 200, data: { ok: true } };
		});
	});

	it('creates the account with compound roles, the grant and a forced password change', async () => {
		await expect(grantCoordinatorRoles(input())).resolves.toEqual({
			created: true,
			unchanged: false,
			name: EMAIL
		});
		const doc = db[key(EMAIL)];
		expect(doc.roles).toEqual(['shelter:SH001', 'SH001:kitchen_staff']);
		expect(doc.role_grants).toEqual([grant()]);
		expect(doc.personnel_type).toBe('volunteer');
		expect(doc.volunteer_id).toBe('volunteer:V1');
		expect(doc.must_change_password).toBe(true);
		expect(audits()).toEqual([
			{
				db: 'shelter_sh001',
				reason: 'role_grant.issued',
				target: `org.couchdb.user:${EMAIL}`,
				context: { role: 'kitchen_staff', expires_at: grant().expires_at, actor: 'staff03' }
			}
		]);
	});

	it('replaces the coordinator role with the newly picked one, without touching the password (#1044)', async () => {
		seed(EMAIL, { roles: ['shelter:SH001', 'SH001:kitchen_staff'], role_grants: [grant()] });
		const next = grant('warehouse_staff');
		await expect(
			grantCoordinatorRoles(input(next, { password: 'Other-Pass-999!' }))
		).resolves.toEqual({
			created: false,
			unchanged: false,
			name: EMAIL
		});
		const doc = db[key(EMAIL)];
		expect(doc.roles).toEqual(['shelter:SH001', 'SH001:warehouse_staff']);
		expect(doc.role_grants).toEqual([next]);
		expect(doc.derived_key).toBe('keep-me');
		expect(doc.password).toBeUndefined();
		expect(audits()).toMatchObject([
			{ reason: 'role_grant.revoked', context: { role: 'kitchen_staff', actor: 'staff03' } },
			{ reason: 'role_grant.issued', context: { role: 'warehouse_staff', actor: 'staff03' } }
		]);
	});

	it('replaces every older coordinator grant of this shelter at once', async () => {
		seed(EMAIL, {
			roles: ['shelter:SH001', 'SH001:kitchen_staff', 'SH001:facility_staff'],
			role_grants: [grant(), grant('facility_staff')]
		});
		await grantCoordinatorRoles(input(grant('warehouse_staff')));
		expect(db[key(EMAIL)].roles).toEqual(['shelter:SH001', 'SH001:warehouse_staff']);
		expect(db[key(EMAIL)].role_grants).toEqual([grant('warehouse_staff')]);
	});

	it('replaces a grant another coordinator issued (draft CR #1046 FR-17)', async () => {
		seed(EMAIL, {
			roles: ['shelter:SH001', 'SH001:kitchen_staff'],
			role_grants: [grant('kitchen_staff', { granted_by: 'coord-other' })]
		});
		await grantCoordinatorRoles(input(grant('warehouse_staff')));
		expect(db[key(EMAIL)].roles).toEqual(['shelter:SH001', 'SH001:warehouse_staff']);
	});

	it('replaces the grant beside a role a manager gave, which stays (CR-221 A1-2)', async () => {
		seed(EMAIL, {
			roles: ['shelter:SH001', 'SH001:registration_staff', 'SH001:kitchen_staff'],
			role_grants: [grant()]
		});
		await grantCoordinatorRoles(input(grant('warehouse_staff')));
		expect(db[key(EMAIL)].roles).toEqual([
			'shelter:SH001',
			'SH001:registration_staff',
			'SH001:warehouse_staff'
		]);
		expect(db[key(EMAIL)].role_grants).toEqual([grant('warehouse_staff')]);
		expect(audits()).toMatchObject([
			{ reason: 'role_grant.revoked', context: { role: 'kitchen_staff' } },
			{ reason: 'role_grant.issued', context: { role: 'warehouse_staff' } }
		]);
	});

	it('grants beside the permanent roles of an account with no grant here (CR-221 A1-2)', async () => {
		seed(EMAIL, { roles: ['shelter:SH001', 'SH001:kitchen_staff'] });
		await grantCoordinatorRoles(input(grant('warehouse_staff')));
		expect(db[key(EMAIL)].roles).toEqual([
			'shelter:SH001',
			'SH001:kitchen_staff',
			'SH001:warehouse_staff'
		]);
		expect(db[key(EMAIL)].role_grants).toEqual([grant('warehouse_staff')]);
		expect(audits()).toMatchObject([
			{ reason: 'role_grant.issued', context: { role: 'warehouse_staff' } }
		]);
	});

	it('keeps the verification a grant was issued under when an edit carries none (FR-3)', async () => {
		const verified_by = {
			shelter_code: 'SH001',
			volunteer_id: 'volunteer:V1',
			reviewed_by: 'sm01'
		};
		seed(EMAIL, {
			roles: ['shelter:SH001', 'SH001:kitchen_staff'],
			role_grants: [grant('kitchen_staff', { verified_by })]
		});
		await grantCoordinatorRoles(
			input(grant('kitchen_staff', { expires_at: '2026-11-03T16:59:59.999Z' }))
		);
		expect(db[key(EMAIL)].role_grants?.[0].verified_by).toEqual(verified_by);
		await grantCoordinatorRoles(input(grant('warehouse_staff')));
		expect(db[key(EMAIL)].role_grants?.[0]).toMatchObject({ role: 'warehouse_staff', verified_by });
	});

	it('renews an existing grant instead of duplicating it', async () => {
		seed(EMAIL, { roles: ['shelter:SH001', 'SH001:kitchen_staff'], role_grants: [grant()] });
		const renewed = grant('kitchen_staff', { expires_at: '2026-11-03T16:59:59.999Z' });
		await grantCoordinatorRoles(input(renewed));
		expect(db[key(EMAIL)].role_grants).toEqual([renewed]);
		expect(db[key(EMAIL)].roles).toEqual(['shelter:SH001', 'SH001:kitchen_staff']);
		expect(audits()).toMatchObject([
			{
				reason: 'role_grant.renewed',
				context: { expires_at: renewed.expires_at, previous_expires_at: grant().expires_at }
			}
		]);
	});

	describe('several roles at once (#1755)', () => {
		const LATER = '2026-11-03T16:59:59.999Z';
		const reasons = () => audits().map((a) => [a.reason, (a.context as { role: string }).role]);
		const userWrites = () =>
			vi
				.mocked(couchAdmin.adminRaw)
				.mock.calls.filter(([path, method]) => path.startsWith('/_users/') && method === 'PUT');

		// `restoreMocks` is off: the spy keeps the calls of earlier tests.
		beforeEach(() => void vi.mocked(couchAdmin.adminRaw).mockClear());

		it('creates the account with every role, one grant and one audit each', async () => {
			await grantCoordinatorRoles(input([grant(), grant('pr_staff')]));
			const doc = db[key(EMAIL)];
			expect(doc.roles).toEqual(['shelter:SH001', 'SH001:kitchen_staff', 'SH001:pr_staff']);
			expect(doc.role_grants).toEqual([grant(), grant('pr_staff')]);
			expect(reasons()).toEqual([
				['role_grant.issued', 'kitchen_staff'],
				['role_grant.issued', 'pr_staff']
			]);
		});

		it('adds one, drops one and keeps one in a single write, auditing only what changed', async () => {
			const elsewhere = grant('kitchen_staff', { shelter_code: 'SH002' });
			seed(EMAIL, {
				roles: [
					'shelter:SH001',
					'SH001:registration_staff',
					'SH001:kitchen_staff',
					'SH001:facility_staff',
					'shelter:SH002',
					'SH002:kitchen_staff'
				],
				role_grants: [
					grant('kitchen_staff', { granted_by: 'other-coord' }),
					grant('facility_staff'),
					elsewhere
				]
			});
			await grantCoordinatorRoles(input([grant(), grant('pr_staff')]));
			const doc = db[key(EMAIL)];
			expect([...doc.roles].sort()).toEqual(
				[
					'shelter:SH001',
					'SH001:registration_staff',
					'SH001:kitchen_staff',
					'SH001:pr_staff',
					'shelter:SH002',
					'SH002:kitchen_staff'
				].sort()
			);
			expect(doc.role_grants).toEqual([
				elsewhere,
				grant('kitchen_staff', { granted_by: 'other-coord' }),
				grant('pr_staff')
			]);
			expect(userWrites()).toHaveLength(1);
			// kitchen_staff keeps its expiry, so nothing is written about it.
			expect(reasons()).toEqual([
				['role_grant.revoked', 'facility_staff'],
				['role_grant.issued', 'pr_staff']
			]);
		});

		it('gives every ticked role the chosen expiry', async () => {
			seed(EMAIL, {
				roles: ['shelter:SH001', 'SH001:kitchen_staff', 'SH001:pr_staff'],
				role_grants: [grant(), grant('pr_staff', { expires_at: '2026-11-05T16:59:59.999Z' })]
			});
			await grantCoordinatorRoles(
				input([
					grant('kitchen_staff', { expires_at: LATER }),
					grant('pr_staff', { expires_at: LATER })
				])
			);
			expect(db[key(EMAIL)].role_grants?.map((g) => g.expires_at)).toEqual([LATER, LATER]);
			expect(reasons()).toEqual([
				['role_grant.renewed', 'kitchen_staff'],
				['role_grant.shortened', 'pr_staff']
			]);
		});

		it('writes nothing when the set and its expiry are what the account already holds', async () => {
			seed(EMAIL, { roles: ['shelter:SH001', 'SH001:kitchen_staff'], role_grants: [grant()] });
			await expect(grantCoordinatorRoles(input(grant()))).resolves.toMatchObject({
				unchanged: true
			});
			expect(userWrites()).toEqual([]);
			expect(written).toEqual([]);
		});

		it('refuses the whole set when one role is a manager role, and writes nothing', async () => {
			seed(EMAIL, { roles: ['shelter:SH001', 'SH001:kitchen_staff'] });
			await expect(
				grantCoordinatorRoles(input([grant('pr_staff'), grant()]))
			).rejects.toMatchObject({ code: 'FORBIDDEN' });
			expect(userWrites()).toEqual([]);
			expect(written).toEqual([]);
		});

		it('takes several back in one write; the shelter scope goes with the last role', async () => {
			seed(EMAIL, {
				roles: ['shelter:SH001', 'SH001:kitchen_staff', 'SH001:pr_staff'],
				role_grants: [grant(), grant('pr_staff')]
			});
			const target = { name: EMAIL, volunteer_id: 'volunteer:V1', shelter_code: 'SH001' };
			await revokeCoordinatorGrants({
				...target,
				roles: ['kitchen_staff', 'pr_staff'],
				actor: 'staff03'
			});
			expect(db[key(EMAIL)]).toMatchObject({ roles: [], role_grants: [] });
			expect(userWrites()).toHaveLength(1);
			expect(reasons()).toEqual([
				['role_grant.revoked', 'kitchen_staff'],
				['role_grant.revoked', 'pr_staff']
			]);
		});

		it('takes nothing back when one of the roles has no grant', async () => {
			seed(EMAIL, {
				roles: ['shelter:SH001', 'SH001:kitchen_staff', 'SH001:pr_staff'],
				role_grants: [grant()]
			});
			await expect(
				revokeCoordinatorGrants({
					name: EMAIL,
					volunteer_id: 'volunteer:V1',
					shelter_code: 'SH001',
					roles: ['kitchen_staff', 'pr_staff'],
					actor: 'staff03'
				})
			).rejects.toMatchObject({ code: 'FORBIDDEN' });
			expect(userWrites()).toEqual([]);
		});
	});

	describe('another coordinator and a grant that is not theirs', () => {
		const mine = (over: Partial<RoleGrant> = {}) => grant('kitchen_staff', over);

		it('renews it but keeps the issuer, and audits the caller as the renewer', async () => {
			const theirs = mine({ granted_by: 'other-coord', granted_at: '2026-10-27T02:00:00.000Z' });
			seed(EMAIL, { roles: ['shelter:SH001', 'SH001:kitchen_staff'], role_grants: [theirs] });
			const renewed = mine({ expires_at: '2026-11-03T16:59:59.999Z' });
			await grantCoordinatorRoles(input(renewed));
			expect(db[key(EMAIL)].role_grants).toEqual([
				{ ...renewed, granted_by: 'other-coord', granted_at: theirs.granted_at }
			]);
			expect(audits()[0]).toMatchObject({
				reason: 'role_grant.renewed',
				context: { actor: 'staff03', granted_by: 'other-coord' }
			});
		});

		it('lets the renewer revoke the grant they renewed, auditing the original issuer', async () => {
			seed(EMAIL, {
				roles: ['shelter:SH001', 'SH001:kitchen_staff'],
				role_grants: [mine({ granted_by: 'other-coord' })]
			});
			await grantCoordinatorRoles(input(mine({ expires_at: '2026-11-03T16:59:59.999Z' })));
			written.length = 0;
			await revokeCoordinatorGrants({
				name: EMAIL,
				volunteer_id: 'volunteer:V1',
				shelter_code: 'SH001',
				roles: ['kitchen_staff'],
				actor: 'staff03'
			});
			expect(db[key(EMAIL)].roles).not.toContain('SH001:kitchen_staff');
			expect(audits()).toMatchObject([
				{
					reason: 'role_grant.revoked',
					context: { actor: 'staff03', granted_by: 'other-coord', role: 'kitchen_staff' }
				}
			]);
		});

		it('revokes a grant another coordinator issued (FR-17)', async () => {
			seed(EMAIL, {
				roles: ['shelter:SH001', 'SH001:kitchen_staff'],
				role_grants: [mine({ granted_by: 'other-coord' })]
			});
			await revokeCoordinatorGrants({
				name: EMAIL,
				volunteer_id: 'volunteer:V1',
				shelter_code: 'SH001',
				roles: ['kitchen_staff'],
				actor: 'staff03'
			});
			expect(db[key(EMAIL)].roles).toEqual([]);
			expect(db[key(EMAIL)].role_grants).toEqual([]);
			expect(audits()).toMatchObject([
				{
					reason: 'role_grant.revoked',
					context: { actor: 'staff03', granted_by: 'other-coord' }
				}
			]);
		});

		it('still refuses a revoke of a role a manager gave (403, no write)', async () => {
			seed(EMAIL, { roles: ['shelter:SH001', 'SH001:kitchen_staff'] });
			await expect(
				revokeCoordinatorGrants({
					name: EMAIL,
					volunteer_id: 'volunteer:V1',
					shelter_code: 'SH001',
					roles: ['kitchen_staff'],
					actor: 'staff03'
				})
			).rejects.toMatchObject({ code: 'FORBIDDEN' });
			expect(db[key(EMAIL)].roles).toContain('SH001:kitchen_staff');
			expect(written).toEqual([]);
		});

		it('shortens it, keeping the issuer, with a shortened audit naming both (FR-17, FR-19)', async () => {
			const theirs = mine({ granted_by: 'other-coord', expires_at: '2026-11-03T16:59:59.999Z' });
			seed(EMAIL, { roles: ['shelter:SH001', 'SH001:kitchen_staff'], role_grants: [theirs] });
			const shorter = mine({ expires_at: '2026-10-30T16:59:59.999Z' });
			await grantCoordinatorRoles(input(shorter));
			expect(db[key(EMAIL)].role_grants).toEqual([
				{ ...shorter, granted_by: 'other-coord', granted_at: theirs.granted_at }
			]);
			expect(audits()).toMatchObject([
				{
					reason: 'role_grant.shortened',
					context: {
						actor: 'staff03',
						granted_by: 'other-coord',
						expires_at: shorter.expires_at,
						previous_expires_at: theirs.expires_at
					}
				}
			]);
		});

		it('audits the original issuer of a grant it replaces with another role (W1)', async () => {
			seed(EMAIL, {
				roles: ['shelter:SH001', 'SH001:kitchen_staff'],
				role_grants: [mine({ granted_by: 'other-coord' })]
			});
			await grantCoordinatorRoles(input(grant('warehouse_staff')));
			expect(audits()).toMatchObject([
				{
					reason: 'role_grant.revoked',
					context: { role: 'kitchen_staff', actor: 'staff03', granted_by: 'other-coord' }
				},
				{ reason: 'role_grant.issued', context: { role: 'warehouse_staff', actor: 'staff03' } }
			]);
		});

		it('lets the issuer shorten their own grant, with a shortened audit', async () => {
			const own = mine({ expires_at: '2026-11-03T16:59:59.999Z' });
			seed(EMAIL, { roles: ['shelter:SH001', 'SH001:kitchen_staff'], role_grants: [own] });
			const shorter = mine({ expires_at: '2026-10-30T16:59:59.999Z' });
			await grantCoordinatorRoles(input(shorter));
			expect(db[key(EMAIL)].role_grants).toEqual([shorter]);
			expect(audits()).toMatchObject([
				{
					reason: 'role_grant.shortened',
					context: { expires_at: shorter.expires_at, previous_expires_at: own.expires_at }
				}
			]);
		});
	});

	it('finds a legacy mixed-case account by any casing and keeps its stored name', async () => {
		const LEGACY = 'Vol@Example.com';
		seed(LEGACY, { roles: [], role_grants: [] });
		await expect(grantCoordinatorRoles(input())).resolves.toMatchObject({
			created: false,
			name: LEGACY
		});
		expect(db[key(LEGACY)].roles).toEqual(['shelter:SH001', 'SH001:kitchen_staff']);
		expect(db[key(EMAIL)]).toBeUndefined();
		await revokeCoordinatorGrants({
			name: EMAIL,
			volunteer_id: 'volunteer:V1',
			shelter_code: 'SH001',
			roles: ['kitchen_staff'],
			actor: 'staff03'
		});
		expect(db[key(LEGACY)].roles).not.toContain('SH001:kitchen_staff');
		expect(db[key(EMAIL)]).toBeUndefined();
	});

	it('re-grants an account whose roles were revoked by the worker', async () => {
		seed(EMAIL, { roles: [], role_grants: [] });
		await grantCoordinatorRoles(input());
		expect(db[key(EMAIL)].roles).toEqual(['shelter:SH001', 'SH001:kitchen_staff']);
		expect(db[key(EMAIL)].shelter_id).toBe('SH001');
	});

	it('refuses (403, no write) when a manager already gave the same role (CR-221 A1-2)', async () => {
		seed(EMAIL, { roles: ['shelter:SH001', 'SH001:kitchen_staff', 'SH001:registration_staff'] });
		const before = JSON.stringify(db);
		await expect(grantCoordinatorRoles(input())).rejects.toMatchObject({
			code: 'FORBIDDEN',
			message: 'ตำแหน่งนี้ผู้จัดการศูนย์ให้ไว้แล้ว'
		});
		expect(JSON.stringify(db)).toBe(before);
		expect(written).toEqual([]);
	});

	it('still grants when a manager gave a role in another shelter only', async () => {
		seed(EMAIL, { roles: ['shelter:SH002', 'SH002:registration_staff'] });
		await grantCoordinatorRoles(input());
		expect(db[key(EMAIL)].roles).toEqual([
			'shelter:SH002',
			'SH002:registration_staff',
			'shelter:SH001',
			'SH001:kitchen_staff'
		]);
	});

	it('keeps other shelters roles and grants', async () => {
		const other = grant('kitchen_staff', { shelter_code: 'SH002' });
		seed(EMAIL, { roles: ['shelter:SH002', 'SH002:kitchen_staff'], role_grants: [other] });
		await grantCoordinatorRoles(input());
		const doc = db[key(EMAIL)];
		expect(doc.roles).toEqual([
			'shelter:SH002',
			'SH002:kitchen_staff',
			'shelter:SH001',
			'SH001:kitchen_staff'
		]);
		expect(doc.role_grants).toEqual([other, grant()]);
	});

	// FR-7: an existing account must pass every rule, else 403 and no write of any kind.
	it.each([
		['a staff account', { personnel_type: 'staff' as const }],
		['another volunteer profile', { volunteer_id: 'volunteer:OTHER' }],
		['a deactivated account', { active: false }],
		['a system admin', { roles: ['system_admin'] }],
		['a shelter manager here', { roles: ['shelter:SH001', 'SH001:shelter_manager'] }],
		['a shelter manager elsewhere', { roles: ['shelter:SH002', 'SH002:shelter_manager'] }],
		['a legacy flat shelter manager', { roles: ['shelter:SH002', 'shelter_manager'] }],
		['a coordinator here', { roles: ['shelter:SH001', 'SH001:volunteer_coordinator'] }],
		['a coordinator elsewhere', { roles: ['shelter:SH002', 'SH002:volunteer_coordinator'] }],
		['the caller itself', { name: 'staff03' }]
	])('refuses to extend %s (403, no write)', async (_label, over) => {
		const name = (over as { name?: string }).name ?? EMAIL;
		seed(name, over);
		const before = JSON.stringify(db);
		await expect(grantCoordinatorRoles(input(grant(), { name }))).rejects.toMatchObject({
			code: 'FORBIDDEN'
		});
		expect(JSON.stringify(db)).toBe(before);
		expect(written).toEqual([]);
	});

	it('refuses a volunteer who already has a different account', async () => {
		seed('first@example.com', { roles: ['shelter:SH001', 'SH001:kitchen_staff'] });
		await expect(grantCoordinatorRoles(input())).rejects.toMatchObject({ code: 'CONFLICT' });
		expect(db[key(EMAIL)]).toBeUndefined();
	});

	it('refuses when the profile is linked to another existing account', async () => {
		seed('linked@example.com', { volunteer_id: 'volunteer:V1', roles: [] });
		await expect(
			grantCoordinatorRoles(input(grant(), { linked_user_name: 'linked@example.com' }))
		).rejects.toMatchObject({ code: 'CONFLICT' });
	});

	it('answers CONFLICT, not a 500, when the account changed between read and write', async () => {
		seed(EMAIL, { roles: ['shelter:SH001', 'SH001:kitchen_staff'], role_grants: [grant()] });
		const put = vi.mocked(couchAdmin.adminRaw);
		const impl = put.getMockImplementation()!;
		put.mockImplementation(async (path, method, body) =>
			method === 'PUT' && String(path).startsWith('/_users/')
				? { status: 409, data: { error: 'conflict' } }
				: impl(path, method, body)
		);
		await expect(
			grantCoordinatorRoles(
				input(grant('kitchen_staff', { expires_at: '2026-11-01T16:59:59.999Z' }))
			)
		).rejects.toMatchObject({ code: 'CONFLICT' });
		await expect(
			revokeCoordinatorGrants({
				name: EMAIL,
				volunteer_id: 'volunteer:V1',
				shelter_code: 'SH001',
				roles: ['kitchen_staff'],
				actor: 'staff03'
			})
		).rejects.toMatchObject({ code: 'CONFLICT' });
		expect(written).toEqual([]);
	});

	it('never grants a role outside the coordinator list', async () => {
		await expect(grantCoordinatorRoles(input(grant('kiosk_staff')))).rejects.toMatchObject({
			code: 'FORBIDDEN'
		});
		expect(db[key(EMAIL)]).toBeUndefined();
	});

	describe('a manager saving the user', () => {
		const sm = {
			name: 'sm01',
			roles: ['shelter:SH001', 'SH001:shelter_manager'],
			isSA: false,
			shelterCode: 'SH001'
		};
		const sa = { name: 'sa01', roles: ['system_admin'], isSA: true, shelterCode: null };
		const granted = ['shelter:SH001', 'SH001:kitchen_staff', 'SH001:facility_staff'];

		beforeEach(() =>
			seed(EMAIL, { roles: granted, role_grants: [grant(), grant('facility_staff')] })
		);

		it('keeps the expiry when the role stays', async () => {
			await updateUser(EMAIL, { roles: granted, display_name: 'ใหม่' }, sm, noCheck);
			expect(db[key(EMAIL)].role_grants).toEqual([grant(), grant('facility_staff')]);
			expect(written).toEqual([]);
		});

		it('drops the grant of a role the manager removes', async () => {
			await updateUser(EMAIL, { roles: ['shelter:SH001', 'SH001:facility_staff'] }, sm, noCheck);
			expect(db[key(EMAIL)].role_grants).toEqual([grant('facility_staff')]);
			expect(audits()).toMatchObject([
				{ reason: 'role_grant.revoked', context: { role: 'kitchen_staff', actor: 'sm01' } }
			]);
		});

		it('leaves no grant behind when the manager removes the user from the shelter', async () => {
			const other = grant('kitchen_staff', { shelter_code: 'SH002' });
			seed(EMAIL, {
				roles: [...granted, 'shelter:SH002', 'SH002:kitchen_staff'],
				role_grants: [grant(), grant('facility_staff'), other]
			});
			await deleteUser(EMAIL, sm, 'ออกจากโครงการ');
			expect(db[key(EMAIL)].roles).toEqual(['shelter:SH002', 'SH002:kitchen_staff']);
			expect(db[key(EMAIL)].role_grants).toEqual([other]);
			expect(audits()).toMatchObject([
				{ reason: 'role_grant.revoked', context: { role: 'kitchen_staff' } },
				{ reason: 'role_grant.revoked', context: { role: 'facility_staff' } }
			]);
		});

		it('gives a role for good when a manager re-adds one whose grant was left stale', async () => {
			seed(EMAIL, { roles: ['shelter:SH001', 'SH001:facility_staff'], role_grants: [grant()] });
			await updateUser(EMAIL, { roles: granted }, sm, noCheck);
			expect(db[key(EMAIL)].roles).toEqual(granted);
			expect(db[key(EMAIL)].role_grants).toEqual([]);
		});

		it('makes a role permanent: grant removed, role kept, audited', async () => {
			await updateUser(
				EMAIL,
				{ roles: granted, permanent_roles: ['SH001:kitchen_staff'] },
				sm,
				noCheck
			);
			expect(db[key(EMAIL)].roles).toEqual(granted);
			expect(db[key(EMAIL)].role_grants).toEqual([grant('facility_staff')]);
			expect(audits()).toEqual([
				{
					db: 'shelter_sh001',
					reason: 'role_grant.made_permanent',
					target: `org.couchdb.user:${EMAIL}`,
					context: { role: 'kitchen_staff', expires_at: grant().expires_at, actor: 'sm01' }
				}
			]);
		});

		it('refuses (403) to close or reopen a volunteer account (FR-23), writing nothing', async () => {
			const before = JSON.stringify(db);
			await expect(updateUser(EMAIL, { active: false }, sm, noCheck)).rejects.toMatchObject({
				code: 'FORBIDDEN',
				message: 'บัญชีอาสาสมัครใช้การถอนสิทธิ์ในศูนย์แทนการปิดบัญชี'
			});
			seed(EMAIL, { roles: granted, role_grants: [grant()], active: false });
			await expect(updateUser(EMAIL, { active: true }, sm, noCheck)).rejects.toMatchObject({
				code: 'FORBIDDEN'
			});
			expect(JSON.stringify(db)).not.toBe(before);
			expect(db[key(EMAIL)].active).toBe(false);
		});

		it('accepts an unchanged `active` on a volunteer account from a manager', async () => {
			await updateUser(EMAIL, { active: true, display_name: 'ใหม่' }, sm, noCheck);
			expect(db[key(EMAIL)].display_name).toBe('ใหม่');
		});

		describe('closing an account takes its shelter roles back (CR A3-7, A3-8)', () => {
			const permanent = 'SH002:medical_staff';

			beforeEach(() =>
				seed(EMAIL, {
					roles: [...granted, 'shelter:SH002', permanent, 'some_other_role'],
					role_grants: [grant(), grant('facility_staff')]
				})
			);

			it('lets a system admin close the account and drops every role and grant of every shelter', async () => {
				await updateUser(EMAIL, { active: false }, sa, noCheck);
				const after = db[key(EMAIL)];
				expect(after.active).toBe(false);
				expect(after.roles).toEqual(['some_other_role']);
				expect(after.role_grants).toEqual([]);
				expect(after.shelter_id).toBeNull();
				// Both shelters stay recorded so the edge replicas learn of the revocation (CR-171).
				expect(after.edge_shelters).toEqual(expect.arrayContaining(['SH001', 'SH002']));
			});

			it('writes one role_grant.revoked audit per role, a permanent one too, with the cause', async () => {
				await updateUser(EMAIL, { active: false }, sa, noCheck);
				const revoked = audits().map((a) => ({
					db: a.db,
					reason: a.reason,
					role: (a.context as { role: string }).role,
					cause: (a.context as { cause?: string }).cause,
					actor: (a.context as { actor: string }).actor
				}));
				expect(revoked).toHaveLength(3);
				expect(revoked).toEqual(
					expect.arrayContaining([
						{
							db: 'shelter_sh001',
							reason: 'role_grant.revoked',
							role: 'kitchen_staff',
							cause: 'account_disabled',
							actor: 'sa01'
						},
						{
							db: 'shelter_sh001',
							reason: 'role_grant.revoked',
							role: 'facility_staff',
							cause: 'account_disabled',
							actor: 'sa01'
						},
						{
							db: 'shelter_sh002',
							reason: 'role_grant.revoked',
							role: 'medical_staff',
							cause: 'account_disabled',
							actor: 'sa01'
						}
					])
				);
			});

			it('drops the roles sent in the same save instead of keeping them', async () => {
				await updateUser(EMAIL, { active: false, roles: granted }, sa, noCheck);
				expect(db[key(EMAIL)].roles).toEqual([]);
			});

			it('does not give the roles back when the account is opened again', async () => {
				await updateUser(EMAIL, { active: false }, sa, noCheck);
				written.length = 0;
				await updateUser(EMAIL, { active: true }, sa, noCheck);
				expect(db[key(EMAIL)].active).toBe(true);
				expect(db[key(EMAIL)].roles).toEqual(['some_other_role']);
				expect(audits()).toEqual([]);
			});

			it('leaves a save of an account that is already closed alone', async () => {
				seed(EMAIL, { roles: granted, role_grants: [grant()], active: false });
				await updateUser(EMAIL, { display_name: 'ใหม่' }, sa, noCheck);
				expect(db[key(EMAIL)].roles).toEqual(granted);
				expect(audits()).toEqual([]);
			});

			it('takes the roles off a closed staff account too, closed by its manager', async () => {
				seed('staff@example.com', { personnel_type: 'staff', roles: granted });
				await updateUser('staff@example.com', { active: false }, sm, noCheck);
				expect(db[key('staff@example.com')].active).toBe(false);
				expect(db[key('staff@example.com')].roles).toEqual([]);
				expect(audits().map((a) => (a.context as { cause?: string; actor: string }).actor)).toEqual(
					['sm01', 'sm01']
				);
			});

			it('takes only its own shelter off when a manager closes a staff account', async () => {
				const other = ['shelter:SH002', 'SH002:medical_staff'];
				const otherGrant = grant('medical_staff', { shelter_code: 'SH002' });
				seed('staff@example.com', {
					personnel_type: 'staff',
					roles: [...granted, ...other, 'some_other_role'],
					role_grants: [grant(), otherGrant]
				});
				await updateUser('staff@example.com', { active: false }, sm, noCheck);
				const after = db[key('staff@example.com')];
				expect(after.active).toBe(false);
				expect(after.roles).toEqual([...other, 'some_other_role']);
				expect(after.role_grants).toEqual([otherGrant]);
				expect(after.shelter_id).toBe('SH002');
				expect(after.edge_shelters).toEqual(expect.arrayContaining(['SH001', 'SH002']));
				expect(audits().map((a) => a.db)).toEqual(['shelter_sh001', 'shelter_sh001']);
			});

			it('does not let a manager change other shelters through the roles of a closing save', async () => {
				const other = ['shelter:SH002', 'SH002:medical_staff'];
				seed('staff@example.com', { personnel_type: 'staff', roles: [...granted, ...other] });
				await updateUser('staff@example.com', { active: false, roles: granted }, sm, noCheck);
				expect(db[key('staff@example.com')].roles).toEqual(other);
			});

			it('lets a system admin clear a closed account by reopening and closing it (A3-10)', async () => {
				seed('staff@example.com', {
					personnel_type: 'staff',
					active: false,
					roles: [...granted, 'shelter:SH002', permanent],
					role_grants: [grant()]
				});
				await updateUser('staff@example.com', { active: true }, sa, noCheck);
				await updateUser('staff@example.com', { active: false }, sa, noCheck);
				const after = db[key('staff@example.com')];
				expect(after.active).toBe(false);
				expect(after.roles).toEqual([]);
				expect(after.role_grants).toEqual([]);
				expect(audits().map((a) => a.db)).toEqual(
					expect.arrayContaining(['shelter_sh001', 'shelter_sh002'])
				);
			});

			describe('a closed account cannot sign in (CR-221 A3-7)', () => {
				const STAFF = 'staff@example.com';
				const question = {
					question_id: 'high_school',
					...hashSecurityAnswer('โรงเรียน'),
					set_at: '2026-12-01T00:00:00.000Z'
				};
				const seedStaff = (doc: Partial<FakeUserDoc> = {}) =>
					seed(STAFF, {
						personnel_type: 'staff',
						roles: [...granted, 'shelter:SH002', permanent],
						security_question: question,
						...doc
					});

				it('replaces the password, keeping no old hash or salt, whoever closes it', async () => {
					const passwords = [];
					for (const caller of [sm, sa]) {
						seedStaff();
						await updateUser(STAFF, { active: false }, caller, noCheck);
						const after = db[key(STAFF)];
						expect(after.password).toMatch(/^[0-9a-f]{64}$/);
						expect(after).not.toHaveProperty('salt');
						passwords.push(after.password);
					}
					expect(passwords[0]).not.toBe(passwords[1]);
				});

				it('wins over a password sent in the same save', async () => {
					seedStaff();
					await updateUser(STAFF, { active: false, password: 'Known-Pass-123!' }, sa, noCheck);
					expect(db[key(STAFF)].password).toMatch(/^[0-9a-f]{64}$/);
				});

				it('does not touch the password of a save that closes nothing', async () => {
					seedStaff();
					await updateUser(STAFF, { active: true, display_name: 'ใหม่' }, sa, noCheck);
					expect(db[key(STAFF)]).toMatchObject({ salt: 'keep-salt', derived_key: 'keep-me' });
					expect(db[key(STAFF)]).not.toHaveProperty('password');
				});

				it('locks an account created closed', async () => {
					await createUser({
						name: STAFF,
						password: 'Known-Pass-123!',
						display_name: 'เจ้าหน้าที่',
						roles: [],
						active: false
					});
					expect(db[key(STAFF)].password).toMatch(/^[0-9a-f]{64}$/);
				});

				it('refuses every way to set a new password while closed, writing nothing', async () => {
					seedStaff({ active: false });
					const before = JSON.stringify(db);
					const attempts = [
						updateUser(STAFF, { password: 'Known-Pass-123!' }, sa, noCheck),
						resetUserPasswordByAdmin(STAFF, sa),
						verifySecurityQuestionAndResetPassword(
							STAFF,
							question.question_id,
							'โรงเรียน',
							'Known-Pass-123!'
						),
						setupSecurityQuestionAndResetPassword({
							username: STAFF,
							new_password: 'Known-Pass-123!',
							question_id: question.question_id,
							raw_answer: 'โรงเรียน'
						})
					];
					for (const attempt of attempts) {
						await expect(attempt).rejects.toMatchObject({ code: 'VALIDATION' });
					}
					expect(JSON.stringify(db)).toBe(before);
				});

				it('answers the public forgot-password question like an account that does not exist', async () => {
					seedStaff({ active: false });
					expect(await getSecurityQuestionChallenge(STAFF)).toEqual(
						await getSecurityQuestionChallenge('nobody@example.com')
					);
				});

				it('lets the password be set again once the account is open', async () => {
					seedStaff({ active: false });
					await updateUser(STAFF, { active: true }, sa, noCheck);
					await verifySecurityQuestionAndResetPassword(
						STAFF,
						question.question_id,
						'โรงเรียน',
						'Known-Pass-123!'
					);
					expect(db[key(STAFF)].password).toBe('Known-Pass-123!');

					seedStaff({ active: false });
					await updateUser(STAFF, { active: true, password: 'Known-Pass-123!' }, sa, noCheck);
					expect(db[key(STAFF)]).toMatchObject({ active: true, password: 'Known-Pass-123!' });
				});

				it('refuses to close the last system admin who can sign in', async () => {
					seed('sa01', { personnel_type: 'staff', roles: ['system_admin'] });
					seed('sa02', { personnel_type: 'staff', roles: ['system_admin'], active: false });
					await expect(updateUser('sa01', { active: false }, sa, noCheck)).rejects.toMatchObject({
						code: 'FORBIDDEN'
					});
					expect(db[key('sa01')].active).toBe(true);
					seed('sa02', { personnel_type: 'staff', roles: ['system_admin'] });
					await updateUser('sa01', { active: false }, sa, noCheck);
					expect(db[key('sa01')].active).toBe(false);
				});
			});

			it('keeps a role that is not a shelter capability on a closed account', async () => {
				seed('staff@example.com', { personnel_type: 'staff', roles: [...granted, 'SH001:other'] });
				await updateUser('staff@example.com', { active: false }, sa, noCheck);
				expect(db[key('staff@example.com')].roles).toEqual(['SH001:other']);
			});
		});

		it('leaves a staff account to its manager as before', async () => {
			seed('staff@example.com', { personnel_type: 'staff', roles: granted });
			await updateUser('staff@example.com', { active: false }, sm, noCheck);
			expect(db[key('staff@example.com')].active).toBe(false);
		});

		it('a system admin may make a role permanent too', async () => {
			await updateUser(EMAIL, { permanent_roles: ['SH001:facility_staff'] }, sa, noCheck);
			expect(db[key(EMAIL)].role_grants).toEqual([grant()]);
		});

		describe('giving a volunteer a new role for good (CR-221 A1-7, A1-8)', () => {
			const verify = vi.fn(async () => {});

			beforeEach(() => verify.mockReset());

			it('checks the identity in the shelter of the new role, then audits it', async () => {
				await updateUser(EMAIL, { roles: [...granted, 'SH001:medical_staff'] }, sm, {
					verifyVolunteerRoles: verify
				});
				expect(verify).toHaveBeenCalledWith(['SH001'], 'volunteer:V1');
				expect(db[key(EMAIL)].roles).toContain('SH001:medical_staff');
				expect(audits()).toEqual([
					{
						db: 'shelter_sh001',
						reason: 'role_grant.permanent_issued',
						target: `org.couchdb.user:${EMAIL}`,
						context: { role: 'medical_staff', expires_at: null, actor: 'sm01' }
					}
				]);
			});

			it('writes nothing when the check refuses', async () => {
				verify.mockRejectedValueOnce(
					new couchAdmin.ServiceError('VALIDATION', 'อาสาสมัครต้องยืนยันตัวตนก่อนจึงจะออกสิทธิ์ได้')
				);
				const before = JSON.stringify(db);
				await expect(
					updateUser(EMAIL, { roles: [...granted, 'SH001:medical_staff'] }, sm, {
						verifyVolunteerRoles: verify
					})
				).rejects.toMatchObject({ code: 'VALIDATION' });
				expect(JSON.stringify(db)).toBe(before);
				expect(written).toEqual([]);
			});

			it.each([
				['keeps the roles', { roles: granted, display_name: 'ใหม่' }],
				['removes a role', { roles: ['shelter:SH001', 'SH001:facility_staff'] }],
				['edits another field', { display_name: 'ใหม่' }],
				['makes a grant permanent', { roles: granted, permanent_roles: ['SH001:kitchen_staff'] }]
			])('neither checks nor audits an issue when the save %s', async (_what, change) => {
				await updateUser(EMAIL, change, sm, { verifyVolunteerRoles: verify });
				expect(verify).not.toHaveBeenCalled();
				expect(audits().map((a) => a.reason)).not.toContain('role_grant.permanent_issued');
			});

			it('leaves a staff account alone', async () => {
				seed('staff@example.com', { personnel_type: 'staff', roles: granted });
				await updateUser('staff@example.com', { roles: [...granted, 'SH001:medical_staff'] }, sm, {
					verifyVolunteerRoles: verify
				});
				expect(verify).not.toHaveBeenCalled();
				expect(written).toEqual([]);
			});

			it('checks every shelter a system admin adds a role in', async () => {
				await updateUser(
					EMAIL,
					{ roles: [...granted, 'shelter:SH002', 'SH002:kitchen_staff'] },
					sa,
					{ verifyVolunteerRoles: verify }
				);
				expect(verify).toHaveBeenCalledWith(['SH002'], 'volunteer:V1');
				expect(audits()).toMatchObject([
					{
						db: 'shelter_sh002',
						reason: 'role_grant.permanent_issued',
						context: { role: 'kitchen_staff', actor: 'sa01' }
					}
				]);
			});

			it('audits each role of a new volunteer account a manager creates', async () => {
				await createOrMergeUser(
					{
						name: 'new@example.com',
						password: PASSWORD,
						display_name: 'ใหม่',
						roles: ['shelter:SH001', 'SH001:kitchen_staff', 'SH001:registration_staff'],
						personnel_type: 'volunteer',
						volunteer_id: 'volunteer:V9'
					},
					sm,
					noCheck
				);
				expect(audits()).toMatchObject([
					{ reason: 'role_grant.permanent_issued', context: { role: 'kitchen_staff' } },
					{ reason: 'role_grant.permanent_issued', context: { role: 'registration_staff' } }
				]);
			});

			it('audits the role a manager merges into an existing volunteer account', async () => {
				seed('other@example.com', {
					roles: ['shelter:SH002', 'SH002:kitchen_staff'],
					volunteer_id: 'volunteer:V2'
				});
				await createOrMergeUser(
					{
						name: 'other@example.com',
						password: PASSWORD,
						display_name: 'อื่น',
						roles: ['shelter:SH001', 'SH001:registration_staff'],
						personnel_type: 'volunteer',
						volunteer_id: 'volunteer:V2'
					},
					sm,
					noCheck
				);
				expect(db[key('other@example.com')].roles).toEqual([
					'shelter:SH002',
					'SH002:kitchen_staff',
					'shelter:SH001',
					'SH001:registration_staff'
				]);
				expect(audits()).toMatchObject([
					{
						db: 'shelter_sh001',
						reason: 'role_grant.permanent_issued',
						context: { role: 'registration_staff', actor: 'sm01' }
					}
				]);
			});

			describe('no way around the check (review PR #1199)', () => {
				/** A check that always refuses, recording what it was asked. */
				let asked: [string[], string][] = [];
				const refusing = {
					verifyVolunteerRoles: async (shelters: string[], volunteerId: string) => {
						asked.push([shelters, volunteerId]);
						throw new couchAdmin.ServiceError(
							'VALIDATION',
							'อาสาสมัครต้องยืนยันตัวตนก่อนจึงจะออกสิทธิ์ได้'
						);
					}
				};
				beforeEach(() => {
					asked = [];
				});
				const medical = [...granted, 'SH001:medical_staff'];

				it("checks a POST merge against the merged account's own profile (Blocker 1)", async () => {
					const before = JSON.stringify(db);
					await expect(
						createOrMergeUser(
							{ name: EMAIL, password: PASSWORD, display_name: 'x', roles: medical },
							sm,
							refusing
						)
					).rejects.toMatchObject({ code: 'VALIDATION' });
					expect(asked).toEqual([[['SH001'], 'volunteer:V1']]);
					expect(JSON.stringify(db)).toBe(before);
					expect(written).toEqual([]);
				});

				it("refuses to merge one volunteer's card into another volunteer's account (Blocker 1)", async () => {
					const before = JSON.stringify(db);
					await expect(
						createOrMergeUser(
							{
								name: EMAIL,
								password: PASSWORD,
								display_name: 'x',
								roles: medical,
								personnel_type: 'volunteer',
								volunteer_id: 'volunteer:OTHER'
							},
							sm,
							{ verifyVolunteerRoles: verify }
						)
					).rejects.toMatchObject({ code: 'FORBIDDEN' });
					expect(JSON.stringify(db)).toBe(before);
				});

				it('still checks the linked profile when the save clears volunteer_id (Blocker 2)', async () => {
					await expect(
						updateUser(EMAIL, { roles: medical, volunteer_id: '' }, sm, refusing)
					).rejects.toMatchObject({ code: 'VALIDATION' });
					expect(asked).toEqual([[['SH001'], 'volunteer:V1']]);
					expect(db[key(EMAIL)].volunteer_id).toBe('volunteer:V1');
				});

				it('checks and audits a role added while switching volunteer → staff (Blocker 3)', async () => {
					await updateUser(EMAIL, { roles: medical, personnel_type: 'staff' }, sm, {
						verifyVolunteerRoles: verify
					});
					expect(verify).toHaveBeenCalledWith(['SH001'], 'volunteer:V1');
					expect(audits()).toMatchObject([
						{ reason: 'role_grant.permanent_issued', context: { role: 'medical_staff' } }
					]);
				});

				it('treats every role kept while switching staff → volunteer as issued (Blocker 3)', async () => {
					seed('staff@example.com', {
						personnel_type: 'staff',
						volunteer_id: 'volunteer:V7',
						roles: ['shelter:SH001', 'SH001:kitchen_staff']
					});
					await updateUser('staff@example.com', { personnel_type: 'volunteer' }, sm, {
						verifyVolunteerRoles: verify
					});
					expect(verify).toHaveBeenCalledWith(['SH001'], 'volunteer:V7');
					expect(audits()).toMatchObject([
						{ reason: 'role_grant.permanent_issued', context: { role: 'kitchen_staff' } }
					]);
				});

				it('refuses to issue permanent roles to a volunteer account without a linked profile (Blocker 1 review 2)', async () => {
					seed('unlinked@example.com', {
						personnel_type: 'volunteer',
						volunteer_id: undefined,
						roles: []
					});
					const before = JSON.stringify(db);
					await expect(
						updateUser(
							'unlinked@example.com',
							{ roles: ['shelter:SH001', 'SH001:medical_staff'] },
							sm,
							{
								verifyVolunteerRoles: verify
							}
						)
					).rejects.toMatchObject({ code: 'VALIDATION' });
					expect(JSON.stringify(db)).toBe(before);
					expect(verify).not.toHaveBeenCalled();
					expect(audits()).toEqual([]);
				});

				it('refuses when volunteer_id was unlinked in a previous save (Blocker 1 review 2)', async () => {
					await updateUser(EMAIL, { volunteer_id: '' }, sm, noCheck);
					expect(db[key(EMAIL)].volunteer_id).toBe('');
					const before = JSON.stringify(db);
					await expect(
						updateUser(EMAIL, { roles: medical }, sm, { verifyVolunteerRoles: verify })
					).rejects.toMatchObject({ code: 'VALIDATION' });
					expect(JSON.stringify(db)).toBe(before);
					expect(verify).not.toHaveBeenCalled();
					expect(audits()).toEqual([]);
				});

				it('refuses when unlinked staff switches to volunteer while holding or adding roles (Blocker 1 review 2)', async () => {
					seed('unlinked-staff@example.com', {
						personnel_type: 'staff',
						volunteer_id: undefined,
						roles: ['shelter:SH001', 'SH001:kitchen_staff']
					});
					const before = JSON.stringify(db);
					await expect(
						updateUser('unlinked-staff@example.com', { personnel_type: 'volunteer' }, sm, {
							verifyVolunteerRoles: verify
						})
					).rejects.toMatchObject({ code: 'VALIDATION' });
					expect(JSON.stringify(db)).toBe(before);
					expect(verify).not.toHaveBeenCalled();
				});

				it('refuses to create volunteer with roles without volunteer_id (Blocker 1 review 2)', async () => {
					await expect(
						createOrMergeUser(
							{
								name: 'new-vol@example.com',
								password: PASSWORD,
								display_name: 'New Vol',
								roles: ['shelter:SH001', 'SH001:kitchen_staff'],
								personnel_type: 'volunteer'
							},
							sm,
							{ verifyVolunteerRoles: verify }
						)
					).rejects.toMatchObject({ code: 'VALIDATION' });
					expect(db[key('new-vol@example.com')]).toBeUndefined();
					expect(verify).not.toHaveBeenCalled();
				});

				it('refuses bare shelter scope without capabilities for volunteer account (Warning 1)', async () => {
					await expect(
						updateUser(EMAIL, { roles: ['shelter:SH002'] }, sa, {
							verifyVolunteerRoles: verify
						})
					).rejects.toMatchObject({ code: 'VALIDATION' });
				});

				it('allows updating non-role fields on legacy volunteer account with bare shelter scope (N1)', async () => {
					seed('legacy-vol@example.com', {
						personnel_type: 'volunteer',
						volunteer_id: 'volunteer:V99',
						roles: ['shelter:SH001']
					});
					await updateUser(
						'legacy-vol@example.com',
						{ display_name: 'Updated Name', phone: '0812345678' },
						sm,
						noCheck
					);
					expect(db[key('legacy-vol@example.com')].display_name).toBe('Updated Name');
					expect(db[key('legacy-vol@example.com')].roles).toEqual(['shelter:SH001']);
				});

				it('refuses and leaves roles untouched when permanent role audit fails (W1)', async () => {
					const put = vi.mocked(couchAdmin.adminRaw);
					const originalImpl = put.getMockImplementation()!;
					put.mockImplementation(async (path, method, body) => {
						const clean = String(path).split('?')[0];
						if (!clean.startsWith('/_users/')) {
							// Fail audit write
							return { status: 500, data: { error: 'audit_unavailable' } };
						}
						return originalImpl(path, method, body);
					});

					const rolesBefore = [...(db[key(EMAIL)].roles ?? [])];
					await expect(
						updateUser(EMAIL, { roles: [...granted, 'SH001:medical_staff'] }, sm, {
							verifyVolunteerRoles: verify
						})
					).rejects.toMatchObject({ code: 'INTERNAL' });

					// Roles on _users must remain unchanged (fail-closed / retry-safe)
					expect(db[key(EMAIL)].roles).toEqual(rolesBefore);
					put.mockImplementation(originalImpl);
				});

				it('refuses and rolls back user creation when initial permanent role audit fails (W1)', async () => {
					const put = vi.mocked(couchAdmin.adminRaw);
					const originalImpl = put.getMockImplementation()!;
					put.mockImplementation(async (path, method, body) => {
						const clean = String(path).split('?')[0];
						if (!clean.startsWith('/_users/')) {
							return { status: 500, data: { error: 'audit_unavailable' } };
						}
						return originalImpl(path, method, body);
					});

					await expect(
						createOrMergeUser(
							{
								name: 'audit-fail-vol@example.com',
								password: PASSWORD,
								display_name: 'Audit Fail',
								roles: ['shelter:SH001', 'SH001:kitchen_staff'],
								personnel_type: 'volunteer',
								volunteer_id: 'volunteer:V3'
							},
							sm,
							{ verifyVolunteerRoles: verify }
						)
					).rejects.toMatchObject({ code: 'INTERNAL' });

					// User doc must be rolled back
					expect(db[key('audit-fail-vol@example.com')]).toBeUndefined();
					put.mockImplementation(originalImpl);
				});

				it("makes a coordinator grant permanent when a manager's merge gives the same role (Warning 3)", async () => {
					await createOrMergeUser(
						{
							name: EMAIL,
							password: PASSWORD,
							display_name: 'x',
							roles: granted,
							personnel_type: 'volunteer',
							volunteer_id: 'volunteer:V1'
						},
						sm,
						{ verifyVolunteerRoles: verify }
					);
					expect(db[key(EMAIL)].roles).toEqual(granted);
					expect(db[key(EMAIL)].role_grants).toEqual([]);
					expect(audits().map((a) => a.reason)).toEqual([
						'role_grant.made_permanent',
						'role_grant.made_permanent'
					]);
				});

				it('answers CONFLICT, not a 500, when the account changed during the save', async () => {
					const put = vi.mocked(couchAdmin.adminRaw);
					const impl = put.getMockImplementation()!;
					put.mockImplementation(async (path, method, body) =>
						method === 'PUT' && String(path).startsWith('/_users/')
							? { status: 409, data: { error: 'conflict' } }
							: impl(path, method, body)
					);
					await expect(
						updateUser(EMAIL, { display_name: 'ใหม่' }, sm, { verifyVolunteerRoles: verify })
					).rejects.toMatchObject({ code: 'CONFLICT' });
				});
			});
		});

		it('a manager cannot touch another shelter grants', async () => {
			await expect(
				updateUser(EMAIL, { roles: granted, permanent_roles: ['SH002:kitchen_staff'] }, sm, noCheck)
			).rejects.toMatchObject({ code: 'FORBIDDEN' });
		});
	});

	describe('a coordinator revoking a grant (FR-8)', () => {
		const revoke = (over: Record<string, unknown> = {}) =>
			revokeCoordinatorGrants({
				name: EMAIL,
				volunteer_id: 'volunteer:V1',
				shelter_code: 'SH001',
				roles: ['kitchen_staff'],
				actor: 'staff03',
				...over
			});

		it('takes the role, its grant and the empty shelter scope; keeps the account', async () => {
			seed(EMAIL, { roles: ['shelter:SH001', 'SH001:kitchen_staff'], role_grants: [grant()] });
			await revoke();
			const doc = db[key(EMAIL)];
			expect(doc.roles).toEqual([]);
			expect(doc.role_grants).toEqual([]);
			expect(doc.shelter_id).toBeNull();
			expect(doc.derived_key).toBe('keep-me');
			expect(audits()).toMatchObject([
				{ reason: 'role_grant.revoked', context: { role: 'kitchen_staff', actor: 'staff03' } }
			]);
		});

		it('keeps the manager-given role and the other shelters', async () => {
			const other = grant('kitchen_staff', { shelter_code: 'SH002' });
			seed(EMAIL, {
				roles: [
					'shelter:SH001',
					'SH001:kitchen_staff',
					'SH001:facility_staff',
					'shelter:SH002',
					'SH002:kitchen_staff'
				],
				role_grants: [grant(), other]
			});
			await revoke();
			expect(db[key(EMAIL)].roles).toEqual([
				'shelter:SH001',
				'SH001:facility_staff',
				'shelter:SH002',
				'SH002:kitchen_staff'
			]);
			expect(db[key(EMAIL)].role_grants).toEqual([other]);
		});

		it.each([
			['a role a manager gave (no grant)', { role_grants: [] }],
			['a grant for another role', { role_grants: [grant('facility_staff')] }],
			['another volunteer profile', { volunteer_id: 'volunteer:OTHER' }]
		])('refuses %s with 403 and no write', async (_label, over) => {
			seed(EMAIL, {
				roles: ['shelter:SH001', 'SH001:kitchen_staff', 'SH001:facility_staff'],
				role_grants: [grant()],
				...over
			});
			const before = JSON.stringify(db);
			await expect(revoke()).rejects.toMatchObject({ code: 'FORBIDDEN' });
			expect(JSON.stringify(db)).toBe(before);
			expect(written).toEqual([]);
		});

		it('revokes another coordinator grant, auditing the caller and the issuer (FR-17)', async () => {
			seed(EMAIL, {
				roles: ['shelter:SH001', 'SH001:kitchen_staff'],
				role_grants: [grant('kitchen_staff', { granted_by: 'x' })]
			});
			await revoke();
			expect(db[key(EMAIL)].roles).toEqual([]);
			expect(audits()).toMatchObject([
				{ reason: 'role_grant.revoked', context: { actor: 'staff03', granted_by: 'x' } }
			]);
		});

		it('refuses a role outside the coordinator list', async () => {
			await expect(revoke({ roles: ['kitchen_staff', 'kiosk_staff'] })).rejects.toMatchObject({
				code: 'FORBIDDEN'
			});
		});
	});
	describe('revoke name resolution skips soft-deleted docs (CR-171)', () => {
		it('resolves a live case-variant when the exact name is soft-deleted', async () => {
			seed('vol@x.test', { deleted_at: '2026-10-01T00:00:00.000Z', deleted_by: 'admin' });
			seed('Vol@x.test', {
				roles: ['shelter:SH001', 'SH001:kitchen_staff'],
				role_grants: [grant()]
			});
			await revokeCoordinatorGrants({
				name: 'vol@x.test',
				volunteer_id: 'volunteer:V1',
				shelter_code: 'SH001',
				roles: ['kitchen_staff'],
				actor: 'staff03'
			});
			expect(db[key('Vol@x.test')].roles).toEqual([]);
			expect(db[key('vol@x.test')].deleted_at).toBeTruthy();
		});
	});
	describe('edge_shelters on grant / revoke (CR-171 FR-1)', () => {
		it('grant then revoke on an account with no SH001 keeps SH001 in edge_shelters', async () => {
			seed(EMAIL, { roles: [], edge_shelters: [] });
			await grantCoordinatorRoles(input());
			expect(db[key(EMAIL)].edge_shelters).toContain('SH001');
			await revokeCoordinatorGrants({
				name: EMAIL,
				volunteer_id: 'volunteer:V1',
				shelter_code: 'SH001',
				roles: ['kitchen_staff'],
				actor: 'staff03'
			});
			expect(db[key(EMAIL)].roles).toEqual([]);
			expect(db[key(EMAIL)].edge_shelters).toContain('SH001');
		});

		it('revoke folds roles into edge_shelters on a pre-backfill account (no edge_shelters)', async () => {
			seed(EMAIL, {
				roles: ['shelter:SH001', 'SH001:kitchen_staff'],
				role_grants: [grant()]
			});
			delete db[key(EMAIL)].edge_shelters;
			await revokeCoordinatorGrants({
				name: EMAIL,
				volunteer_id: 'volunteer:V1',
				shelter_code: 'SH001',
				roles: ['kitchen_staff'],
				actor: 'staff03'
			});
			expect(db[key(EMAIL)].roles).toEqual([]);
			expect(db[key(EMAIL)].edge_shelters).toEqual(['SH001']);
		});

		it('grant folds existing roles into edge_shelters on a pre-backfill account', async () => {
			seed(EMAIL, { roles: ['shelter:SH002'] });
			delete db[key(EMAIL)].edge_shelters;
			await grantCoordinatorRoles(input());
			expect(db[key(EMAIL)].edge_shelters).toEqual(expect.arrayContaining(['SH002', 'SH001']));
		});
	});

	describe('soft-deleted accounts are not volunteer accounts (CR-171 FR-5)', () => {
		const deleted = { deleted_at: '2026-11-01T00:00:00.000Z', roles: [], role_grants: [grant()] };

		it('readVolunteerAccount counts a soft-deleted account as none', async () => {
			seed(EMAIL, deleted);
			expect(
				await readVolunteerAccount({
					name: EMAIL,
					volunteer_id: 'volunteer:V1',
					shelter_code: 'SH001'
				})
			).toEqual({ exists: false, grants: [], permanent_roles: [] });
		});

		it('readShelterVolunteerAccounts skips it, wide and narrow', async () => {
			seed(EMAIL, deleted);
			const links = [{ volunteer_id: 'volunteer:V1', name: EMAIL }];
			expect(await readShelterVolunteerAccounts(links, 'SH001')).toEqual([]);
			expect(await readShelterVolunteerAccounts(links, 'SH001', { narrow: true })).toEqual([]);
		});
	});

	describe('reading a volunteer account for the dialog (FR-8, #1044)', () => {
		const read = (over: Record<string, unknown> = {}) =>
			readVolunteerAccount({
				name: EMAIL,
				volunteer_id: 'volunteer:V1',
				shelter_code: 'SH001',
				...over
			});

		it("returns only this shelter's grants and the roles a manager gave here", async () => {
			const other = grant('kitchen_staff', { shelter_code: 'SH002' });
			seed(EMAIL, {
				roles: ['shelter:SH001', 'SH001:kitchen_staff', 'SH001:registration_staff'],
				role_grants: [grant(), other]
			});
			expect(await read()).toEqual({
				exists: true,
				grants: [grant()],
				permanent_roles: ['registration_staff']
			});
		});

		it('counts a missing account or one linked to another volunteer as none', async () => {
			const none = { exists: false, grants: [], permanent_roles: [] };
			expect(await read()).toEqual(none);
			seed(EMAIL, { role_grants: [grant()], volunteer_id: 'volunteer:V2' });
			expect(await read()).toEqual(none);
		});
	});

	describe("reading a shelter's volunteer accounts for the tables (#1044)", () => {
		it('returns each linked account with its roles here, an ended one included', async () => {
			seed(EMAIL, {
				roles: ['shelter:SH001', 'SH001:kitchen_staff', 'SH001:registration_staff'],
				role_grants: [grant(), grant('kitchen_staff', { shelter_code: 'SH002' })]
			});
			seed('ended@example.com', { roles: [], role_grants: [], volunteer_id: 'volunteer:V3' });
			seed('other@example.com', { volunteer_id: 'volunteer:V9', active: false });

			const accounts = await readShelterVolunteerAccounts(
				[
					{ volunteer_id: 'volunteer:V1', name: EMAIL },
					{ volunteer_id: 'volunteer:V3', name: 'ended@example.com' },
					{ volunteer_id: 'volunteer:V4', name: 'other@example.com' },
					{ volunteer_id: 'volunteer:V5', name: 'gone@example.com' }
				],
				'SH001'
			);

			expect(accounts).toEqual([
				{
					volunteer_id: 'volunteer:V1',
					name: EMAIL,
					active: true,
					grants: [
						{
							role: 'kitchen_staff',
							expires_at: grant().expires_at,
							granted_by: grant().granted_by
						}
					],
					permanent_roles: ['registration_staff']
				},
				{
					volunteer_id: 'volunteer:V3',
					name: 'ended@example.com',
					active: true,
					grants: [],
					permanent_roles: []
				}
			]);
		});

		it('reads the same accounts with _find and a field list when narrow: no hash, salt or key loaded', async () => {
			seed(EMAIL, {
				roles: ['shelter:SH001', 'SH001:kitchen_staff', 'SH001:registration_staff'],
				role_grants: [grant()]
			});
			seed('staff@example.com', { personnel_type: 'staff', volunteer_id: 'volunteer:V6' });
			const links = [
				{ volunteer_id: 'volunteer:V1', name: EMAIL },
				{ volunteer_id: 'volunteer:V6', name: 'staff@example.com' },
				{ volunteer_id: 'volunteer:V5', name: 'gone@example.com' }
			];
			const spy = vi.mocked(couchAdmin.adminRaw);

			const wide = await readShelterVolunteerAccounts(links, 'SH001');
			spy.mockClear();
			const narrow = await readShelterVolunteerAccounts(links, 'SH001', { narrow: true });

			expect(narrow).toEqual(wide);
			expect(narrow.map((a) => a.name)).toEqual([EMAIL]);
			const [path, method, body] = spy.mock.calls[0];
			expect([path, method]).toEqual(['/_users/_find', 'POST']);
			const { fields } = body as { fields: string[] };
			for (const secret of ['derived_key', 'salt', 'password_scheme', 'password']) {
				expect(fields).not.toContain(secret);
			}
		});

		it('names who issued each grant here, and nothing more of the grant (CR-221 FR-8)', async () => {
			seed(EMAIL, {
				roles: ['shelter:SH001', 'SH001:kitchen_staff', 'SH001:facility_staff'],
				role_grants: [
					grant('kitchen_staff'),
					grant('facility_staff', {
						granted_by: 'coord-other',
						verified_by: { shelter_code: 'SH001', volunteer_id: 'volunteer:V1' }
					})
				]
			});

			const [account] = await readShelterVolunteerAccounts(
				[{ volunteer_id: 'volunteer:V1', name: EMAIL }],
				'SH001'
			);

			expect(account.grants).toEqual([
				{ role: 'kitchen_staff', expires_at: grant().expires_at, granted_by: 'staff03' },
				{ role: 'facility_staff', expires_at: grant().expires_at, granted_by: 'coord-other' }
			]);
			expect(account.permanent_roles).toEqual([]);
		});

		it('leaves out a staff account, or one with no volunteer link, that a profile names (R2)', async () => {
			seed('staff@example.com', {
				personnel_type: 'staff',
				volunteer_id: 'volunteer:V6',
				roles: ['shelter:SH001', 'SH001:registration_staff']
			});
			seed('nolink@example.com', {
				volunteer_id: undefined,
				roles: ['shelter:SH001', 'SH001:kitchen_staff']
			});
			seed('stafflink@example.com', {
				personnel_type: 'staff',
				volunteer_id: undefined,
				roles: ['shelter:SH001', 'SH001:kitchen_staff']
			});
			expect(
				await readShelterVolunteerAccounts(
					[
						{ volunteer_id: 'volunteer:V6', name: 'staff@example.com' },
						{ volunteer_id: 'volunteer:V7', name: 'nolink@example.com' },
						{ volunteer_id: 'volunteer:V8', name: 'stafflink@example.com' }
					],
					'SH001'
				)
			).toEqual([]);
		});

		it('asks for nothing when no profile is linked', async () => {
			vi.mocked(couchAdmin.adminRaw).mockClear();
			expect(await readShelterVolunteerAccounts([], 'SH001')).toEqual([]);
			expect(couchAdmin.adminRaw).not.toHaveBeenCalled();
		});
	});
});
