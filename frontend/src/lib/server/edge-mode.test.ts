import { describe, it, expect, vi, beforeEach } from 'vitest';

const env = vi.hoisted(() => ({}) as Record<string, string | undefined>);
const app = vi.hoisted(() => ({ dev: false, browser: false }));
vi.mock('$env/dynamic/private', () => ({ env }));
vi.mock('$app/environment', () => app);

import * as couchAdmin from './couch-admin';
import type { Caller } from './couch-admin';
import { assertUsersWritable, checkDeployProfile, isEdgeMode } from './edge-mode';
import {
	createOrMergeUser,
	createUser,
	deleteUser,
	grantCoordinatorRole,
	linkGoogleMfa,
	linkThaidMfa,
	resetUserPasswordByAdmin,
	revokeCoordinatorGrant,
	setupSecurityQuestionAndResetPassword,
	touchGoogleMfaVerified,
	touchThaidMfaVerified,
	unlinkGoogleMfa,
	unlinkThaidMfa,
	updateOwnProfile,
	updateUser,
	verifySecurityQuestionAndResetPassword
} from './user-service';
import { rotateStaffCard } from './staff-card-service';

const MESSAGE = 'แก้ไขบัญชีได้เฉพาะที่ระบบกลาง';
const options = { verifyVolunteerRoles: async () => undefined };
const caller = { isSA: true, name: 'sa', roles: ['system_admin'] } as unknown as Caller;

const writers: [string, () => Promise<unknown>][] = [
	[
		'createUser',
		() => createUser({ name: 'u', password: 'Temp-Pass-123', display_name: 'U', roles: [] })
	],
	[
		'createOrMergeUser',
		() =>
			createOrMergeUser(
				{ name: 'u', password: 'Temp-Pass-123', display_name: 'U', roles: [] },
				caller,
				options
			)
	],
	['updateUser', () => updateUser('u', { display_name: 'V' }, caller, options)],
	['deleteUser', () => deleteUser('u', caller)],
	['resetUserPasswordByAdmin', () => resetUserPasswordByAdmin('u', caller)],
	['rotateStaffCard', () => rotateStaffCard(caller, 'u')],
	['updateOwnProfile', () => updateOwnProfile('u', { display_name: 'V' })],
	[
		'verifySecurityQuestionAndResetPassword',
		() => verifySecurityQuestionAndResetPassword('u', 'q', 'a', 'pw')
	],
	[
		'setupSecurityQuestionAndResetPassword',
		() =>
			setupSecurityQuestionAndResetPassword({
				username: 'u',
				question_id: 'high_school',
				raw_answer: 'a'
			})
	],
	['linkGoogleMfa', () => linkGoogleMfa('u', { subject: 's' })],
	['linkThaidMfa', () => linkThaidMfa('u', { subject: 's' })],
	['unlinkGoogleMfa', () => unlinkGoogleMfa('u', caller)],
	['unlinkThaidMfa', () => unlinkThaidMfa('u', caller)],
	[
		'grantCoordinatorRole',
		() =>
			grantCoordinatorRole({
				name: 'u',
				password: 'x',
				display_name: 'U',
				organization: null,
				phone: null,
				volunteer_id: 'v',
				linked_user_name: null,
				grant: {
					shelter_code: 'SH001',
					role: 'registration_staff',
					granted_by: 'sa'
				} as unknown as Parameters<typeof grantCoordinatorRole>[0]['grant']
			})
	],
	[
		'revokeCoordinatorGrant',
		() =>
			revokeCoordinatorGrant({
				name: 'u',
				volunteer_id: 'v',
				shelter_code: 'SH001',
				role: 'registration_staff',
				actor: 'sa'
			})
	]
];

/** The two ways to say "this is an edge"; CR-171 must hold for each alone. */
const EDGE_ENVS: [string, Record<string, string>][] = [
	['EDGE_MODE=true', { EDGE_MODE: 'true' }],
	['DEPLOY_PROFILE=edge', { DEPLOY_PROFILE: 'edge' }]
];

