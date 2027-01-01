import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as couchAdmin from './couch-admin';
import {
	createOrMergeUser,
	createUser,
	deleteUser,
	revokeCoordinatorGrant,
	updateUser,
	resetUserPasswordByAdmin,
	getCurrentUserProfile,
	getSecurityQuestionChallenge,
	hasUsableSecurityQuestion,
	verifySecurityQuestionAndResetPassword,
	setupSecurityQuestionAndResetPassword,
	linkGoogleMfa,
	unlinkGoogleMfa,
	getGoogleMfa,
	linkThaidMfa,
	unlinkThaidMfa,
	getThaidMfa,
	touchThaidMfaVerified,
	findUserByThaidSubject,
	listUsers,
	touchGoogleMfaVerified,
	findUserByGoogleSubject,
	updateOwnProfile,
	resolveLoginName,
	findUserNameByPhone,
	listShelterStaffDirectory,
	listAuditActors,
	getDisplayNames
} from './user-service';
import type { CouchUserDoc } from './user-service';
import { hashSecurityAnswer } from './security-questions';
import { ServiceError } from './couch-admin';
import { SECURITY_RESET_LOCK_MS, securityResetAttemptId } from './security-reset-attempts';
import { FakeCouchServer } from './test-support/fake-couch-multi-db';

/** Saves that add no volunteer role never call it; the A1-7 cases pass their own. */
const noCheck = { verifyVolunteerRoles: async () => {} };

/** `_users` docs carry the password field that `CouchUserDoc` intentionally omits. */
type FakeUserDoc = CouchUserDoc & { password?: string };

