import { describe, it, expect } from 'vitest';
import {
	DELETE_NEEDS_MANAGER_MESSAGE,
	DELETE_NEEDS_SA_MESSAGE,
	DELETE_OWN_ACCOUNT_MESSAGE,
	matchesAccountFilter,
	type VolunteerAccessStatus,
	accessEndingParts,
	accountsByVolunteer,
	accountRemovalBlockedReason,
	removesAccount,
	rosterAccessStatus,
	volunteerAccessStatus,
	type VolunteerAccount
} from './volunteer-access-status';

const vol = { _id: 'V-011', user_name: 'a@x.com' };
const account = (over: Partial<VolunteerAccount> = {}): VolunteerAccount => ({
	volunteer_id: 'V-011',
	name: 'a@x.com',
	active: true,
	grants: [],
	permanent_roles: [],
	...over
});

describe('volunteerAccessStatus', () => {
	it('lists a grant with its expiry and a permanent role without one', () => {
		const s = volunteerAccessStatus(vol, [
			account({
				grants: [
					{
						role: 'distribution_staff',
						expires_at: '2026-11-03T16:59:59.999Z',
						granted_by: 'coord@x.com'
					}
				],
				permanent_roles: ['registration_staff']
			})
		]);
		expect(s).toEqual({
			kind: 'active',
			loginName: 'a@x.com',
			roles: [
				{ role: 'registration_staff', label: 'เจ้าหน้าที่ลงทะเบียน', expiresAt: null },
				{
					role: 'distribution_staff',
					label: 'เจ้าหน้าที่แจกจ่าย',
					expiresAt: '2026-11-03T16:59:59.999Z'
				}
			]
		});
	});

	it('is lapsed when the account holds nothing here any more', () => {
		const s = volunteerAccessStatus(vol, [account()]);
		expect(s).toEqual({ kind: 'lapsed', loginName: 'a@x.com', lastEnded: null });
		expect(s.kind).not.toBe('none');
	});

	it('returns none without an account', () => {
		const s = volunteerAccessStatus({ _id: 'V-1' }, [account({ volunteer_id: 'V-2' })]);
		expect(s).toEqual({ kind: 'none' });
		expect(s.kind).toBe('none');
	});

	it('flags a deactivated account', () => {
		const s = volunteerAccessStatus(vol, [account({ active: false })]);
		expect(s).toEqual({ kind: 'deactivated', loginName: 'a@x.com', roles: [] });
		expect(s.kind).not.toBe('none');
	});

	describe('accounts not known yet', () => {
		it('shows the account without roles when the profile has user_name', () => {
			expect(volunteerAccessStatus(vol, undefined)).toEqual({
				kind: 'active',
				loginName: 'a@x.com',
				roles: null
			});
		});
		it('shows none without user_name', () => {
			expect(volunteerAccessStatus({ _id: 'V-1', user_name: null }, undefined)).toEqual({
				kind: 'none'
			});
		});
	});
});

describe('deleting the account, alone or with the profile (CR-221 2026-12-23)', () => {
	const SA = { name: 'sa01', isSA: true, isManager: true };
	const SM = { name: 'sm01', isSA: false, isManager: true };
	const VC = { name: 'vc01', isSA: false, isManager: false };
	const status = (over: Partial<VolunteerAccount> = {}) =>
		volunteerAccessStatus(vol, [account(over)]);

	it.each([
		['SA', SA],
		['SM', SM],
		['VC', VC]
	])('%s may delete an account with a permanent role', (_who, actor) => {
		const held = status({ permanent_roles: ['kitchen_staff'] });
		expect(accountRemovalBlockedReason(held, actor)).toBeNull();
		expect(removesAccount(held, actor)).toBe(true);
	});

	it('lets a coordinator delete a lapsed account, and one whose roles are not known yet', () => {
		const lapsed = status({ permanent_roles: [], grants: [] });
		expect(lapsed.kind).toBe('lapsed');
		expect(accountRemovalBlockedReason(lapsed, VC)).toBeNull();
		expect(
			accountRemovalBlockedReason({ kind: 'active', loginName: 'a@x.com', roles: null }, VC)
		).toBeNull();
	});

	it('leaves a coordinator account to SA / SM and a manager account to SA', () => {
		const coordinator = status({ permanent_roles: ['volunteer_coordinator'] });
		expect(accountRemovalBlockedReason(coordinator, VC)).toBe(DELETE_NEEDS_MANAGER_MESSAGE);
		expect(accountRemovalBlockedReason(coordinator, SM)).toBeNull();
		const manager = status({ permanent_roles: ['shelter_manager'] });
		expect(accountRemovalBlockedReason(manager, SM)).toBe(DELETE_NEEDS_SA_MESSAGE);
		expect(accountRemovalBlockedReason(manager, SA)).toBeNull();
	});

	it('never offers the own account', () => {
		expect(accountRemovalBlockedReason(status(), { ...SM, name: 'a@x.com' })).toBe(
			DELETE_OWN_ACCOUNT_MESSAGE
		);
	});

	it('keeps a suspended account out of a coordinator’s reach but lets them close the profile', () => {
		const suspended = status({ active: false, permanent_roles: ['kitchen_staff'] });
		expect(removesAccount(suspended, VC)).toBe(false);
		expect(accountRemovalBlockedReason(suspended, VC)).toBeNull();
		expect(removesAccount(suspended, SM)).toBe(true);
	});

	it('has nothing to delete without an account', () => {
		expect(removesAccount({ kind: 'none' }, SA)).toBe(false);
		expect(accountRemovalBlockedReason({ kind: 'none' }, VC)).toBeNull();
	});
});