describe('edge mode (CR-171 FR-13/14)', () => {
	let adminRaw: ReturnType<typeof vi.spyOn>;

	beforeEach(() => {
		vi.restoreAllMocks();
		delete env.EDGE_MODE;
		delete env.DEPLOY_PROFILE;
		app.dev = false;
		env.COUCHDB_ADMIN_URL = 'http://admin:pw@couchdb:5984';
		adminRaw = vi
			.spyOn(couchAdmin, 'adminRaw')
			.mockResolvedValue({ status: 404, data: { error: 'not_found' } });
	});

	it('EDGE_MODE is on only for the exact string "true"', () => {
		expect(isEdgeMode()).toBe(false);
		env.EDGE_MODE = 'false';
		expect(isEdgeMode()).toBe(false);
		env.EDGE_MODE = '1';
		expect(isEdgeMode()).toBe(false);
		env.EDGE_MODE = 'true';
		expect(isEdgeMode()).toBe(true);
	});

	it.each([
		['edge', undefined, true],
		[' edge ', undefined, true],
		['central', undefined, false],
		['central', 'false', false],
		// They disagree: edge, because a wrong "no" is harmless and a wrong write is not.
		['edge', 'false', true],
		['central', 'true', true],
		['', 'true', true],
		['Edge', 'true', true]
	])('DEPLOY_PROFILE=%j with EDGE_MODE=%s → edge %s', (profile, edge, expected) => {
		env.DEPLOY_PROFILE = profile;
		env.EDGE_MODE = edge;
		expect(isEdgeMode()).toBe(expected);
	});

	describe('checkDeployProfile', () => {
		it.each(['central', 'edge', ' edge '])('accepts %j', (profile) => {
			env.DEPLOY_PROFILE = profile;
			expect(checkDeployProfile).not.toThrow();
		});

		it.each(['Edge', 'egde', 'production'])('stops on %j, EDGE_MODE or not', (profile) => {
			env.DEPLOY_PROFILE = profile;
			expect(checkDeployProfile).toThrow(/DEPLOY_PROFILE.*central, edge/);
			env.EDGE_MODE = 'true';
			expect(checkDeployProfile).toThrow('DEPLOY_PROFILE');
			app.dev = true;
			expect(checkDeployProfile).toThrow('DEPLOY_PROFILE');
		});

		it.each([undefined, '', ' '])('stops a built server on %j unless EDGE_MODE says edge', (v) => {
			env.DEPLOY_PROFILE = v;
			expect(checkDeployProfile).toThrow('DEPLOY_PROFILE is empty');
			env.EDGE_MODE = 'true';
			expect(checkDeployProfile).not.toThrow();
		});

		it('lets `pnpm dev` leave it unset', () => {
			app.dev = true;
			expect(checkDeployProfile).not.toThrow();
			expect(isEdgeMode()).toBe(false);
		});
	});

	describe.each(EDGE_ENVS)('on with %s', (_name, edgeEnv) => {
		beforeEach(() => {
			Object.assign(env, edgeEnv);
		});

		it('assertUsersWritable throws FORBIDDEN', () => {
			expect(() => assertUsersWritable()).toThrow(MESSAGE);
		});

		it.each(writers)('%s rejects with FORBIDDEN before touching CouchDB', async (_n, run) => {
			await expect(run()).rejects.toMatchObject({ code: 'FORBIDDEN', message: MESSAGE });
			expect(adminRaw).not.toHaveBeenCalled();
		});

		it.each([
			['touchGoogleMfaVerified', touchGoogleMfaVerified],
			['touchThaidMfaVerified', touchThaidMfaVerified]
		])('%s is a silent no-op', async (_n, touch) => {
			await expect(touch('u')).resolves.toBeUndefined();
			expect(adminRaw).not.toHaveBeenCalled();
		});
	});

	describe.each([
		['nothing set', {}],
		['DEPLOY_PROFILE=central', { DEPLOY_PROFILE: 'central' }]
	])('off with %s', (_name, centralEnv) => {
		beforeEach(() => {
			Object.assign(env, centralEnv);
		});

		it('assertUsersWritable does not throw', () => {
			expect(() => assertUsersWritable()).not.toThrow();
		});

		it.each(writers)('%s passes the edge guard and reaches CouchDB', async (_n, run) => {
			const err = await run().then(
				() => null,
				(e: unknown) => e
			);
			expect((err as Error | null)?.message).not.toBe(MESSAGE);
			expect(adminRaw).toHaveBeenCalled();
		});

		it('touch* still reads the doc', async () => {
			await touchGoogleMfaVerified('u').catch(() => undefined);
			expect(adminRaw).toHaveBeenCalled();
		});
	});
});
