/**
 * Whether a volunteer already has a system login, and what it may do in the active shelter
 * (#891, #1044). Pure: the UI only renders the result.
 *
 * `accounts` is the shelter's volunteer accounts (`GET /api/v1/volunteer-access/accounts`), which
 * SA / SM / volunteer_coordinator may read. Pass `undefined` while it is unavailable (loading,
 * errored, viewer not allowed): the status then falls back to the profile's `user_name` and
 * leaves the role unknown.
 */
import { SHELTER_MANAGER, VOLUNTEER_COORDINATOR, roleOptionLabel } from '$lib/auth/roles';

/** One account linked to a volunteer profile, with its roles in the active shelter only. */
export type VolunteerAccount = {
	volunteer_id: string;
	name: string;
	active: boolean;
	/** Coordinator grants here, each ending at `expires_at`, issued by `granted_by` (CR-221 FR-8). */
	grants: readonly { role: string; expires_at: string; granted_by: string }[];
	/** Roles a manager gave here (no expiry). */
	permanent_roles: readonly string[];
	/** Only when it holds nothing here: how its last role here ended (#1044). */
	last_ended?: AccessEnding | null;
};

/** How the account's last role in the shelter ended, from the grant audits. */
export type AccessEnding = {
	role: string;
	reason: 'expired' | 'revoked' | 'verification_revoked';
	/** When it ended (ISO). */
	at: string;
	by: string;
	cause?: string;
};

/** A role the account holds here; `expiresAt` is null for a manager's permanent role. */
export type AccessRole = { role: string; label: string; expiresAt: string | null };

export type VolunteerAccessStatus =
	| { kind: 'none' }
	/** Holds a role here. `roles` is `null` while the accounts are not known yet. */
	| { kind: 'active'; loginName: string; roles: AccessRole[] | null }
	/** Has an account but nothing here any more: the grant expired or was revoked. */
	| { kind: 'lapsed'; loginName: string; lastEnded: AccessEnding | null }
	| { kind: 'deactivated'; loginName: string; roles: AccessRole[] };

export function accountRoles(account: Pick<VolunteerAccount, 'grants' | 'permanent_roles'>) {
	return [
		...account.permanent_roles.map((role) => ({
			role,
			label: roleOptionLabel(role),
			expiresAt: null
		})),
		...account.grants.map((g) => ({
			role: g.role,
			label: roleOptionLabel(g.role),
			expiresAt: g.expires_at
		}))
	] satisfies AccessRole[];
}

export function volunteerAccessStatus(
	volunteer: { _id: string; user_name?: string | null },
	accounts: readonly VolunteerAccount[] | undefined
): VolunteerAccessStatus {
	if (!accounts) {
		const loginName = volunteer.user_name?.trim();
		return loginName ? { kind: 'active', loginName, roles: null } : { kind: 'none' };
	}
	const account = accounts.find((a) => a.volunteer_id === volunteer._id);
	if (!account) return { kind: 'none' };
	const roles = accountRoles(account);
	if (!account.active) return { kind: 'deactivated', loginName: account.name, roles };
	return roles.length > 0
		? { kind: 'active', loginName: account.name, roles }
		: { kind: 'lapsed', loginName: account.name, lastEnded: account.last_ended ?? null };
}

/** Accounts keyed by the profile they link, so a long roster finds each row's account at once. */
export function accountsByVolunteer(
	accounts: readonly VolunteerAccount[] | undefined
): Map<string, VolunteerAccount> | undefined {
	return accounts && new Map(accounts.map((account) => [account.volunteer_id, account]));
}

/**
 * The account strip of one shift-roster row (CR-221 FR-25): nothing for staff who cannot manage
 * access, and nothing until the accounts have loaded — never a guess from `user_name`.
 */
export function rosterAccessStatus(
	volunteer: { _id: string; user_name?: string | null },
	allowed: boolean,
	accounts: Map<string, VolunteerAccount> | undefined
): VolunteerAccessStatus | null {
	if (!allowed || !accounts) return null;
	const account = accounts.get(volunteer._id);
	return volunteerAccessStatus(volunteer, account ? [account] : []);
}

/**
 * The people tab's account filter (#1077, CR-221 A3-5): an account that holds a role here is kept
 * apart from one whose grant expired or was revoked, and an account a system admin switched off
 * has its own option even when it still holds a role here, so "has an account" never counts
 * someone who cannot use the system any more.
 */
export type AccountAccessFilter = '' | 'has_access' | 'no_access' | 'disabled' | 'no_account';

export function matchesAccountFilter(
	status: VolunteerAccessStatus,
	filter: AccountAccessFilter
): boolean {
	switch (filter) {
		case '':
			return true;
		case 'has_access':
			// `roles: null` is "not known yet", not "holds a role".
			return status.kind === 'active' && status.roles !== null;
		case 'no_access':
			return status.kind === 'lapsed';
		case 'disabled':
			return status.kind === 'deactivated';
		case 'no_account':
			return status.kind === 'none';
	}
}

/** Who is acting on the account, from their roles in the active shelter. */
export type AccountActor = { name: string; isSA: boolean; isManager: boolean };

export const DELETE_OWN_ACCOUNT_MESSAGE = 'ลบบัญชีของตัวเองไม่ได้';
export const DELETE_NEEDS_SA_MESSAGE = 'บัญชีนี้เป็นผู้จัดการศูนย์ ให้ผู้ดูแลระบบจัดการ';
export const DELETE_NEEDS_MANAGER_MESSAGE =
	'บัญชีนี้เป็นผู้ประสานงานอาสาสมัคร ให้ผู้จัดการศูนย์จัดการ';

/**
 * Does the actor's delete, or their closing of the profile, take the account out of this shelter
 * (CR-221 decision log 2026-12-23)? Not for a coordinator when an admin suspended the account: it
 * stays suspended, or a restore would lift the suspension (FR-23).
 */
export function removesAccount(status: VolunteerAccessStatus, actor: AccountActor): boolean {
	if (status.kind === 'none') return false;
	return status.kind !== 'deactivated' || actor.isManager;
}

/**
 * Why the actor may not delete the account, or close the profile it belongs to; null when they
 * may. Display only: the server applies the same rules.
 */
export function accountRemovalBlockedReason(
	status: VolunteerAccessStatus,
	actor: AccountActor
): string | null {
	if (status.kind === 'none') return null;
	if (status.loginName === actor.name) return DELETE_OWN_ACCOUNT_MESSAGE;
	if (status.kind === 'lapsed' || actor.isSA) return null;
	const held = (status.roles ?? []).map((r) => r.role);
	if (held.includes(SHELTER_MANAGER)) return DELETE_NEEDS_SA_MESSAGE;
	return held.includes(VOLUNTEER_COORDINATOR) && !actor.isManager
		? DELETE_NEEDS_MANAGER_MESSAGE
		: null;
}

/**
 * How an account's role here ended, split for display (#1044): which role it was (the plain role
 * name, null when the audit does not say) and how it ended ("หมดอายุ", "ถูกถอน…"). Null without one.
 */
export function accessEndingParts(
	ending: AccessEnding | null | undefined
): { role: string | null; how: string } | null {
	if (!ending) return null;
	const how =
		ending.reason === 'expired'
			? 'หมดอายุ'
			: ending.reason === 'verification_revoked'
				? 'ถูกถอนเพราะผลยืนยันตัวตนถูกยกเลิก'
				: ending.cause === 'profile_inactive'
					? 'ถูกถอนเพราะปิดโปรไฟล์'
					: 'ถูกถอน';
	return { role: ending.role ? roleOptionLabel(ending.role) : null, how };
}
