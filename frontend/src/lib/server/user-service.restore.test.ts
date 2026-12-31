import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as couchAdmin from './couch-admin';
import {
	createOrMergeUser,
	createUser,
	deleteUser,
	readDeletedUser,
	readDeletionHistory,
	restoreUser,
	updateOwnProfile,
	type CouchUserDoc
} from './user-service';

/** `_users` docs carry the password field that `CouchUserDoc` intentionally omits. */
type FakeUserDoc = CouchUserDoc & { password?: string; derived_key?: string };

const REASON = 'ลาออกจากการเป็นอาสาสมัคร';
const noCheck = { verifyVolunteerRoles: async () => {} };
const sa = { name: 'root-sa', roles: ['system_admin'], isSA: true, shelterCode: null };
const manager = (code: string) => ({
	name: `mgr-${code}`,
	roles: [`shelter:${code}`, `${code}:shelter_manager`],
	isSA: false,
	shelterCode: code
});
const coordinator = {
	name: 'coord',
	roles: ['shelter:SH001', 'SH001:volunteer_coordinator'],
	isSA: false,
	shelterCode: 'SH001'
};
const idOf = (name: string) => `org.couchdb.user:${name}`;
const SH001_KITCHEN = ['shelter:SH001', 'SH001:kitchen_staff'];
const NEW_PASSWORD = 'Restore-Pass-123';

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

async function seedDeleted(
	name: string,
	extra: Partial<FakeUserDoc> = {},
	roles: string[] = SH001_KITCHEN
): Promise<void> {
	await createUser({
		name,
		password: 'Password123!',
		display_name: `User ${name}`,
		roles,
		personnel_type: extra.personnel_type ?? 'staff',
		volunteer_id: extra.volunteer_id ?? null,
		phone: extra.phone ?? null
	});
	await deleteUser(name, sa, REASON);
	Object.assign(db[idOf(name)], extra);
}

describe('deleteUser keeps why the account was closed (#1681 FR-17, FR-19)', () => {
	it('writes the trimmed reason beside deleted_at / deleted_by', async () => {
		await createUser({
			name: 'd1',
			password: 'Password123!',
			display_name: 'D',
			roles: SH001_KITCHEN
		});
		await deleteUser('d1', sa, `  ${REASON}  `);
		expect(db[idOf('d1')]).toMatchObject({ deleted_by: 'root-sa', deleted_reason: REASON });
	});

	it('refuses a missing or short reason and writes nothing', async () => {
		await createUser({
			name: 'd2',
			password: 'Password123!',
			display_name: 'D',
			roles: SH001_KITCHEN
		});
		const before = structuredClone(db[idOf('d2')]);
		await expect(deleteUser('d2', sa, ' ab ')).rejects.toMatchObject({ code: 'VALIDATION' });
		expect(db[idOf('d2')]).toEqual(before);
	});

	it('writes no reason on the doc when a manager strips one shelter of several', async () => {
		await createUser({
			name: 'd3',
			password: 'Password123!',
			display_name: 'D',
			roles: [...SH001_KITCHEN, 'shelter:SH002', 'SH002:kitchen_staff']
		});
		await deleteUser('d3', manager('SH001'), REASON);
		expect(db[idOf('d3')].deleted_at ?? null).toBeNull();
		expect(db[idOf('d3')].deleted_reason).toBeUndefined();
	});
});