describe('accessEndingParts (#1044)', () => {
	const ending = (over: Record<string, unknown> = {}) => ({
		role: 'warehouse_staff',
		reason: 'revoked' as const,
		at: '2026-11-02T07:06:06.813Z',
		by: 'worker',
		...over
	});

	it.each([
		[{ reason: 'expired' }, 'เจ้าหน้าที่คลัง', 'หมดอายุ'],
		[{}, 'เจ้าหน้าที่คลัง', 'ถูกถอน'],
		[{ cause: 'profile_inactive' }, 'เจ้าหน้าที่คลัง', 'ถูกถอนเพราะปิดโปรไฟล์'],
		[{ reason: 'verification_revoked' }, 'เจ้าหน้าที่คลัง', 'ถูกถอนเพราะผลยืนยันตัวตนถูกยกเลิก'],
		[{ role: '' }, null, 'ถูกถอน']
	])('describes %o (the role is its plain name, with no "เคยเป็น")', (over, role, how) => {
		expect(accessEndingParts(ending(over) as never)).toEqual({ role, how });
	});

	it('is null without an ending', () => {
		expect(accessEndingParts(null)).toBeNull();
	});

	it('carries the ending onto a lapsed status', () => {
		const s = volunteerAccessStatus({ _id: 'V-011', user_name: 'a@x.com' }, [
			{
				volunteer_id: 'V-011',
				name: 'a@x.com',
				active: true,
				grants: [],
				permanent_roles: [],
				last_ended: ending()
			}
		]);
		expect(s).toEqual({ kind: 'lapsed', loginName: 'a@x.com', lastEnded: ending() });
	});
});

describe('rosterAccessStatus (CR-221 FR-25)', () => {
	const linked = { _id: 'V-011', user_name: 'a@x.com' };
	const byVolunteer = accountsByVolunteer([
		account({ permanent_roles: ['kitchen_staff'] }),
		account({ volunteer_id: 'V-012', name: 'b@x.com', active: false })
	]);

	it('shows nothing to staff who cannot manage access', () => {
		expect(rosterAccessStatus(linked, false, byVolunteer)).toBeNull();
	});

	it('shows nothing while the accounts are not loaded, rather than a guess from user_name', () => {
		expect(rosterAccessStatus(linked, true, undefined)).toBeNull();
	});

	it("reads each row's account from the index", () => {
		expect(rosterAccessStatus(linked, true, byVolunteer)).toMatchObject({
			kind: 'active',
			loginName: 'a@x.com'
		});
		expect(rosterAccessStatus({ _id: 'V-012' }, true, byVolunteer)).toMatchObject({
			kind: 'deactivated'
		});
		expect(rosterAccessStatus({ _id: 'V-999', user_name: 'z@x.com' }, true, byVolunteer)).toEqual({
			kind: 'none'
		});
	});
});

describe('matchesAccountFilter (#1077)', () => {
	const none: VolunteerAccessStatus = { kind: 'none' };
	const active: VolunteerAccessStatus = { kind: 'active', loginName: 'a', roles: [] };
	const lapsed: VolunteerAccessStatus = { kind: 'lapsed', loginName: 'a', lastEnded: null };
	const off: VolunteerAccessStatus = { kind: 'deactivated', loginName: 'a', roles: [] };

	const rows = [none, active, lapsed, off];
	const pick = (filter: Parameters<typeof matchesAccountFilter>[1]) =>
		rows.map((s) => matchesAccountFilter(s, filter));

	it('keeps an account with a role apart from one whose access ended', () => {
		expect(pick('has_access')).toEqual([false, true, false, false]);
		expect(pick('no_access')).toEqual([false, false, true, false]);
		expect(pick('no_account')).toEqual([true, false, false, false]);
		expect(rows.every((s) => matchesAccountFilter(s, ''))).toBe(true);
	});

	it('puts a disabled account only under its own option, even with a role here (A3-5)', () => {
		const offWithRole: VolunteerAccessStatus = {
			kind: 'deactivated',
			loginName: 'a',
			roles: [{ role: 'SH001:kitchen_staff', label: 'ครัว', expiresAt: null }]
		};
		expect(pick('disabled')).toEqual([false, false, false, true]);
		expect(
			(['has_access', 'no_access', 'no_account'] as const).some((f) =>
				matchesAccountFilter(offWithRole, f)
			)
		).toBe(false);
		expect(matchesAccountFilter(offWithRole, 'disabled')).toBe(true);
	});
});