describe('user-service', () => {
	let fakeUsersDb: Record<string, FakeUserDoc>;
	/** Every database but `_users`. */
	let couch: FakeCouchServer;

	beforeEach(() => {
		fakeUsersDb = {};
		couch = new FakeCouchServer();
		vi.spyOn(couchAdmin, 'adminRaw').mockImplementation(async (path, method = 'GET', body) => {
			const cleanPath = path.split('?')[0];
			if (cleanPath.startsWith('/central_ops')) return couch.req(method, path, body);

			if (method === 'GET' && cleanPath === '/_users/_all_docs') {
				const rows = Object.values(fakeUsersDb).map((doc) => ({
					id: doc._id,
					key: doc._id,
					value: { rev: doc._rev },
					doc
				}));
				return { status: 200, data: { rows } };
			}

			if (method === 'POST' && cleanPath === '/_users/_all_docs') {
				const keys = ((body ?? {}) as { keys?: string[] }).keys ?? [];
				const rows = keys.map((key) =>
					fakeUsersDb[key] ? { id: key, key, doc: fakeUsersDb[key] } : { key, error: 'not_found' }
				);
				return { status: 200, data: { rows } };
			}

			if (method === 'GET' && cleanPath.startsWith('/_users/org.couchdb.user:')) {
				const id = cleanPath.slice('/_users/'.length);
				const doc = fakeUsersDb[id];
				if (!doc) return { status: 404, data: { error: 'not_found', reason: 'missing' } };
				return { status: 200, data: { ...doc } };
			}

			if (method === 'PUT' && cleanPath.startsWith('/_users/org.couchdb.user:')) {
				const id = cleanPath.slice('/_users/'.length);
				const docBody = (body ?? {}) as Partial<FakeUserDoc>;
				if (fakeUsersDb[id] && !docBody._rev) {
					return { status: 409, data: { error: 'conflict', reason: 'Document update conflict.' } };
				}
				const rev = `1-${Date.now()}`;
				fakeUsersDb[id] = { ...docBody, _id: id, _rev: rev } as FakeUserDoc;
				return { status: 201, data: { ok: true, id, rev } };
			}

			if (method === 'DELETE' && cleanPath.startsWith('/_users/org.couchdb.user:')) {
				const id = cleanPath.slice('/_users/'.length);
				if (!fakeUsersDb[id]) return { status: 404, data: { error: 'not_found' } };
				delete fakeUsersDb[id];
				return { status: 200, data: { ok: true } };
			}

			return { status: 200, data: { ok: true } };
		});
	});

	it('creates a user with profile metadata and multiple roles', async () => {
		await createUser({
			name: '0812345678',
			password: 'Password123!',
			display_name: 'สมชาย ประจำการ',
			personnel_type: 'staff',
			organization: 'ปภ. เชียงใหม่',
			phone: '0812345678',
			roles: ['shelter:SH001', 'registration_staff', 'triage_staff']
		});

		const saved = fakeUsersDb['org.couchdb.user:0812345678'];
		expect(saved).toBeDefined();
		expect(saved.name).toBe('0812345678');
		expect(saved.display_name).toBe('สมชาย ประจำการ');
		expect(saved.personnel_type).toBe('staff');
		expect(saved.organization).toBe('ปภ. เชียงใหม่');
		expect(saved.roles).toEqual(['shelter:SH001', 'registration_staff', 'triage_staff']);
		expect(saved.active).toBe(true);
	});

	it('stores a sha256 staff_token_hash for a user without volunteer_id and never the plaintext token', async () => {
		await createUser({
			name: 'staff01',
			password: 'Password123!',
			display_name: 'Staff One',
			personnel_type: 'staff',
			roles: ['shelter:SH001', 'registration_staff']
		});

		const saved = fakeUsersDb['org.couchdb.user:staff01'];
		expect(saved.staff_token_hash).toMatch(/^[0-9a-f]{64}$/);
		expect(JSON.stringify(saved)).not.toContain('TKT-STF-');
	});

	it('gives each new staff user a different staff_token_hash', async () => {
		for (const name of ['staff_a', 'staff_b']) {
			await createUser({
				name,
				password: 'Password123!',
				display_name: name,
				personnel_type: 'staff',
				roles: ['shelter:SH001', 'registration_staff']
			});
		}

		const a = fakeUsersDb['org.couchdb.user:staff_a'].staff_token_hash;
		const b = fakeUsersDb['org.couchdb.user:staff_b'].staff_token_hash;
		expect(a).not.toBe(b);
	});

	it('stores no staff_token_hash for a user linked to a volunteer', async () => {
		await createUser({
			name: 'vol01',
			password: 'Password123!',
			display_name: 'Vol One',
			personnel_type: 'volunteer',
			volunteer_id: 'vol:abc',
			roles: ['shelter:SH001', 'registration_staff']
		});

		const saved = fakeUsersDb['org.couchdb.user:vol01'];
		expect(saved).not.toHaveProperty('staff_token_hash');
	});

	it('stores no staff_token_hash for a volunteer-type user without volunteer_id', async () => {
		await createUser({
			name: 'vol02',
			password: 'Password123!',
			display_name: 'Vol Two',
			personnel_type: 'volunteer',
			roles: ['shelter:SH001', 'registration_staff']
		});

		const saved = fakeUsersDb['org.couchdb.user:vol02'];
		expect(saved).not.toHaveProperty('staff_token_hash');
	});

	describe('staff card summary', () => {
		const sa = { name: 'sa01', roles: ['system_admin'], isSA: true, shelterCode: null };
		const hash = 'ab'.repeat(32);

		it('reports has_staff_card true and never exposes the hash in the summary', async () => {
			fakeUsersDb['org.couchdb.user:staff01'] = {
				_id: 'org.couchdb.user:staff01',
				_rev: '1-abc',
				name: 'staff01',
				type: 'user',
				roles: ['shelter:SH001', 'registration_staff'],
				staff_token_hash: hash
			};

			const listed = await listUsers(sa);
			const row = listed.find((u) => u.name === 'staff01');
			expect(row?.has_staff_card).toBe(true);
			expect(JSON.stringify(listed)).not.toContain(hash);
		});

		it('reports has_staff_card false for a user without a staff_token_hash', async () => {
			fakeUsersDb['org.couchdb.user:vol01'] = {
				_id: 'org.couchdb.user:vol01',
				_rev: '1-abc',
				name: 'vol01',
				type: 'user',
				roles: ['shelter:SH001', 'registration_staff'],
				volunteer_id: 'vol:abc'
			};

			const listed = await listUsers(sa);
			expect(listed.find((u) => u.name === 'vol01')?.has_staff_card).toBe(false);
		});
	});

	it('accepts a volunteer phone as a forced first-login password', async () => {
		await createUser({
			name: 'volunteer@example.com',
			password: '0812345678',
			display_name: 'อาสา ทดลอง',
			personnel_type: 'volunteer',
			phone: '0812345678',
			roles: ['shelter:SH001', 'registration_staff'],
			must_change_password: true
		});

		const saved = fakeUsersDb['org.couchdb.user:volunteer%40example.com'];
		expect(saved.password).toBe('0812345678');
		expect(saved.must_change_password).toBe(true);
	});

	it('stores null phone when omitted (username-only account)', async () => {
		await createUser({
			name: 'staff01',
			password: 'Password123!',
			display_name: 'Staff One',
			personnel_type: 'staff',
			organization: 'ปภ.',
			roles: ['shelter:SH001', 'registration_staff']
		});

		const saved = fakeUsersDb['org.couchdb.user:staff01'];
		expect(saved.phone).toBeNull();
	});

	it('rejects phone that collides with another user phone', async () => {
		await createUser({
			name: 'staff_a',
			password: 'Password123!',
			display_name: 'A',
			personnel_type: 'staff',
			organization: 'ปภ.',
			phone: '0811111111',
			roles: ['shelter:SH001', 'registration_staff']
		});

		await expect(
			createUser({
				name: 'staff_b',
				password: 'Password123!',
				display_name: 'B',
				personnel_type: 'staff',
				organization: 'ปภ.',
				phone: '0811111111',
				roles: ['shelter:SH001', 'registration_staff']
			})
		).rejects.toMatchObject({ code: 'CONFLICT' });
	});

	it('rejects phone that collides with another username', async () => {
		await createUser({
			name: '0812222222',
			password: 'Password123!',
			display_name: 'Phone User',
			personnel_type: 'staff',
			organization: 'ปภ.',
			phone: null,
			roles: ['shelter:SH001', 'registration_staff']
		});

		await expect(
			createUser({
				name: 'staff_c',
				password: 'Password123!',
				display_name: 'C',
				personnel_type: 'staff',
				organization: 'ปภ.',
				phone: '0812222222',
				roles: ['shelter:SH001', 'registration_staff']
			})
		).rejects.toMatchObject({ code: 'CONFLICT' });
	});

	it.each(['022222222', '02-222-2222'])('rejects a 9-digit landline %s (CR-210)', async (phone) => {
		await expect(
			createUser({
				name: 'vol_a',
				password: 'Password123!',
				display_name: 'vol_a',
				personnel_type: 'volunteer',
				phone,
				roles: ['shelter:SH001', 'registration_staff']
			})
		).rejects.toMatchObject({ code: 'VALIDATION' });
	});

	it('normalises a formatted mobile before storing it', async () => {
		await createUser({
			name: 'vol_b',
			password: 'Password123!',
			display_name: 'vol_b',
			personnel_type: 'volunteer',
			phone: '+66 81-234-5678',
			roles: ['shelter:SH001', 'registration_staff']
		});
		expect(fakeUsersDb['org.couchdb.user:vol_b'].phone).toBe('0812345678');
	});

	it.each(['02222222', '12345678901', 'ไม่มี'])('rejects contact phone %s', async (phone) => {
		await expect(
			createUser({
				name: 'staff_d',
				password: 'Password123!',
				display_name: 'D',
				personnel_type: 'staff',
				phone,
				roles: ['shelter:SH001', 'registration_staff']
			})
		).rejects.toMatchObject({ code: 'VALIDATION' });
	});

	it('resolveLoginName returns username for matching phone', async () => {
		await createUser({
			name: 'staff01',
			password: 'Password123!',
			display_name: 'Staff',
			personnel_type: 'staff',
			organization: 'ปภ.',
			phone: '0899998888',
			roles: ['shelter:SH001', 'registration_staff']
		});

		await expect(resolveLoginName('0899998888')).resolves.toBe('staff01');
		await expect(resolveLoginName('staff01')).resolves.toBe('staff01');
		await expect(resolveLoginName('0810000000')).resolves.toBe('0810000000');
		await expect(findUserNameByPhone('0899998888')).resolves.toBe('staff01');
		await expect(findUserNameByPhone('0810000000')).resolves.toBeNull();
	});

	it('getCurrentUserProfile returns display_name from _users when present', async () => {
		fakeUsersDb['org.couchdb.user:staff1'] = {
			_id: 'org.couchdb.user:staff1',
			_rev: '1-abc',
			name: 'staff1',
			type: 'user',
			roles: [],
			display_name: 'Staff One'
		};

		await expect(getCurrentUserProfile('staff1')).resolves.toEqual({
			name: 'staff1',
			display_name: 'Staff One'
		});
	});

	it('getCurrentUserProfile falls back to username when _users doc is missing', async () => {
		// Bootstrap CouchDB admin often has a session but no app profile doc.
		await expect(getCurrentUserProfile('admin')).resolves.toEqual({
			name: 'admin',
			display_name: 'admin'
		});
	});

	it('resets user password by admin with memorable temporary passphrase', async () => {
		await createUser({
			name: '0899999999',
			password: 'InitialPassword1!',
			display_name: 'สมหญิง อาสา',
			personnel_type: 'volunteer',
			phone: '0899999999',
			roles: ['shelter:SH001', 'registration_staff']
		});

		const caller = {
			name: 'sa01',
			roles: ['system_admin'],
			isSA: true,
			isManager: false,
			shelterCode: null
		};

		const result = await resetUserPasswordByAdmin('0899999999', caller);
		expect(result.temporary_password).toMatch(/^[A-Z][a-z]+-[A-Z][a-z]+-\d{2,4}!$/);

		const updated = fakeUsersDb['org.couchdb.user:0899999999'];
		expect(updated.must_change_password).toBe(true);
	});

	it('provides security question challenge and verifies answer to reset password', async () => {
		const { answer_hash, salt } = hashSecurityAnswer('สวนกุหลาบวิทยาลัย');
		await createUser({
			name: '0811112222',
			password: 'InitialPassword1!',
			display_name: 'นาย กู้คืน',
			personnel_type: 'staff',
			organization: 'ปภ.',
			phone: '0811112222',
			roles: ['shelter:SH001', 'registration_staff'],
			security_question: {
				question_id: 'high_school',
				answer_hash,
				salt,
				set_at: new Date().toISOString()
			}
		});

		// 1. Get challenge
		const challenge = await getSecurityQuestionChallenge('0811112222');
		expect(challenge.found).toBe(true);
		expect(challenge.question_id).toBe('high_school');
		expect(challenge.question_label).toBe('โรงเรียนมัธยมที่คุณเคยศึกษาคือที่ใด?');

		// 2. Verify with wrong answer -> throws
		await expect(
			verifySecurityQuestionAndResetPassword(
				'0811112222',
				'high_school',
				'ผิดโรงเรียน',
				'BrandNewPass123!'
			)
		).rejects.toThrow();

		// 3. Verify with correct answer -> resets password
		await verifySecurityQuestionAndResetPassword(
			'0811112222',
			'high_school',
			'  สวนกุหลาบวิทยาลัย  ',
			'BrandNewPass123!'
		);

		const updated = fakeUsersDb['org.couchdb.user:0811112222'];
		expect(updated.password).toBe('BrandNewPass123!');
		expect(updated.must_change_password).toBe(false);
	});

	it('resolves forgot-password challenge by contact phone when name differs', async () => {
		const { answer_hash, salt } = hashSecurityAnswer('แม่น้ำเจ้าพระยา');
		await createUser({
			name: 'staff_recover',
			password: 'InitialPassword1!',
			display_name: 'Recover',
			personnel_type: 'staff',
			organization: 'ปภ.',
			phone: '0877776666',
			roles: ['shelter:SH001', 'registration_staff'],
			security_question: {
				question_id: 'first_pet',
				answer_hash,
				salt,
				set_at: new Date().toISOString()
			}
		});

		const challenge = await getSecurityQuestionChallenge('0877776666');
		expect(challenge.found).toBe(true);
		expect(challenge.question_id).toBe('first_pet');

		await verifySecurityQuestionAndResetPassword(
			'0877776666',
			'first_pet',
			'แม่น้ำเจ้าพระยา',
			'NewPassword1!'
		);
		expect(fakeUsersDb['org.couchdb.user:staff_recover'].must_change_password).toBe(false);
	});

	it('supports setupSecurityQuestionAndResetPassword for first login', async () => {
		await createUser({
			name: '0855554444',
			password: 'TempPassword1!',
			display_name: 'ผู้ใช้ใหม่',
			personnel_type: 'staff',
			organization: 'เทศบาล',
			phone: '0855554444',
			roles: ['shelter:SH001', 'registration_staff']
		});

		await setupSecurityQuestionAndResetPassword({
			username: '0855554444',
			new_password: 'PermanentPass123!',
			question_id: 'first_pet',
			raw_answer: 'เชียงใหม่'
		});

		const updated = fakeUsersDb['org.couchdb.user:0855554444'];
		expect(updated.password).toBe('PermanentPass123!');
		expect(updated.must_change_password).toBe(false);
		expect(updated.security_question).toBeDefined();
		expect(updated.security_question?.question_id).toBe('first_pet');
	});

	describe('security question reset: retired question and lockout (#1801)', () => {
		const NAME = '0866665555';
		const ANSWER = 'ข้าวปั้น';
		const NEW_PASSWORD = 'BrandNewPass123!';
		const usersKey = (name: string) => `org.couchdb.user:${name}`;
		const counter = (name = NAME) => couch.get('central_ops', securityResetAttemptId(name));
		const reset = (answer: string, name = NAME, password = NEW_PASSWORD, question = 'first_pet') =>
			verifySecurityQuestionAndResetPassword(name, question, answer, password);

		async function seedAccount(name = NAME, question_id = 'first_pet') {
			await createUser({
				name,
				password: 'InitialPassword1!',
				display_name: 'ทดสอบ',
				personnel_type: 'staff',
				organization: 'ปภ.',
				phone: name,
				roles: ['shelter:SH001', 'registration_staff'],
				security_question: {
					question_id,
					...hashSecurityAnswer(ANSWER),
					set_at: '2026-12-01T00:00:00.000Z'
				}
			});
		}

		afterEach(() => vi.useRealTimers());

		it('treats an account that stored birth_province as having no question', async () => {
			await seedAccount(NAME, 'birth_province');
			expect(await getSecurityQuestionChallenge(NAME)).toEqual({ found: true });
			expect(hasUsableSecurityQuestion(fakeUsersDb[usersKey(NAME)])).toBe(false);

			await expect(reset(ANSWER, NAME, NEW_PASSWORD, 'birth_province')).rejects.toMatchObject({
				code: 'VALIDATION'
			});
			expect(fakeUsersDb[usersKey(NAME)].password).toBe('InitialPassword1!');
			expect(counter()).toBeUndefined();
		});

		it('refuses to set birth_province again', async () => {
			await seedAccount();
			await expect(
				setupSecurityQuestionAndResetPassword({
					username: NAME,
					question_id: 'birth_province',
					raw_answer: 'สงขลา'
				})
			).rejects.toMatchObject({ code: 'VALIDATION' });
			expect(fakeUsersDb[usersKey(NAME)].security_question?.question_id).toBe('first_pet');
		});

		it('locks after 5 wrong answers, refuses the right one, and opens again later', async () => {
			vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-01T00:00:00.000Z') });
			await seedAccount();
			const before = JSON.stringify(fakeUsersDb);
			for (let i = 0; i < 5; i++) {
				await expect(reset('ผิด')).rejects.toMatchObject({ code: 'VALIDATION' });
			}
			await expect(reset(ANSWER)).rejects.toMatchObject({ code: 'TOO_MANY_ATTEMPTS' });
			// The login password and every other field stay as they were.
			expect(JSON.stringify(fakeUsersDb)).toBe(before);

			vi.setSystemTime(Date.now() + SECURITY_RESET_LOCK_MS);
			await reset(ANSWER);
			expect(fakeUsersDb[usersKey(NAME)].password).toBe(NEW_PASSWORD);
			expect(counter()).toBeUndefined();
		});

		it('does not hold a right answer against the account when saving the password fails', async () => {
			await seedAccount();
			for (let i = 0; i < 4; i++) {
				await expect(reset('ผิด')).rejects.toMatchObject({ code: 'VALIDATION' });
			}
			const adminRaw = vi.mocked(couchAdmin.adminRaw);
			const working = adminRaw.getMockImplementation()!;
			adminRaw.mockImplementation(async (path, method, body) =>
				method === 'PUT' && path.startsWith('/_users/')
					? { status: 500, data: { error: 'internal' } }
					: working(path, method, body)
			);
			await expect(reset(ANSWER)).rejects.toMatchObject({ code: 'INTERNAL' });

			adminRaw.mockImplementation(working);
			await reset(ANSWER);
			expect(fakeUsersDb[usersKey(NAME)].password).toBe(NEW_PASSWORD);
		});

		it('counts by account, whichever identifier was typed', async () => {
			await seedAccount();
			await seedAccount('0866664444');
			fakeUsersDb[usersKey(NAME)].phone = '0899990000';
			for (const id of [NAME, '0899990000', NAME, '0899990000', NAME]) {
				await expect(reset('ผิด', id)).rejects.toMatchObject({ code: 'VALIDATION' });
			}
			await expect(reset(ANSWER, '0899990000')).rejects.toMatchObject({
				code: 'TOO_MANY_ATTEMPTS'
			});
			await reset(ANSWER, '0866664444');
			expect(fakeUsersDb[usersKey('0866664444')].password).toBe(NEW_PASSWORD);
		});

		it('checks at most 5 answers when requests arrive together', async () => {
			await seedAccount();
			const results = await Promise.allSettled(Array.from({ length: 20 }, () => reset('ผิด')));
			const codes = results.map((r) => (r as PromiseRejectedResult).reason.code);
			expect(codes.filter((c) => c === 'VALIDATION')).toHaveLength(5);
			expect(codes.filter((c) => c === 'TOO_MANY_ATTEMPTS')).toHaveLength(15);
		});

		it('refuses a weak password before the answer, without using an attempt', async () => {
			await seedAccount();
			const errorOf = (answer: string) => reset(answer, NAME, 'weak').catch((e) => e.message);
			expect(await errorOf(ANSWER)).toBe(await errorOf('ผิด'));
			expect(counter()).toBeUndefined();
		});

		it('leaves no counter for an unknown account', async () => {
			await expect(reset('ผิด', '0800000000')).rejects.toMatchObject({ code: 'VALIDATION' });
			expect(couch.dbs.size).toBe(0);
		});
	});

	describe('Google MFA (CR-124)', () => {
		async function seedUser(name: string) {
			await createUser({
				name,
				password: 'Password123!',
				display_name: name,
				personnel_type: 'staff',
				phone: name,
				roles: ['shelter:SH001', 'registration_staff']
			});
		}

		it('links Google MFA and exposes summary flags', async () => {
			await seedUser('0810000001');
			await linkGoogleMfa('0810000001', {
				subject: 'google-sub-aaa',
				email: 'alice@example.com'
			});

			const doc = fakeUsersDb['org.couchdb.user:0810000001'];
			const google = getGoogleMfa(doc);
			expect(google?.type).toBe('google');
			expect(google?.subject).toBe('google-sub-aaa');
			expect(google?.email).toBe('alice@example.com');
			expect(google?.linked_at).toBeTruthy();
			expect(google?.verified_at).toBeTruthy();

			const caller = {
				name: 'sa01',
				roles: ['system_admin'],
				isSA: true,
				shelterCode: null
			};
			const listed = await listUsers(caller);
			const row = listed.find((u) => u.name === '0810000001');
			expect(row?.mfa_enrolled).toBe(true);
			expect(row?.mfa_google_email).toBe('alice@example.com');
		});

		it('rejects linking the same Google subject to another user (CONFLICT)', async () => {
			await seedUser('0810000002');
			await seedUser('0810000003');
			await linkGoogleMfa('0810000002', { subject: 'shared-sub', email: 'a@x.com' });

			await expect(
				linkGoogleMfa('0810000003', { subject: 'shared-sub', email: 'b@x.com' })
			).rejects.toMatchObject({ code: 'CONFLICT' });
		});

		it('rejects a second Google provider on the same user (CONFLICT)', async () => {
			await seedUser('0810000004');
			await linkGoogleMfa('0810000004', { subject: 'first-sub', email: 'one@x.com' });

			await expect(
				linkGoogleMfa('0810000004', { subject: 'second-sub', email: 'two@x.com' })
			).rejects.toMatchObject({ code: 'CONFLICT' });
		});

		it('unlinks Google MFA and clears summary enrollment', async () => {
			await seedUser('0810000005');
			await linkGoogleMfa('0810000005', { subject: 'unlink-sub', email: 'u@x.com' });
			await unlinkGoogleMfa('0810000005');

			const doc = fakeUsersDb['org.couchdb.user:0810000005'];
			expect(getGoogleMfa(doc)).toBeNull();
			expect(doc.mfa).toBeNull();

			const caller = {
				name: 'sa01',
				roles: ['system_admin'],
				isSA: true,
				shelterCode: null
			};
			const listed = await listUsers(caller);
			const row = listed.find((u) => u.name === '0810000005');
			expect(row?.mfa_enrolled).toBe(false);
			expect(row?.mfa_google_email).toBeNull();
		});

		it('updates verified_at on successful step-up touch', async () => {
			await seedUser('0810000006');
			await linkGoogleMfa('0810000006', { subject: 'touch-sub', email: 't@x.com' });
			const before = getGoogleMfa(fakeUsersDb['org.couchdb.user:0810000006'])!.verified_at;
			await new Promise((r) => setTimeout(r, 5));
			await touchGoogleMfaVerified('0810000006');
			const after = getGoogleMfa(fakeUsersDb['org.couchdb.user:0810000006'])!.verified_at;
			expect(after).toBeTruthy();
			expect(after! >= before!).toBe(true);
		});

		it('findUserByGoogleSubject returns the enrolled user or null', async () => {
			await seedUser('0810000007');
			await seedUser('0810000008');
			await linkGoogleMfa('0810000007', { subject: 'lookup-sub', email: 'l@x.com' });
			fakeUsersDb['org.couchdb.user:0810000008'].mfa = { providers: [] };

			const found = await findUserByGoogleSubject('lookup-sub');
			expect(found?.name).toBe('0810000007');
			expect(await findUserByGoogleSubject('unknown-sub')).toBeNull();
			expect(await findUserByGoogleSubject('')).toBeNull();
		});

		it('findUserByGoogleSubject ignores docs without a google provider', async () => {
			await seedUser('0810000009');
			fakeUsersDb['org.couchdb.user:0810000009'].mfa = { providers: [] };
			expect(await findUserByGoogleSubject('nope')).toBeNull();
		});
	});

	describe('ThaID MFA (CR-ThaID)', () => {
		async function seedUser(name: string) {
			fakeUsersDb[`org.couchdb.user:${name}`] = {
				_id: `org.couchdb.user:${name}`,
				_rev: '1-abc',
				name,
				type: 'user',
				roles: ['shelter:SH001', 'registration_staff'],
				display_name: 'เจ้าหน้าที่',
				phone: name
			};
		}

		it('links ThaID MFA and surfaces in user summary', async () => {
			await seedUser('0820000001');
			await linkThaidMfa('0820000001', {
				subject: 'thaid-sub-001',
				name: 'นาย ประชา สุขใจ',
				pid_masked: '1-xxxx-xxxxx-12-3'
			});

			const doc = fakeUsersDb['org.couchdb.user:0820000001'];
			const thaid = getThaidMfa(doc);
			expect(thaid).toMatchObject({
				type: 'thaid',
				subject: 'thaid-sub-001',
				name: 'นาย ประชา สุขใจ',
				pid_masked: '1-xxxx-xxxxx-12-3'
			});

			const caller = {
				name: 'sa01',
				roles: ['system_admin'],
				isSA: true,
				shelterCode: null
			};
			const listed = await listUsers(caller);
			const row = listed.find((u) => u.name === '0820000001');
			expect(row?.mfa_enrolled).toBe(true);
			expect(row?.mfa_thaid_name).toBe('นาย ประชา สุขใจ');
			expect(row?.mfa_thaid_pid_masked).toBe('1-xxxx-xxxxx-12-3');
		});

		it('allows linking both Google and ThaID on the same user', async () => {
			await seedUser('0820000002');
			await linkGoogleMfa('0820000002', { subject: 'google-sub-2', email: 'g2@x.com' });
			await linkThaidMfa('0820000002', {
				subject: 'thaid-sub-2',
				name: 'นางสาว สมศรี ดีงาม',
				pid_masked: '2-xxxx-xxxxx-45-6'
			});

			const doc = fakeUsersDb['org.couchdb.user:0820000002'];
			expect(getGoogleMfa(doc)?.subject).toBe('google-sub-2');
			expect(getThaidMfa(doc)?.subject).toBe('thaid-sub-2');

			const caller = {
				name: 'sa01',
				roles: ['system_admin'],
				isSA: true,
				shelterCode: null
			};
			const listed = await listUsers(caller);
			const row = listed.find((u) => u.name === '0820000002');
			expect(row?.mfa_enrolled).toBe(true);
			expect(row?.mfa_google_email).toBe('g2@x.com');
			expect(row?.mfa_thaid_name).toBe('นางสาว สมศรี ดีงาม');
			expect(row?.mfa_thaid_pid_masked).toBe('2-xxxx-xxxxx-45-6');
		});

		it('rejects linking the same ThaID subject to another user (CONFLICT)', async () => {
			await seedUser('0820000003');
			await seedUser('0820000004');
			await linkThaidMfa('0820000003', { subject: 'shared-thaid-sub' });

			await expect(
				linkThaidMfa('0820000004', { subject: 'shared-thaid-sub' })
			).rejects.toMatchObject({ code: 'CONFLICT' });
		});

		it('rejects a second ThaID provider on the same user (CONFLICT)', async () => {
			await seedUser('0820000005');
			await linkThaidMfa('0820000005', { subject: 'first-thaid-sub' });

			await expect(
				linkThaidMfa('0820000005', { subject: 'second-thaid-sub' })
			).rejects.toMatchObject({ code: 'CONFLICT' });
		});

		it('unlinks ThaID MFA and preserves Google MFA if present', async () => {
			await seedUser('0820000006');
			await linkGoogleMfa('0820000006', { subject: 'g-stay', email: 'stay@x.com' });
			await linkThaidMfa('0820000006', { subject: 't-remove' });

			await unlinkThaidMfa('0820000006');

			const doc = fakeUsersDb['org.couchdb.user:0820000006'];
			expect(getThaidMfa(doc)).toBeNull();
			expect(getGoogleMfa(doc)?.subject).toBe('g-stay');

			const caller = {
				name: 'sa01',
				roles: ['system_admin'],
				isSA: true,
				shelterCode: null
			};
			const listed = await listUsers(caller);
			const row = listed.find((u) => u.name === '0820000006');
			expect(row?.mfa_enrolled).toBe(true);
			expect(row?.mfa_google_email).toBe('stay@x.com');
			expect(row?.mfa_thaid_name).toBeNull();
		});

		it('unlinks ThaID MFA and clears enrollment when it was the only provider', async () => {
			await seedUser('0820000007');
			await linkThaidMfa('0820000007', { subject: 't-only' });
			await unlinkThaidMfa('0820000007');

			const doc = fakeUsersDb['org.couchdb.user:0820000007'];
			expect(getThaidMfa(doc)).toBeNull();
			expect(doc.mfa).toBeNull();
		});

		it('updates verified_at on touchThaidMfaVerified', async () => {
			await seedUser('0820000008');
			await linkThaidMfa('0820000008', { subject: 'touch-t-sub' });
			const before = getThaidMfa(fakeUsersDb['org.couchdb.user:0820000008'])!.verified_at;
			await new Promise((r) => setTimeout(r, 5));
			await touchThaidMfaVerified('0820000008');
			const after = getThaidMfa(fakeUsersDb['org.couchdb.user:0820000008'])!.verified_at;
			expect(after).toBeTruthy();
			expect(after! >= before!).toBe(true);
		});

		it('findUserByThaidSubject finds enrolled user or returns null', async () => {
			await seedUser('0820000009');
			await linkThaidMfa('0820000009', { subject: 'lookup-t-sub' });

			const found = await findUserByThaidSubject('lookup-t-sub');
			expect(found?.name).toBe('0820000009');
			expect(await findUserByThaidSubject('not-exist')).toBeNull();
			expect(await findUserByThaidSubject('')).toBeNull();
		});
	});

	describe('listAuditActors', () => {
		const put = (name: string, extra: Partial<FakeUserDoc>) => {
			fakeUsersDb[`org.couchdb.user:${name}`] = {
				_id: `org.couchdb.user:${name}`,
				_rev: '1-a',
				name,
				type: 'user',
				roles: [],
				...extra
			} as FakeUserDoc;
		};
		const names = async (scope?: string) => (await listAuditActors(scope)).map((a) => a.name);

		beforeEach(() => {
			vi.spyOn(couchAdmin, 'bootstrapAdminName').mockReturnValue('root');
			put('staff', { roles: ['shelter:SH001'], display_name: 'ข', phone: '0800000000' });
			put('left', { roles: ['shelter:SH001'], active: false, display_name: 'ก' });
			put('other', { roles: ['shelter:SH002', 'SH002:kitchen_staff'], display_name: 'ค' });
			put('sa', { roles: ['system_admin'], display_name: 'ง' });
		});

		it('lists the shelter accounts, inactive ones too, then the system admins', async () => {
			expect(await names('SH001')).toEqual(['left', 'staff', 'sa', 'root']);
		});

		it('lists only system admins for the central scope and everyone without a scope', async () => {
			expect(await names('_central')).toEqual(['sa', 'root']);
			expect(await names()).toEqual(['left', 'staff', 'other', 'sa', 'root']);
		});

		it('leaves the technical service accounts out of the unscoped list', async () => {
			put('public_writer', {});
			put('printing_service', {});
			expect(await names()).toEqual(['left', 'staff', 'other', 'sa', 'root']);
		});

		it('returns names only, never contact details', async () => {
			expect((await listAuditActors('SH001'))[1]).toEqual({ name: 'staff', display_name: 'ข' });
		});

		it('keeps only the system admins the shelter log names, when asked to', async () => {
			const acted = vi.fn(async (admins: readonly string[]) => new Set(admins.slice(0, 1)));
			expect((await listAuditActors('SH001', acted)).map((a) => a.name)).toEqual([
				'left',
				'staff',
				'sa'
			]);
			expect(acted).toHaveBeenCalledWith(['sa', 'root']);
		});
	});

	describe('listShelterStaffDirectory (incident handover, IL-P5)', () => {
		const put = (name: string, extra: Partial<FakeUserDoc>) => {
			fakeUsersDb[`org.couchdb.user:${name}`] = {
				_id: `org.couchdb.user:${name}`,
				_rev: '1-a',
				name,
				type: 'user',
				roles: [],
				...extra
			} as FakeUserDoc;
		};

		it('returns active staff with a capability in the shelter, excluding volunteers', async () => {
			put('staff_a', { roles: ['shelter:SH001', 'SH001:kitchen_staff'], display_name: 'ก' });
			put('legacy_b', { roles: ['shelter:SH001', 'registration_staff'] });
			put('vol_c', {
				roles: ['shelter:SH001', 'SH001:registration_staff'],
				personnel_type: 'volunteer'
			});
			put('scope_only', { roles: ['shelter:SH001'] });
			put('inactive', { roles: ['shelter:SH001', 'SH001:medical_staff'], active: false });
			put('other', { roles: ['shelter:SH002', 'SH002:kitchen_staff'] });

			const names = (await listShelterStaffDirectory('SH001')).map((s) => s.name).sort();
			expect(names).toEqual(['legacy_b', 'staff_a']);
		});

		it('filters by capabilities when given, default stays unfiltered', async () => {
			put('sec', { roles: ['shelter:SH001', 'SH001:security_officer'] });
			put('mgr', { roles: ['shelter:SH001', 'SH001:shelter_manager'] });
			put('kit', { roles: ['shelter:SH001', 'SH001:kitchen_staff'] });
			put('sec_other', { roles: ['shelter:SH002', 'SH002:security_officer'] });

			const names = (
				await listShelterStaffDirectory('SH001', {
					capabilities: ['security_officer', 'shelter_manager']
				})
			)
				.map((s) => s.name)
				.sort();
			expect(names).toEqual(['mgr', 'sec']);
			expect(await listShelterStaffDirectory('SH001')).toHaveLength(3);
		});
	});

	describe('updateOwnProfile', () => {
		function seedProfileUser(name: string) {
			fakeUsersDb[`org.couchdb.user:${name}`] = {
				_id: `org.couchdb.user:${name}`,
				_rev: '1-abc',
				name,
				type: 'user',
				roles: ['shelter:SH001', 'registration_staff'],
				display_name: 'เดิม',
				phone: '0811111111',
				email: 'old@example.com',
				organization: 'ปภ. เดิม',
				position: 'เจ้าหน้าที่',
				personnel_type: 'staff'
			};
		}

		it('updates allowed soft fields and trims values', async () => {
			seedProfileUser('0812222222');
			const summary = await updateOwnProfile('0812222222', {
				display_name: '  สมชาย ใจดี  ',
				phone: ' 0899999999 ',
				email: ' new@example.com ',
				organization: ' ปภ. ใหม่ ',
				position: ' หัวหน้ากะ '
			});

			const saved = fakeUsersDb['org.couchdb.user:0812222222'];
			expect(saved.display_name).toBe('สมชาย ใจดี');
			expect(saved.phone).toBe('0899999999');
			expect(saved.email).toBe('new@example.com');
			expect(saved.organization).toBe('ปภ. ใหม่');
			expect(saved.position).toBe('หัวหน้ากะ');
			expect(saved.roles).toEqual(['shelter:SH001', 'registration_staff']);
			expect(summary.display_name).toBe('สมชาย ใจดี');
		});

		it('rejects restricted keys such as roles and password', async () => {
			seedProfileUser('0813333333');
			await expect(
				updateOwnProfile('0813333333', {
					display_name: 'ok',
					roles: ['system_admin']
				} as never)
			).rejects.toMatchObject({
				code: 'VALIDATION',
				message: expect.stringContaining('roles')
			} satisfies Partial<ServiceError>);

			expect(fakeUsersDb['org.couchdb.user:0813333333'].roles).toEqual([
				'shelter:SH001',
				'registration_staff'
			]);
		});

		it('rejects staff_token_hash and volunteer_id and leaves the stored hash unchanged', async () => {
			seedProfileUser('0816666666');
			const key = 'org.couchdb.user:0816666666';
			const hash = 'cd'.repeat(32);
			fakeUsersDb[key].staff_token_hash = hash;

			await expect(
				updateOwnProfile('0816666666', {
					display_name: 'ok',
					staff_token_hash: 'ef'.repeat(32),
					volunteer_id: 'vol:abc'
				} as never)
			).rejects.toMatchObject({
				code: 'VALIDATION',
				message: expect.stringContaining('staff_token_hash')
			} satisfies Partial<ServiceError>);

			expect(fakeUsersDb[key].staff_token_hash).toBe(hash);
			expect(fakeUsersDb[key].volunteer_id).toBeUndefined();
		});

		it('rejects empty display_name after trim', async () => {
			seedProfileUser('0814444444');
			await expect(updateOwnProfile('0814444444', { display_name: '   ' })).rejects.toMatchObject({
				code: 'VALIDATION'
			});
		});

		it('clears optional fields when empty string is sent', async () => {
			seedProfileUser('0815555555');
			const summary = await updateOwnProfile('0815555555', {
				email: '',
				organization: null,
				position: '  ',
				phone: ''
			});
			const saved = fakeUsersDb['org.couchdb.user:0815555555'];
			expect(saved.email).toBeNull();
			expect(saved.organization).toBeNull();
			expect(saved.position).toBeNull();
			expect(saved.phone).toBeNull();
			expect(summary.phone).toBeNull();
			expect(summary.email).toBeNull();
		});

		it('throws when user doc is missing', async () => {
			await expect(updateOwnProfile('missing-user', { display_name: 'x' })).rejects.toMatchObject({
				code: 'VALIDATION'
			});
		});
	});

	describe('updateUser staff card', () => {
		it('keeps staff_token_hash when display_name and roles change', async () => {
			const sa = { name: 'sa01', roles: ['system_admin'], isSA: true, shelterCode: null };
			await createUser({
				name: 'staff01',
				password: 'Password123!',
				display_name: 'Before',
				personnel_type: 'staff',
				roles: ['shelter:SH001', 'registration_staff']
			});
			const hash = fakeUsersDb['org.couchdb.user:staff01'].staff_token_hash;
			expect(hash).toMatch(/^[0-9a-f]{64}$/);

			await updateUser(
				'staff01',
				{ display_name: 'After', roles: ['shelter:SH001', 'triage_staff'] },
				sa,
				noCheck
			);

			const saved = fakeUsersDb['org.couchdb.user:staff01'];
			expect(saved.display_name).toBe('After');
			expect(saved.staff_token_hash).toBe(hash);
		});
	});

	describe('updateUser shelter scope (#672)', () => {
		const sm = {
			name: 'sm01',
			roles: ['shelter:SH001', 'shelter_manager'],
			isSA: false,
			shelterCode: 'SH001'
		};
		const sa = { name: 'sa01', roles: ['system_admin'], isSA: true, shelterCode: null };
		const key = (n: string) => `org.couchdb.user:${n}`;

		async function seed(name: string, roles: string[]) {
			await createUser({
				name,
				password: 'Password123!',
				display_name: name,
				personnel_type: 'staff',
				phone: name,
				roles
			});
		}

		it('forbids an SM from changing password/active/contact of a user outside the shelter', async () => {
			await seed('0820000001', ['shelter:SH002', 'registration_staff']);
			const before = structuredClone(fakeUsersDb[key('0820000001')]);
			for (const input of [
				{ password: 'NewPassword123!' },
				{ active: false },
				{ phone: '0899999999' },
				{ email: 'x@example.com' },
				{ display_name: 'hijacked' },
				{ must_change_password: true }
			]) {
				await expect(updateUser('0820000001', input, sm, noCheck)).rejects.toMatchObject({
					code: 'FORBIDDEN'
				});
			}
			expect(fakeUsersDb[key('0820000001')]).toEqual(before);
		});

		it('forbids an SM from editing an SM of another shelter', async () => {
			await seed('0820000002', ['shelter:SH002', 'shelter_manager']);
			await expect(
				updateUser('0820000002', { password: 'NewPassword123!' }, sm, noCheck)
			).rejects.toMatchObject({ code: 'FORBIDDEN' });
			await expect(updateUser('0820000002', { active: false }, sm, noCheck)).rejects.toMatchObject({
				code: 'FORBIDDEN'
			});
		});

		it('rejects a mixed roles + other-field request on an outside user without applying roles', async () => {
			await seed('0820000003', ['shelter:SH002', 'registration_staff']);
			await expect(
				updateUser(
					'0820000003',
					{ roles: ['shelter:SH001', 'registration_staff'], password: 'NewPassword123!' },
					sm,
					noCheck
				)
			).rejects.toMatchObject({ code: 'FORBIDDEN' });
			expect(fakeUsersDb[key('0820000003')].roles).toEqual(['shelter:SH002', 'registration_staff']);
		});

		it('still lets an SM add an outside staff into the shelter via roles only', async () => {
			await seed('0820000004', ['shelter:SH002', 'registration_staff']);
			await updateUser('0820000004', { roles: ['shelter:SH001', 'triage_staff'] }, sm, noCheck);
			const roles = fakeUsersDb[key('0820000004')].roles;
			expect(roles).toContain('shelter:SH001');
			expect(roles).toContain('shelter:SH002');
		});

		it('lets an SM edit fields of a user inside the shelter', async () => {
			await seed('0820000005', ['shelter:SH001', 'registration_staff']);
			await updateUser(
				'0820000005',
				{ display_name: 'renamed', active: false, email: 'in@example.com' },
				sm,
				noCheck
			);
			const doc = fakeUsersDb[key('0820000005')];
			expect(doc.display_name).toBe('renamed');
			expect(doc.active).toBe(false);
			expect(doc.email).toBe('in@example.com');
		});

		it('leaves SA unrestricted', async () => {
			await seed('0820000006', ['shelter:SH002', 'registration_staff']);
			await updateUser('0820000006', { active: false, phone: '0877777777' }, sa, noCheck);
			const doc = fakeUsersDb[key('0820000006')];
			expect(doc.active).toBe(false);
			expect(doc.phone).toBe('0877777777');
		});

		it('merges an existing user from another shelter via createOrMergeUser', async () => {
			await seed('0820000007', ['shelter:SH002', 'registration_staff']);
			const result = await createOrMergeUser(
				{
					name: '0820000007',
					password: 'Password123!',
					display_name: 'Existing Staff',
					personnel_type: 'staff',
					roles: ['shelter:SH001', 'triage_staff']
				},
				sm,
				noCheck
			);
			expect(result.merged).toBe(true);
			const doc = fakeUsersDb[key('0820000007')];
			expect(doc.roles).toContain('shelter:SH001');
			expect(doc.roles).toContain('shelter:SH002');
			expect(doc.display_name).toBe('0820000007');
		});

		it('merges an existing user in the same shelter via createOrMergeUser without overwriting profile', async () => {
			await seed('0820000008', ['shelter:SH001', 'registration_staff']);
			const result = await createOrMergeUser(
				{
					name: '0820000008',
					password: 'Password123!',
					display_name: 'Attempted Overwrite',
					personnel_type: 'staff',
					roles: ['shelter:SH001', 'triage_staff']
				},
				sm,
				noCheck
			);
			expect(result.merged).toBe(true);
			const doc = fakeUsersDb[key('0820000008')];
			expect(doc.roles).toContain('shelter:SH001');
			expect(doc.display_name).toBe('0820000008');
		});
	});
	describe('multi-shelter manager works in the active shelter (#477)', () => {
		// Manages SH001 and SH002; the request resolved SH002 (not the first shelter).
		const inSh002 = {
			name: 'sm02',
			roles: ['shelter:SH001', 'SH001:shelter_manager', 'shelter:SH002', 'SH002:shelter_manager'],
			isSA: false,
			shelterCode: 'SH002'
		};
		const key = (n: string) => `org.couchdb.user:${n}`;

		async function seed(name: string, roles: string[]) {
			await createUser({
				name,
				password: 'Password123!',
				display_name: name,
				personnel_type: 'staff',
				phone: name,
				roles
			});
		}

		it('lists only the users of the shelter they work in', async () => {
			await seed('0830000001', ['shelter:SH001', 'registration_staff']);
			await seed('0830000002', ['shelter:SH002', 'registration_staff']);
			const names = (await listUsers(inSh002)).map((u) => u.name);
			expect(names).toContain('0830000002');
			expect(names).not.toContain('0830000001');
		});

		it('edits a user of the active shelter, and refuses one of another managed shelter', async () => {
			await seed('0830000003', ['shelter:SH002', 'registration_staff']);
			await seed('0830000004', ['shelter:SH001', 'registration_staff']);
			await updateUser('0830000003', { display_name: 'renamed' }, inSh002, noCheck);
			expect(fakeUsersDb[key('0830000003')].display_name).toBe('renamed');
			await expect(
				updateUser('0830000004', { display_name: 'hijacked' }, inSh002, noCheck)
			).rejects.toMatchObject({ code: 'FORBIDDEN' });
			expect(fakeUsersDb[key('0830000004')].display_name).toBe('0830000004');
		});

		it('removes only the active shelter assignment on delete', async () => {
			await seed('0830000005', [
				'shelter:SH001',
				'SH001:registration_staff',
				'shelter:SH002',
				'SH002:triage_staff'
			]);
			await deleteUser('0830000005', inSh002);
			const roles = fakeUsersDb[key('0830000005')].roles;
			expect(roles).toContain('shelter:SH001');
			expect(roles).not.toContain('shelter:SH002');
		});

		it('refuses to make permanent a grant of a shelter they are not working in', async () => {
			await seed('0830000006', ['shelter:SH002', 'registration_staff']);
			await expect(
				updateUser(
					'0830000006',
					{ permanent_roles: ['SH001:registration_staff'] },
					inSh002,
					noCheck
				)
			).rejects.toMatchObject({ code: 'FORBIDDEN' });
		});

		it('merges an existing account into the active shelter, not the first', async () => {
			await seed('0830000007', ['shelter:SH003', 'registration_staff']);
			await createOrMergeUser(
				{
					name: '0830000007',
					password: 'Password123!',
					display_name: 'Existing',
					personnel_type: 'staff',
					roles: ['shelter:SH002', 'triage_staff']
				},
				inSh002,
				noCheck
			);
			const roles = fakeUsersDb[key('0830000007')].roles;
			expect(roles).toContain('shelter:SH002');
			expect(roles).not.toContain('shelter:SH001');
		});

		it('refuses another manager of a shelter they manage, even outside the active one', async () => {
			// U manages SH001 and is only staff in SH002, where the caller works (PR #1523 review).
			await seed('0830000008', [
				'shelter:SH001',
				'SH001:shelter_manager',
				'shelter:SH002',
				'SH002:registration_staff'
			]);
			const before = fakeUsersDb[key('0830000008')].password;
			await expect(
				updateUser('0830000008', { password: 'Taken-Over-123!' }, inSh002, noCheck)
			).rejects.toMatchObject({ code: 'FORBIDDEN' });
			await expect(deleteUser('0830000008', inSh002)).rejects.toMatchObject({
				code: 'FORBIDDEN'
			});
			expect(fakeUsersDb[key('0830000008')].password).toBe(before);
			expect(fakeUsersDb[key('0830000008')].roles).toContain('shelter:SH002');
		});

		it('refuses a manager of any other shelter, even when the caller manages only one', async () => {
			// B1 (PR #1523 review 2): M manages SH002 alone; U manages SH001 and is staff in SH002.
			const onlySh002 = {
				name: 'sm-only-02',
				roles: ['shelter:SH002', 'SH002:shelter_manager'],
				isSA: false,
				shelterCode: 'SH002'
			};
			await seed('0830000009', [
				'shelter:SH001',
				'SH001:shelter_manager',
				'shelter:SH002',
				'SH002:registration_staff'
			]);
			const doc = fakeUsersDb[key('0830000009')];
			doc.mfa = {
				providers: [{ type: 'google', subject: 'g-1', linked_at: '2026-11-01T00:00:00Z' }]
			};
			const before = structuredClone(doc);

			await expect(
				updateUser('0830000009', { password: 'Taken-Over-123!' }, onlySh002, noCheck)
			).rejects.toMatchObject({ code: 'FORBIDDEN' });
			await expect(resetUserPasswordByAdmin('0830000009', onlySh002)).rejects.toMatchObject({
				code: 'FORBIDDEN'
			});
			await expect(unlinkGoogleMfa('0830000009', onlySh002)).rejects.toMatchObject({
				code: 'FORBIDDEN'
			});
			expect(fakeUsersDb[key('0830000009')]).toEqual(before);
		});

		it('refuses relinking an account to a volunteer profile another account holds', async () => {
			await createUser({
				name: 'vol-c@example.com',
				password: 'Password123!',
				display_name: 'Vol C',
				personnel_type: 'volunteer',
				volunteer_id: 'volunteer:02VOL',
				roles: ['shelter:SH001', 'SH001:registration_staff']
			});
			await seed('0830000010', ['shelter:SH002', 'registration_staff']);
			await expect(
				updateUser('0830000010', { volunteer_id: 'volunteer:02VOL' }, inSh002, noCheck)
			).rejects.toMatchObject({ code: 'CONFLICT' });
			expect(fakeUsersDb[key('0830000010')].volunteer_id).not.toBe('volunteer:02VOL');
		});

		it('refuses a second account for a volunteer profile linked in another shelter', async () => {
			await createUser({
				name: 'vol-a@example.com',
				password: 'Password123!',
				display_name: 'Vol',
				personnel_type: 'volunteer',
				volunteer_id: 'volunteer:01VOL',
				roles: ['shelter:SH001', 'SH001:registration_staff']
			});
			await expect(
				createOrMergeUser(
					{
						name: 'vol-b@example.com',
						password: 'Password123!',
						display_name: 'Vol',
						personnel_type: 'volunteer',
						volunteer_id: 'volunteer:01VOL',
						roles: ['shelter:SH002', 'SH002:registration_staff']
					},
					inSh002,
					noCheck
				)
			).rejects.toMatchObject({ code: 'CONFLICT' });
			expect(fakeUsersDb[key('vol-b@example.com')]).toBeUndefined();
		});
	});

	describe('per-user sign-in actions in the active shelter (CR-276 FR-10/14, #1560)', () => {
		const inSh002 = {
			name: 'sm02',
			roles: ['shelter:SH001', 'SH001:shelter_manager', 'shelter:SH002', 'SH002:shelter_manager'],
			isSA: false,
			shelterCode: 'SH002'
		};
		const onlySh002 = {
			name: 'sm-only-02',
			roles: ['shelter:SH002', 'SH002:shelter_manager'],
			isSA: false,
			shelterCode: 'SH002'
		};
		const sa = { name: 'admin', roles: ['system_admin'], isSA: true, shelterCode: null };
		const key = (n: string) => `org.couchdb.user:${n}`;
		const googleAndThaid = {
			providers: [
				{ type: 'google' as const, subject: 'g-1', linked_at: '2026-11-01T00:00:00Z' },
				{ type: 'thaid' as const, subject: 't-1', linked_at: '2026-11-01T00:00:00Z' }
			]
		};

		async function seed(name: string, roles: string[], extra: Partial<FakeUserDoc> = {}) {
			await createUser({
				name,
				password: 'Password123!',
				display_name: name,
				personnel_type: 'staff',
				phone: name,
				roles
			});
			Object.assign(fakeUsersDb[key(name)], { mfa: googleAndThaid, ...extra });
		}

		const actions = [
			['reset password', (n: string, c: typeof inSh002) => resetUserPasswordByAdmin(n, c)],
			['unlink Google MFA', (n: string, c: typeof inSh002) => unlinkGoogleMfa(n, c)],
			['unlink ThaID MFA', (n: string, c: typeof inSh002) => unlinkThaidMfa(n, c)]
		] as const;

		it.each(actions)('lets them %s for staff of SH002', async (_label, act) => {
			await seed('0840000001', ['shelter:SH002', 'SH002:registration_staff']);
			const before = structuredClone(fakeUsersDb[key('0840000001')]);
			await act('0840000001', inSh002);
			expect(fakeUsersDb[key('0840000001')]).not.toEqual(before);
		});

		it.each(actions)(
			'answers %s on staff of only SH001 exactly like an unknown account',
			async (_label, act) => {
				await seed('0840000002', ['shelter:SH001', 'SH001:registration_staff']);
				const before = structuredClone(fakeUsersDb[key('0840000002')]);

				const outside = await act('0840000002', inSh002).catch((e: ServiceError) => e);
				const unknown = await act('0849999999', inSh002).catch((e: ServiceError) => e);

				expect(outside).toBeInstanceOf(ServiceError);
				expect({ ...(outside as ServiceError) }).toEqual({ ...(unknown as ServiceError) });
				expect(outside).toMatchObject({ code: 'NOT_FOUND', message: 'ไม่พบผู้ใช้' });
				expect((outside as ServiceError).message).toBe((unknown as ServiceError).message);
				expect(fakeUsersDb[key('0840000002')]).toEqual(before);
			}
		);

		it.each(actions)('answers %s on the bootstrap admin as not found', async (_label, act) => {
			// createUser refuses `_admin`, so place the doc directly.
			await seed('0840000003', ['shelter:SH002', 'SH002:registration_staff']);
			fakeUsersDb[key('0840000003')].roles.unshift('_admin');
			await expect(act('0840000003', inSh002)).rejects.toMatchObject({ code: 'NOT_FOUND' });
		});

		it.each(actions)(
			'refuses to %s for staff pulled in from a shelter the caller does not manage',
			async (_label, act) => {
				await seed('0840000004', [
					'shelter:SH001',
					'SH001:registration_staff',
					'shelter:SH002',
					'SH002:registration_staff'
				]);
				const before = structuredClone(fakeUsersDb[key('0840000004')]);
				await expect(act('0840000004', onlySh002)).rejects.toMatchObject({ code: 'FORBIDDEN' });
				expect(fakeUsersDb[key('0840000004')]).toEqual(before);

				// A manager of both shelters may.
				await act('0840000004', inSh002);
				expect(fakeUsersDb[key('0840000004')]).not.toEqual(before);
			}
		);

		it('keeps answering a system admin 422 for an unknown account', async () => {
			await expect(resetUserPasswordByAdmin('0849999999', sa)).rejects.toMatchObject({
				code: 'VALIDATION'
			});
		});

		it.each([
			['password', { password: 'Taken-Over-123!' }],
			['must_change_password', { must_change_password: true }]
		])('refuses a manager sending %s on update, with no write', async (_label, input) => {
			await seed('0840000005', ['shelter:SH002', 'SH002:registration_staff']);
			const before = structuredClone(fakeUsersDb[key('0840000005')]);
			await expect(updateUser('0840000005', input, onlySh002, noCheck)).rejects.toMatchObject({
				code: 'FORBIDDEN'
			});
			expect(fakeUsersDb[key('0840000005')]).toEqual(before);
		});

		it('refuses "pull into my shelter, then set the password" in one update', async () => {
			await seed('0840000006', ['shelter:SH001', 'SH001:registration_staff']);
			const before = structuredClone(fakeUsersDb[key('0840000006')]);
			await expect(
				updateUser(
					'0840000006',
					{
						roles: ['shelter:SH002', 'SH002:registration_staff'],
						password: 'Taken-Over-123!'
					},
					onlySh002,
					noCheck
				)
			).rejects.toMatchObject({ code: 'FORBIDDEN' });
			expect(fakeUsersDb[key('0840000006')]).toEqual(before);
		});

		it('still lets a system admin set a password on update', async () => {
			await seed('0840000007', ['shelter:SH002', 'SH002:registration_staff']);
			const before = fakeUsersDb[key('0840000007')].password;
			await updateUser('0840000007', { password: 'New-Password-123!' }, sa, noCheck);
			expect(fakeUsersDb[key('0840000007')].password).not.toBe(before);
		});
	});

	describe('edge_shelters + soft delete (CR-171)', () => {
		const sa = { name: 'root-sa', roles: ['system_admin'], isSA: true, shelterCode: null };
		const manager = (code: string) => ({
			name: `mgr-${code}`,
			roles: [`shelter:${code}`, `${code}:shelter_manager`],
			isSA: false,
			shelterCode: code
		});
		const idOf = (name: string) => `org.couchdb.user:${name}`;
		const base = {
			password: 'Password123!',
			display_name: 'Staff'
		};

		it('createUser seeds edge_shelters; update appends and never removes', async () => {
			await createUser({ ...base, name: 'e1', roles: ['shelter:SH001', 'registration_staff'] });
			expect(fakeUsersDb[idOf('e1')].edge_shelters).toEqual(['SH001']);

			await updateUser('e1', { roles: ['shelter:SH001', 'shelter:SH002'] }, sa, noCheck);
			expect(fakeUsersDb[idOf('e1')].edge_shelters).toEqual(['SH001', 'SH002']);

			await updateUser('e1', { roles: ['shelter:SH002'] }, sa, noCheck);
			expect(fakeUsersDb[idOf('e1')].edge_shelters).toEqual(['SH001', 'SH002']);
		});

		it('manager strip keeps edge_shelters and does not soft delete when shelters remain', async () => {
			await createUser({
				...base,
				name: 'e2',
				roles: [
					'shelter:SH001',
					'shelter:SH002',
					'SH001:registration_staff',
					'SH002:registration_staff'
				]
			});
			await deleteUser('e2', manager('SH001'));
			const saved = fakeUsersDb[idOf('e2')];
			expect(saved.roles).toContain('shelter:SH002');
			expect(saved.roles).not.toContain('shelter:SH001');
			expect(saved.edge_shelters).toEqual(['SH001', 'SH002']);
			expect(saved.deleted_at ?? null).toBeNull();
		});

		it('pre-backfill doc (no edge_shelters) records the shelter being removed', async () => {
			fakeUsersDb[idOf('legacy')] = {
				_id: idOf('legacy'),
				_rev: '1-a',
				name: 'legacy',
				type: 'user',
				roles: ['shelter:SH001', 'shelter:SH002', 'SH001:registration_staff']
			};
			await updateUser('legacy', { roles: ['shelter:SH002'] }, sa, noCheck);
			expect(fakeUsersDb[idOf('legacy')].edge_shelters).toEqual(['SH001', 'SH002']);

			fakeUsersDb[idOf('legacy2')] = {
				_id: idOf('legacy2'),
				_rev: '1-a',
				name: 'legacy2',
				type: 'user',
				roles: [
					'shelter:SH001',
					'shelter:SH002',
					'SH001:registration_staff',
					'SH002:registration_staff'
				]
			};
			await deleteUser('legacy2', manager('SH001'));
			expect(fakeUsersDb[idOf('legacy2')].edge_shelters).toEqual(['SH001', 'SH002']);
		});

		it('SA delete soft-deletes (PUT, never DELETE) and keeps PII + edge_shelters', async () => {
			await createUser({
				...base,
				name: 'e3',
				phone: '0811111111',
				roles: ['shelter:SH001', 'registration_staff']
			});
			const spy = vi.mocked(couchAdmin.adminRaw);
			spy.mockClear();
			await deleteUser('e3', sa);

			expect(spy.mock.calls.some(([, method]) => method === 'DELETE')).toBe(false);
			const saved = fakeUsersDb[idOf('e3')];
			expect(saved).toBeDefined();
			expect(saved.roles).toEqual([]);
			expect(saved.shelter_id).toBeNull();
			expect(saved.active).toBe(false);
			expect(saved.deleted_by).toBe('root-sa');
			expect(Date.parse(saved.deleted_at as string)).not.toBeNaN();
			expect(saved.edge_shelters).toEqual(['SH001']);
			expect(saved.phone).toBe('0811111111');
			expect(saved.password).toMatch(/^[0-9a-f]{64}$/);
		});

		it('manager removing the last shelter soft-deletes', async () => {
			await createUser({ ...base, name: 'e4', roles: ['shelter:SH001', 'registration_staff'] });
			await deleteUser('e4', manager('SH001'));
			const saved = fakeUsersDb[idOf('e4')];
			expect(saved.roles).toEqual([]);
			expect(saved.deleted_by).toBe('mgr-SH001');
			expect(saved.edge_shelters).toEqual(['SH001']);
		});

		it('deleted users are hidden from list, phone checks and mutations', async () => {
			await createUser({
				...base,
				name: 'e5',
				phone: '0822222222',
				roles: ['shelter:SH001', 'registration_staff']
			});
			await deleteUser('e5', sa);

			expect((await listUsers(sa)).map((u) => u.name)).not.toContain('e5');
			expect(await findUserNameByPhone('0822222222')).toBeNull();
			await expect(resetUserPasswordByAdmin('e5', sa)).rejects.toMatchObject({
				code: 'VALIDATION'
			});
			await expect(updateUser('e5', { display_name: 'x' }, sa, noCheck)).rejects.toMatchObject({
				code: 'VALIDATION'
			});
			await expect(deleteUser('e5', sa)).rejects.toMatchObject({ code: 'VALIDATION' });
			// phone is free again for another account
			await expect(
				createUser({ ...base, name: 'other', phone: '0822222222', roles: ['shelter:SH001'] })
			).resolves.toBeUndefined();
		});

		it('deleted SA is not counted by the last-SA guard', async () => {
			await createUser({ ...base, name: 'sa-a', roles: ['system_admin'] });
			await createUser({ ...base, name: 'sa-b', roles: ['system_admin'] });
			// Seed the deleted doc still carrying system_admin so only the deleted_at filter keeps it out.
			fakeUsersDb[idOf('sa-b')] = {
				...fakeUsersDb[idOf('sa-b')],
				deleted_at: '2026-11-01T00:00:00.000Z'
			};
			await expect(deleteUser('sa-a', sa)).rejects.toMatchObject({ code: 'FORBIDDEN' });
		});

		const DELETED_MSG = 'ชื่อผู้ใช้นี้เคยถูกใช้และถูกลบไปแล้ว กรุณาใช้ชื่ออื่น';

		it('createUser on a soft-deleted name conflicts and leaves the doc untouched', async () => {
			await createUser({ ...base, name: 'e6', roles: ['shelter:SH001', 'registration_staff'] });
			await deleteUser('e6', sa);
			const before = structuredClone(fakeUsersDb[idOf('e6')]);

			await expect(
				createUser({ ...base, name: 'e6', roles: ['shelter:SH002', 'registration_staff'] })
			).rejects.toMatchObject({ code: 'CONFLICT', message: DELETED_MSG });

			const after = fakeUsersDb[idOf('e6')];
			expect(after).toEqual(before);
			expect(after._rev).toBe(before._rev);
			expect(after.deleted_at).toBeTruthy();
			expect(after.roles).toEqual([]);
		});

		it('createUser on a live name conflicts with the "already exists" message', async () => {
			await createUser({ ...base, name: 'e7', roles: ['shelter:SH001'] });
			const err = await createUser({ ...base, name: 'e7', roles: ['shelter:SH001'] }).catch(
				(e: unknown) => e
			);
			expect(err).toMatchObject({ code: 'CONFLICT', message: 'User "e7" already exists' });
		});

		it('manager createOrMergeUser on a soft-deleted name rejects and leaves the doc untouched', async () => {
			await createUser({ ...base, name: 'e9', roles: ['shelter:SH001', 'registration_staff'] });
			await deleteUser('e9', sa);
			const before = structuredClone(fakeUsersDb[idOf('e9')]);

			await expect(
				createOrMergeUser(
					{ ...base, name: 'e9', roles: ['shelter:SH002', 'registration_staff'] },
					manager('SH002'),
					noCheck
				)
			).rejects.toMatchObject({ code: 'CONFLICT', message: DELETED_MSG });
			expect(fakeUsersDb[idOf('e9')]).toEqual(before);
		});

		it('createUser keeps role_grants together with edge_shelters and null soft-delete fields', async () => {
			const grant = {
				shelter_code: 'SH001',
				role: 'kitchen_staff',
				expires_at: '2026-12-31T16:59:59.999Z',
				granted_by: 'mgr-SH001',
				granted_at: '2026-11-01T00:00:00.000Z'
			};
			await createUser({
				...base,
				name: 'g1',
				roles: ['shelter:SH001', 'registration_staff'],
				role_grants: [grant]
			});
			const saved = fakeUsersDb[idOf('g1')];
			expect(saved.role_grants).toEqual([grant]);
			expect(saved.edge_shelters).toEqual(['SH001']);
			expect(saved.deleted_at ?? null).toBeNull();
			expect(saved.deleted_by ?? null).toBeNull();
		});

		it('getDisplayNames omits soft-deleted users', async () => {
			await createUser({
				...base,
				name: 'dn-live',
				display_name: 'Live Name',
				roles: ['shelter:SH001']
			});
			await createUser({
				...base,
				name: 'dn-gone',
				display_name: 'Gone Name',
				roles: ['shelter:SH001']
			});
			await deleteUser('dn-gone', sa);
			const names = await getDisplayNames(['dn-live', 'dn-gone', 'dn-missing']);
			expect([...names.entries()]).toEqual([['dn-live', 'Live Name']]);
		});

		it('revokeCoordinatorGrant name lookup (storedUserName) skips a soft-deleted case-variant', async () => {
			const grant = {
				shelter_code: 'SH001',
				role: 'kitchen_staff',
				expires_at: '2099-12-31T16:59:59.999Z',
				granted_by: 'mgr-SH001',
				granted_at: '2026-11-01T00:00:00.000Z'
			};
			// A soft-deleted account and a live legacy account whose names differ only in case.
			await createUser({ ...base, name: 'CaseUser', roles: ['shelter:SH001'] });
			await deleteUser('CaseUser', sa);
			await createUser({
				...base,
				name: 'CASEUSER',
				roles: ['shelter:SH001', 'SH001:kitchen_staff'],
				volunteer_id: 'vol:1',
				role_grants: [grant]
			});

			await revokeCoordinatorGrant({
				name: 'caseuser',
				volunteer_id: 'vol:1',
				shelter_code: 'SH001',
				role: 'kitchen_staff',
				actor: 'coord'
			});

			// The live doc was resolved (not the deleted one) and had its grant revoked.
			expect(fakeUsersDb[idOf('CASEUSER')].role_grants ?? []).toEqual([]);
			expect(fakeUsersDb[idOf('CaseUser')].deleted_at).toBeTruthy();
		});

		it('re-creating the exact name of a soft-deleted account stays reserved', async () => {
			await createUser({ ...base, name: 'e10', roles: ['shelter:SH001'] });
			await deleteUser('e10', sa);
			await expect(
				createUser({ ...base, name: 'e10', roles: ['shelter:SH001'] })
			).rejects.toMatchObject({ code: 'CONFLICT', message: DELETED_MSG });
		});

		it('findUserBy*Subject ignore deleted accounts', async () => {
			await createUser({ ...base, name: 'e8', roles: ['shelter:SH001'] });
			await linkGoogleMfa('e8', { subject: 'g-sub-8' });
			await deleteUser('e8', sa);
			expect(await findUserByGoogleSubject('g-sub-8')).toBeNull();
		});
	});

	describe('repl:* replication accounts (#1298 FR-5)', () => {
		const sa = { name: 'root-sa', roles: ['system_admin'], isSA: true, shelterCode: null };
		const replId = 'org.couchdb.user:repl_sh001_ab12cd34';

		beforeEach(() => {
			fakeUsersDb[replId] = {
				_id: replId,
				_rev: '1-a',
				name: 'repl_sh001_ab12cd34',
				type: 'user',
				roles: ['repl:SH001']
			};
			fakeUsersDb['org.couchdb.user:normal'] = {
				_id: 'org.couchdb.user:normal',
				_rev: '1-a',
				name: 'normal',
				type: 'user',
				roles: ['shelter:SH001', 'registration_staff']
			};
		});

		it('is hidden from the user list but normal users remain', async () => {
			const names = (await listUsers(sa)).map((u) => u.name);
			expect(names).toContain('normal');
			expect(names).not.toContain('repl_sh001_ab12cd34');
		});

		it('cannot be updated, reset or deleted through user-service', async () => {
			await expect(
				updateUser('repl_sh001_ab12cd34', { display_name: 'x' }, sa, noCheck)
			).rejects.toMatchObject({ code: 'VALIDATION' });
			await expect(resetUserPasswordByAdmin('repl_sh001_ab12cd34', sa)).rejects.toMatchObject({
				code: 'VALIDATION'
			});
			await expect(deleteUser('repl_sh001_ab12cd34', sa)).rejects.toMatchObject({
				code: 'VALIDATION'
			});
			expect(fakeUsersDb[replId].roles).toEqual(['repl:SH001']);
			expect(fakeUsersDb[replId].deleted_at ?? null).toBeNull();
		});
	});
});