describe('restoreUser (#1681)', () => {
	it('restores under the same name in one PUT and moves the close into deletion_history', async () => {
		await seedDeleted('r1', {
			mfa: { providers: [{ type: 'google', subject: 's', linked_at: 'x' }] } as never,
			security_question: { question_id: 'q', answer_hash: 'h', salt: 's', set_at: 'x' },
			role_grants: [
				{ shelter_code: 'SH001', role: 'kitchen_staff', expires_at: '2026-01-01' }
			] as never
		});
		const oldToken = db[idOf('r1')].staff_token_hash;
		const closed = { at: db[idOf('r1')].deleted_at, by: db[idOf('r1')].deleted_by };

		const result = await restoreUser(
			'r1',
			{ roles: SH001_KITCHEN, password: NEW_PASSWORD },
			sa,
			noCheck
		);

		const doc = db[idOf('r1')];
		expect(doc).toMatchObject({
			name: 'r1',
			roles: SH001_KITCHEN,
			shelter_id: 'SH001',
			active: true,
			must_change_password: true,
			security_question: null,
			mfa: null,
			role_grants: [],
			deleted_at: null,
			deleted_by: null,
			deleted_reason: null,
			password: NEW_PASSWORD
		});
		expect(doc.salt).toBeUndefined();
		expect(doc.staff_token_hash).toBeTruthy();
		expect(doc.staff_token_hash).not.toBe(oldToken);
		expect(doc.deletion_history).toEqual([
			{
				deleted_at: closed.at,
				deleted_by: closed.by,
				deleted_reason: REASON,
				restored_at: expect.any(String),
				restored_by: 'root-sa'
			}
		]);
		expect(result.record.deleted_reason).toBe(REASON);
	});

	it('appends a second round and never changes the first (FR-22)', async () => {
		await seedDeleted('r2');
		await restoreUser('r2', { roles: SH001_KITCHEN, password: NEW_PASSWORD }, sa, noCheck);
		const first = structuredClone(db[idOf('r2')].deletion_history?.[0]);
		await deleteUser('r2', sa, 'ปิดบัญชีรอบที่สอง');
		expect(db[idOf('r2')].deletion_history).toEqual([first]);
		await restoreUser('r2', { roles: SH001_KITCHEN, password: NEW_PASSWORD }, sa, noCheck);
		const history = db[idOf('r2')].deletion_history ?? [];
		expect(history).toHaveLength(2);
		expect(history[0]).toEqual(first);
		expect(history[1].deleted_reason).toBe('ปิดบัญชีรอบที่สอง');
	});

	it('records a null reason for an account closed before reasons were asked (FR-21)', async () => {
		await seedDeleted('r3', { deleted_reason: undefined });
		await restoreUser('r3', { roles: SH001_KITCHEN, password: NEW_PASSWORD }, sa, noCheck);
		expect(db[idOf('r3')].deletion_history?.[0].deleted_reason).toBeNull();
	});

	it('answers CONFLICT for a live account and NOT_FOUND for none', async () => {
		await createUser({
			name: 'r4',
			password: 'Password123!',
			display_name: 'R',
			roles: SH001_KITCHEN
		});
		await expect(
			restoreUser('r4', { roles: SH001_KITCHEN, password: NEW_PASSWORD }, sa, noCheck)
		).rejects.toMatchObject({ code: 'CONFLICT' });
		await expect(
			restoreUser('nobody', { roles: SH001_KITCHEN, password: NEW_PASSWORD }, sa, noCheck)
		).rejects.toMatchObject({ code: 'NOT_FOUND' });
	});

	it('needs at least one role', async () => {
		await seedDeleted('r5');
		await expect(
			restoreUser('r5', { roles: [], password: NEW_PASSWORD }, sa, noCheck)
		).rejects.toMatchObject({ code: 'VALIDATION' });
	});

	it('lets the manager of a shelter the account was in restore it with that shelter only (FR-1, FR-3)', async () => {
		await seedDeleted('r6', {}, [...SH001_KITCHEN, 'shelter:SH002', 'SH002:kitchen_staff']);
		await restoreUser(
			'r6',
			{ roles: SH001_KITCHEN, password: NEW_PASSWORD },
			manager('SH001'),
			noCheck
		);
		expect(db[idOf('r6')].roles).toEqual(SH001_KITCHEN);
		expect(db[idOf('r6')].edge_shelters).toEqual(['SH001', 'SH002']);
	});

	it.each([
		['an account never in their shelter', manager('SH003'), SH001_KITCHEN],
		['another shelter’s roles', manager('SH001'), ['shelter:SH002', 'SH002:kitchen_staff']],
		['system_admin', manager('SH001'), ['system_admin']],
		['shelter_manager', manager('SH001'), ['shelter:SH001', 'SH001:shelter_manager']],
		['a coordinator caller', coordinator, SH001_KITCHEN]
	])('refuses a manager restoring %s and writes nothing', async (_, caller, roles) => {
		await seedDeleted('r7', {}, [...SH001_KITCHEN, 'shelter:SH002', 'SH002:kitchen_staff']);
		const before = structuredClone(db[idOf('r7')]);
		await expect(
			restoreUser('r7', { roles, password: NEW_PASSWORD }, caller, noCheck)
		).rejects.toMatchObject({ code: 'FORBIDDEN' });
		expect(db[idOf('r7')]).toEqual(before);
	});

	it('refuses when another live account took the phone meanwhile (FR-5)', async () => {
		await seedDeleted('r8', { phone: '0811111111' });
		await createUser({
			name: 'other',
			password: 'Password123!',
			display_name: 'O',
			roles: SH001_KITCHEN,
			phone: '0811111111'
		});
		const before = structuredClone(db[idOf('r8')]);
		await expect(
			restoreUser('r8', { roles: SH001_KITCHEN, password: NEW_PASSWORD }, sa, noCheck)
		).rejects.toMatchObject({ code: 'CONFLICT' });
		expect(db[idOf('r8')]).toEqual(before);
	});

	describe('whose phone it is', () => {
		const PHONE = '0811111111';
		const holder = (name: string, roles: string[]) =>
			createUser({ name, password: 'Password123!', display_name: 'มานี', roles, phone: PHONE });
		const named = `เบอร์ "${PHONE}" ถูกใช้โดยบัญชีของ มานี (holder) แล้ว`;
		const outside = `เบอร์ "${PHONE}" ถูกใช้โดยบัญชีที่อยู่นอกศูนย์ของคุณแล้ว กรุณาติดต่อผู้ดูแลระบบ`;
		const newUser = (name: string) => ({
			name,
			password: 'Password123!',
			display_name: 'N',
			roles: SH001_KITCHEN,
			phone: PHONE
		});

		it.each([
			['a system admin, any shelter', sa, ['shelter:SH002', 'SH002:kitchen_staff'], named],
			['a manager, their own shelter', manager('SH001'), SH001_KITCHEN, named],
			['a manager, another shelter', manager('SH001'), ['shelter:SH002'], outside]
		])('on restore, to %s', async (_label, caller, roles, message) => {
			await seedDeleted('p1', { phone: PHONE });
			await holder('holder', roles);
			await expect(
				restoreUser('p1', { roles: SH001_KITCHEN, password: NEW_PASSWORD }, caller, noCheck)
			).rejects.toMatchObject({ code: 'CONFLICT', message });
		});

		it('when a manager adds a new user, instead of "not found"', async () => {
			await holder('holder', SH001_KITCHEN);
			await expect(
				createOrMergeUser(newUser('brand-new'), manager('SH001'), noCheck)
			).rejects.toMatchObject({ code: 'CONFLICT', message: named });
			expect(db[idOf('brand-new')]).toBeUndefined();
		});

		it('still merges into an account of that name', async () => {
			await holder('holder', SH001_KITCHEN);
			await createUser({ ...newUser('known'), roles: ['shelter:SH002'], phone: null });
			const res = await createOrMergeUser(newUser('known'), manager('SH001'), noCheck);
			expect(res.merged).toBe(true);
		});

		it('names nobody to an account editing its own profile', async () => {
			await holder('holder', SH001_KITCHEN);
			await createUser({ ...newUser('me'), phone: null });
			await expect(updateOwnProfile('me', { phone: PHONE })).rejects.toMatchObject({
				code: 'CONFLICT',
				message: `เบอร์ "${PHONE}" ถูกใช้โดยบัญชีอื่นแล้ว`
			});
		});
	});

	it('refuses when the volunteer profile is linked to another live account (FR-5)', async () => {
		await seedDeleted('r9', { personnel_type: 'volunteer', volunteer_id: 'volunteer:9' });
		await createUser({
			name: 'other9',
			password: 'Password123!',
			display_name: 'O',
			roles: SH001_KITCHEN,
			personnel_type: 'volunteer',
			volunteer_id: 'volunteer:9'
		});
		await expect(
			restoreUser('r9', { roles: SH001_KITCHEN, password: NEW_PASSWORD }, sa, noCheck)
		).rejects.toMatchObject({ code: 'CONFLICT' });
	});

	it('checks a volunteer is verified in the shelter before writing (CR-221 A1-7)', async () => {
		await seedDeleted('r10', { personnel_type: 'volunteer', volunteer_id: 'volunteer:10' });
		const before = structuredClone(db[idOf('r10')]);
		const verifyVolunteerRoles = vi.fn(async () => {
			throw new couchAdmin.ServiceError('FORBIDDEN', 'not verified');
		});
		await expect(
			restoreUser('r10', { roles: SH001_KITCHEN, password: '0812345678' }, sa, {
				verifyVolunteerRoles
			})
		).rejects.toMatchObject({ code: 'FORBIDDEN' });
		expect(verifyVolunteerRoles).toHaveBeenCalledWith(['SH001'], 'volunteer:10');
		expect(db[idOf('r10')]).toEqual(before);
	});

	it('mints no staff card for a volunteer account', async () => {
		await seedDeleted('r11', { personnel_type: 'volunteer', volunteer_id: 'volunteer:11' });
		const token = db[idOf('r11')].staff_token_hash;
		await restoreUser('r11', { roles: SH001_KITCHEN, password: NEW_PASSWORD }, sa, noCheck);
		expect(db[idOf('r11')].staff_token_hash).toBe(token);
	});
});

