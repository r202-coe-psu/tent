import { describe, it, expect } from 'vitest';
import {
	matchesAccountFilter,
	type VolunteerAccessStatus,
	CLOSE_WAITS_FOR_ROLES_MESSAGE,
	COORDINATOR_CLOSE_BLOCKED_MESSAGE,
	accessEndingParts,
	accountsByVolunteer,
	closeProfileAccessNotice,
	closeProfileBlockedReason,
	rosterAccessStatus,
	hasVolunteerAccount,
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
		expect(hasVolunteerAccount(s)).toBe(true);
	});

	it('returns none without an account', () => {
		const s = volunteerAccessStatus({ _id: 'V-1' }, [account({ volunteer_id: 'V-2' })]);
		expect(s).toEqual({ kind: 'none' });
		expect(hasVolunteerAccount(s)).toBe(false);
	});

	it('flags a deactivated account', () => {
		const s = volunteerAccessStatus(vol, [account({ active: false })]);
		expect(s).toEqual({ kind: 'deactivated', loginName: 'a@x.com', roles: [] });
		expect(hasVolunteerAccount(s)).toBe(true);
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

describe('closeProfileAccessNotice (CR-221 FR-20)', () => {
	const notice = (over: Partial<VolunteerAccount>) =>
		closeProfileAccessNotice(volunteerAccessStatus(vol, [account(over)]));
	const GRANT = {
		role: 'kitchen_staff',
		expires_at: '2026-11-03T16:59:59.999Z',
		granted_by: 'coord01'
	};

	it('says the grants are revoked and a manager-given role is kept', () => {
		expect(notice({ grants: [GRANT], permanent_roles: ['registration_staff'] })).toEqual({
			revokesGrants: true,
			keepsManagerRole: true
		});
	});

	it('flags only grants when the manager gave nothing', () => {
		expect(notice({ grants: [GRANT] })).toEqual({ revokesGrants: true, keepsManagerRole: false });
	});

	it('flags only the manager-given role when there is no grant', () => {
		expect(notice({ permanent_roles: ['registration_staff'] })).toEqual({
			revokesGrants: false,
			keepsManagerRole: true
		});
	});

	it.each([
		['no account', closeProfileAccessNotice({ kind: 'none' })],
		[
			'a lapsed account',
			closeProfileAccessNotice({ kind: 'lapsed', loginName: 'a@x.com', lastEnded: null })
		],
		[
			'roles not known yet',
			closeProfileAccessNotice({ kind: 'active', loginName: 'a@x.com', roles: null })
		]
	])('has nothing to say for %s', (_what, result) => {
		expect(result).toEqual({ revokesGrants: false, keepsManagerRole: false });
	});
});

describe('closeProfileBlockedReason (CR-221 A1-6)', () => {
	const status = (over: Partial<VolunteerAccount>) => volunteerAccessStatus(vol, [account(over)]);
	const GRANT = {
		role: 'kitchen_staff',
		expires_at: '2026-11-03T16:59:59.999Z',
		granted_by: 'coord01'
	};

	it('stops a coordinator closing a profile whose account has a manager-given role', () => {
		expect(
			closeProfileBlockedReason(
				status({ grants: [GRANT], permanent_roles: ['registration_staff'] }),
				false
			)
		).toBe(COORDINATOR_CLOSE_BLOCKED_MESSAGE);
	});

	it('lets a shelter manager or system admin close it', () => {
		expect(closeProfileBlockedReason(status({ permanent_roles: ['kitchen_staff'] }), true)).toBe(
			null
		);
	});

	it('lets a coordinator close a profile that holds coordinator grants only', () => {
		expect(closeProfileBlockedReason(status({ grants: [GRANT] }), false)).toBe(null);
	});

	it('makes a coordinator wait while the roles are not known yet (fail-closed)', () => {
		expect(
			closeProfileBlockedReason({ kind: 'active', loginName: 'a@x.com', roles: null }, false)
		).toBe(CLOSE_WAITS_FOR_ROLES_MESSAGE);
		expect(
			closeProfileBlockedReason({ kind: 'active', loginName: 'a@x.com', roles: null }, true)
		).toBe(null);
		expect(closeProfileBlockedReason({ kind: 'none' }, false)).toBe(null);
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