describe('readDeletedUser (#1681 FR-8)', () => {
	it('gives SA who closed it, when and why, plus earlier rounds', async () => {
		await createUser({
			name: 'root-sa',
			password: 'Password123!',
			display_name: 'ผู้ดูแล',
			roles: ['system_admin']
		});
		await seedDeleted('g1');
		await restoreUser('g1', { roles: SH001_KITCHEN, password: NEW_PASSWORD }, sa, noCheck);
		await deleteUser('g1', sa, 'ปิดอีกรอบ');

		const info = await readDeletedUser('g1', sa);

		expect(info).toMatchObject({
			name: 'g1',
			deleted_by: 'root-sa',
			deleted_by_display_name: 'ผู้ดูแล',
			deleted_reason: 'ปิดอีกรอบ'
		});
		expect(info?.deletion_history).toHaveLength(1);
		expect(info?.deletion_history[0]).toMatchObject({
			deleted_reason: REASON,
			restored_by_display_name: 'ผู้ดูแล'
		});
		expect(info).not.toHaveProperty('phone');
	});

	it('is null for a live account, no account, or a manager out of scope', async () => {
		await createUser({
			name: 'g2',
			password: 'Password123!',
			display_name: 'G',
			roles: SH001_KITCHEN
		});
		await seedDeleted('g3');
		expect(await readDeletedUser('g2', sa)).toBeNull();
		expect(await readDeletedUser('nobody', sa)).toBeNull();
		expect(await readDeletedUser('g3', manager('SH002'))).toBeNull();
		expect(await readDeletedUser('g3', manager('SH001'))).toMatchObject({ name: 'g3' });
	});
});

describe('readDeletionHistory (#1681 FR-23, FR-24)', () => {
	beforeEach(async () => {
		await seedDeleted('h1');
		await restoreUser('h1', { roles: SH001_KITCHEN, password: NEW_PASSWORD }, sa, noCheck);
		await deleteUser('h1', sa, 'ปิดรอบสอง');
		await restoreUser('h1', { roles: SH001_KITCHEN, password: NEW_PASSWORD }, sa, noCheck);
	});

	it('gives SA and the manager of a shelter the account is in every round, newest first', async () => {
		for (const caller of [sa, manager('SH001')]) {
			const history = await readDeletionHistory('h1', caller);
			expect(history.map((r) => r.deleted_reason)).toEqual(['ปิดรอบสอง', REASON]);
		}
	});

	it('refuses a manager of another shelter', async () => {
		await expect(readDeletionHistory('h1', manager('SH002'))).rejects.toMatchObject({
			code: 'FORBIDDEN'
		});
	});
});
