import { z } from 'zod';
import { serviceFetch } from '$lib/api/service';
import { passwordSchema } from '$lib/auth/password-schema';
import { grantExpiryError } from '$lib/auth/role-grants';
import {
	COORDINATOR_GRANTABLE_CAPABILITIES,
	STAFF_CAPABILITIES,
	capabilitiesForShelter,
	compoundCapabilityRole,
	isSystemAdmin,
	mergeShelterAssignment,
	rolesFromAssignments,
	shelterScopeRole
} from '$lib/auth/roles';
import { normalizeThaiPhone } from '$lib/db/model';
import {
	createUser,
	listUsers,
	readDeletedUser,
	restoreUser,
	updateUser,
	type DeletedUserInfo
} from '$lib/features/users';
import { volunteerRepositoryFor } from '../data/volunteer.remote';
import type { VolunteerRepository } from '../data/volunteer.repository';
import { isVolunteerMobile } from '../domain/phone';
import type { Volunteer } from '../domain/volunteer.schema';
import type { VolunteerAccount } from '../domain/volunteer-access-status';
import type { CrossShelterMatch } from '../domain/cross-shelter-verification';

/** No role is picked for the grant by default (#1072); saving without one says this. */
export const ROLE_REQUIRED_MESSAGE = 'กรุณาเลือกตำแหน่งหน้าที่';

export const volunteerAccessSchema = z.object({
	email: z.string().trim().toLowerCase().email('กรุณากรอกอีเมลให้ถูกต้อง'),
	password: z.string().trim().min(1, 'กรุณากำหนดรหัสผ่าน'),
	role: z.enum(STAFF_CAPABILITIES, { message: ROLE_REQUIRED_MESSAGE })
});

/** Thrown/shown when the profile phone is filled but not a 10-digit mobile (CR-210, #951). */
export const VOLUNTEER_ACCESS_PHONE_MESSAGE =
	'เบอร์โทรศัพท์ในโปรไฟล์ไม่ใช่มือถือ 10 หลัก กรุณาแก้เบอร์ในโปรไฟล์ก่อนออกสิทธิ์';

/** True when a filled phone is not a mobile and so blocks granting access. */
export function hasInvalidAccessPhone(value: string | null | undefined): boolean {
	return !!value?.trim() && !isVolunteerMobile(value);
}

/**
 * The volunteer's mobile as the account sees it: stored as the account phone and usable as
 * the forced first-login password. `null` for a volunteer with no phone (email login only).
 */
export function accountPhone(value: string | null | undefined): string | null {
	const normalized = normalizeThaiPhone(value ?? '');
	return isVolunteerMobile(normalized) ? normalized : null;
}

/** First reason `password` fails the account policy (user form rules), else `null`. */
export function volunteerPasswordError(password: string, loginPhone: string | null): string | null {
	const value = password.trim();
	if (loginPhone !== null && value === loginPhone) return null;
	const result = passwordSchema.safeParse(value);
	return result.success ? null : (result.error.issues[0]?.message ?? 'รหัสผ่านไม่ถูกต้อง');
}

/**
 * Create credentials first, then link the latest profile; an exact existing link is retryable.
 * The volunteer's own account with roles in other shelters only gets this shelter's role beside
 * them (CR-221 A1-4); one that already holds a role here is managed on the users page.
 */
export async function grantVolunteerAccess(
	volunteer: Volunteer,
	input: z.infer<typeof volunteerAccessSchema>,
	/** The caller's session roles: a system admin's save replaces roles, a manager's merges them. */
	callerRoles: readonly string[]
): Promise<{ created: boolean; roleAdded: boolean }> {
	const { email, password, role } = volunteerAccessSchema.parse(input);
	// Unknown caller = unknown save shape, and the wrong one would drop other shelters' roles.
	if (callerRoles.length === 0)
		throw new Error('ไม่พบสิทธิ์ของผู้ใช้ กรุณาโหลดหน้าใหม่แล้วลองอีกครั้ง');
	if (hasInvalidAccessPhone(volunteer.phone)) throw new Error(VOLUNTEER_ACCESS_PHONE_MESSAGE);
	const loginPhone = accountPhone(volunteer.phone);
	const isPhoneBootstrapPassword = loginPhone !== null && password === loginPhone;
	const passwordError = volunteerPasswordError(password, loginPhone);
	if (passwordError) throw new Error(passwordError);
	const repository = volunteerRepositoryFor(volunteer.shelter_code);
	const profile = await repository.get(volunteer._id);
	if (!profile) throw new Error('ไม่พบข้อมูลอาสาสมัคร กรุณาโหลดข้อมูลใหม่');
	if (hasInvalidAccessPhone(profile.phone)) throw new Error(VOLUNTEER_ACCESS_PHONE_MESSAGE);
	const scope = shelterScopeRole(volunteer.shelter_code);
	const users = await listUsers(volunteer.shelter_code);
	const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
	// A legacy mixed-case account is found by any casing; its stored name is what we link.
	const existing =
		users.find((user) => user.name === email) ?? users.find((user) => sameName(user.name, email));
	const accountName = existing?.name ?? email;
	const otherLinkedAccount = users.find(
		(user) =>
			user.volunteer_id === volunteer._id &&
			user.roles.includes(scope) &&
			!sameName(user.name, email)
	);
	if (otherLinkedAccount) {
		throw new Error(
			`อาสาสมัครนี้มีบัญชี ${otherLinkedAccount.name} แล้ว กรุณาจัดการผ่านหน้าผู้ใช้งาน`
		);
	}
	if (
		profile.user_name &&
		!sameName(profile.user_name, email) &&
		users.some((user) => user.name === profile.user_name)
	) {
		throw new Error('โปรไฟล์อาสาสมัครผูกกับบัญชีอื่นแล้ว กรุณาจัดการผ่านหน้าผู้ใช้งาน');
	}
	// This shelter's roles, compound or legacy flat (issued before CR-093). Only none (add one) or
	// exactly the picked one, held in one form (a retry whose link failed), is handled here.
	const rolesHere = existing ? capabilitiesForShelter(existing.roles, volunteer.shelter_code) : [];
	const pickedEntries = existing
		? existing.roles.filter(
				(r) => r === compoundCapabilityRole(volunteer.shelter_code, role) || r === role
			).length
		: 0;
	if (
		existing &&
		(existing.volunteer_id !== volunteer._id ||
			existing.personnel_type !== 'volunteer' ||
			existing.active === false ||
			isSystemAdmin(existing.roles) ||
			(rolesHere.length > 0 &&
				(rolesHere.length !== 1 || rolesHere[0] !== role || pickedEntries !== 1)))
	) {
		throw new Error('อีเมลนี้มีบัญชีอยู่แล้วหรือสิทธิ์ไม่ตรงกัน กรุณาจัดการผ่านหน้าผู้ใช้งาน');
	}
	let created = !existing;
	let roleAdded = !!existing && rolesHere.length === 0;
	if (existing && roleAdded) {
		// A system admin's save replaces the roles, so it carries the other shelters' too; a manager
		// sends their own shelter's only and the server keeps the rest. The password stays.
		await updateUser(
			existing.name,
			{
				roles: isSystemAdmin(callerRoles)
					? mergeShelterAssignment(existing.roles, volunteer.shelter_code, [role])
					: rolesFromAssignments([{ shelter_code: volunteer.shelter_code, capabilities: [role] }])
			},
			volunteer.shelter_code
		);
	}
	if (created) {
		const result = await createUser(
			{
				name: email,
				password,
				display_name: `${profile.first_name} ${profile.last_name}`.trim(),
				roles: rolesFromAssignments([
					{ shelter_code: volunteer.shelter_code, capabilities: [role] }
				]),
				personnel_type: 'volunteer',
				organization: profile.organization ?? null,
				phone: accountPhone(profile.phone),
				email,
				volunteer_id: volunteer._id,
				must_change_password: isPhoneBootstrapPassword
			},
			volunteer.shelter_code
		);
		// A manager does not list accounts outside their shelter: an existing one is found by the
		// server, which adds this shelter's role and keeps the password (A1-4).
		if (result.merged) {
			created = false;
			roleAdded = true;
		}
	}
	await linkVolunteerProfile(repository, volunteer, profile, accountName, created);
	return { created, roleAdded };
}

/** The deleted account `volunteer.user_name` names, if the caller may restore it (#1681 FR-14). */
export async function fetchDeletedVolunteerAccount(
	volunteer: Pick<Volunteer, 'user_name' | 'shelter_code'>
): Promise<DeletedUserInfo | null> {
	if (!volunteer.user_name) return null;
	return readDeletedUser(volunteer.user_name, volunteer.shelter_code);
}

/** True when `deleted` is this volunteer's own account, so the dialog offers to restore it. */
export function isRestorableVolunteerAccount(
	deleted: DeletedUserInfo | null | undefined,
	volunteer: Pick<Volunteer, '_id'>
): deleted is DeletedUserInfo {
	return Boolean(
		deleted && deleted.personnel_type === 'volunteer' && deleted.volunteer_id === volunteer._id
	);
}

/**
 * Restore the volunteer's deleted account under its own name with the picked role in this shelter
 * (#1681 FR-14). The profile already names the account, so nothing is relinked; the password is a
 * new start the volunteer must change on first login.
 */
export async function restoreVolunteerAccess(
	volunteer: Volunteer,
	deleted: DeletedUserInfo,
	input: { password: string; role: (typeof STAFF_CAPABILITIES)[number] }
): Promise<void> {
	if (!isRestorableVolunteerAccount(deleted, volunteer)) {
		throw new Error('บัญชีที่ถูกลบไม่ใช่บัญชีของอาสาสมัครนี้ กรุณาจัดการผ่านหน้าผู้ใช้งาน');
	}
	if (hasInvalidAccessPhone(volunteer.phone)) throw new Error(VOLUNTEER_ACCESS_PHONE_MESSAGE);
	const password = input.password.trim();
	const passwordError = volunteerPasswordError(password, accountPhone(volunteer.phone));
	if (passwordError) throw new Error(passwordError);
	await restoreUser(
		{
			name: deleted.name,
			roles: rolesFromAssignments([
				{ shelter_code: volunteer.shelter_code, capabilities: [input.role] }
			]),
			password
		},
		volunteer.shelter_code
	);
}

/** Point the volunteer profile at the account. Retryable: the account is already provisioned. */
async function linkVolunteerProfile(
	repository: VolunteerRepository,
	volunteer: Volunteer,
	profile: Volunteer,
	email: string,
	created: boolean
): Promise<void> {
	try {
		const latest = await repository.get(volunteer._id);
		if (!latest) throw new Error('ไม่พบข้อมูลอาสาสมัคร');
		if (latest.user_name !== profile.user_name && latest.user_name && latest.user_name !== email) {
			throw new Error('โปรไฟล์ถูกผูกกับบัญชีอื่นระหว่างบันทึก');
		}
		await repository.update({ ...latest, user_name: email, email });
	} catch (error) {
		const reason = error instanceof Error ? error.message : 'บันทึกโปรไฟล์ไม่สำเร็จ';
		throw new Error(
			`${created ? 'สร้างบัญชีแล้ว' : 'บัญชีมีอยู่แล้ว'} แต่ผูกโปรไฟล์ไม่สำเร็จ: ${reason} กรุณาลองบันทึกอีกครั้งด้วยอีเมลและบทบาทเดิม ระบบจะผูกบัญชีโดยไม่เปลี่ยนรหัสผ่าน`,
			{ cause: error }
		);
	}
}

/**
 * A `volunteer_coordinator` grants limited, time-boxed access (#955). The BFF enforces every
 * rule (own shelter, the coordinator roles, verified identity incl. other shelters, 7-day expiry) and
 * creates or extends the account; this then links the profile like {@link grantVolunteerAccess}.
 */
export const coordinatorAccessSchema = z
	.object({
		email: volunteerAccessSchema.shape.email,
		/** Not asked for when the account exists (CR-221 FR-10): the server keeps its password. */
		password: z.string().trim(),
		role: z.enum(COORDINATOR_GRANTABLE_CAPABILITIES, { message: ROLE_REQUIRED_MESSAGE }),
		/** `YYYY-MM-DD` (Asia/Bangkok), required, no default. */
		expires_on: z.string().min(1, 'กรุณาเลือกวันหมดอายุ'),
		/** The linked account already exists (standing `active` / `lapsed`): no password. */
		account_exists: z.boolean().optional(),
		/** Bring back the profile's deleted account with this grant; asks for a new password. */
		restore: z.boolean().optional()
	})
	.superRefine((value, ctx) => {
		if (!value.account_exists && value.password === '') {
			ctx.addIssue({
				code: 'custom',
				path: ['password'],
				message: 'กรุณากำหนดรหัสผ่าน'
			});
		}
	});

export async function grantVolunteerAccessAsCoordinator(
	volunteer: Volunteer,
	input: z.infer<typeof coordinatorAccessSchema>
): Promise<{ created: boolean; unchanged: boolean }> {
	const { email, password, role, expires_on, account_exists, restore } =
		coordinatorAccessSchema.parse(input);
	const expiryError = grantExpiryError(expires_on);
	if (expiryError) throw new Error(expiryError);
	if (hasInvalidAccessPhone(volunteer.phone)) throw new Error(VOLUNTEER_ACCESS_PHONE_MESSAGE);
	if (!account_exists) {
		const passwordError = volunteerPasswordError(password, accountPhone(volunteer.phone));
		if (passwordError) throw new Error(passwordError);
	}
	const repository = volunteerRepositoryFor(volunteer.shelter_code);
	const profile = await repository.get(volunteer._id);
	if (!profile) throw new Error('ไม่พบข้อมูลอาสาสมัคร กรุณาโหลดข้อมูลใหม่');
	if (hasInvalidAccessPhone(profile.phone)) throw new Error(VOLUNTEER_ACCESS_PHONE_MESSAGE);
	const result = await serviceFetch<{
		ok: true;
		created: boolean;
		unchanged: boolean;
		name?: string;
	}>('/api/v1/volunteer-access', {
		method: 'POST',
		body: JSON.stringify({
			shelter_code: volunteer.shelter_code,
			volunteer_id: volunteer._id,
			email,
			password,
			role,
			expires_on,
			...(restore ? { restore } : {})
		})
	});
	await linkVolunteerProfile(repository, volunteer, profile, result.name ?? email, result.created);
	return { created: result.created, unchanged: result.unchanged };
}

/**
 * A grant on the volunteer's account (`mine`: issued by the caller, display only). `granted_by`
 * is the original issuer, for "ออกโดย …" next to the old expiry (CR-221 FR-13).
 */
export type VolunteerGrant = {
	role: string;
	expires_at: string;
	granted_by?: string;
	mine: boolean;
};

/**
 * The role to preselect when the account already holds grants here (#1044): the one that runs
 * longest, i.e. the latest grant, if the caller may still give it. Empty when there is none, so
 * a first grant starts with nothing picked (#1072).
 */
export function currentGrantRole<R extends string>(
	grants: readonly Pick<VolunteerGrant, 'role' | 'expires_at'>[],
	choices: readonly R[]
): R | '' {
	const latest = [...grants]
		.filter((g): g is typeof g & { role: R } => (choices as readonly string[]).includes(g.role))
		.sort((a, b) => Date.parse(b.expires_at) - Date.parse(a.expires_at))[0];
	return latest?.role ?? '';
}

/** How the account's last grant here ended (from the audit), when it holds nothing here now. */
export type GrantEnding = {
	role: string;
	reason: 'expired' | 'revoked' | 'verification_revoked';
	at: string;
	by: string;
	/** Why the worker revoked it, when it says (`profile_inactive`, CR-221 FR-20). */
	cause?: string;
};

/** The account behind a volunteer profile as the coordinator dialog sees it (#1044). */
export type VolunteerAccessView = {
	email: string | null;
	has_account: boolean;
	grants: VolunteerGrant[];
	permanent_roles: string[];
	last_ended: GrantEnding | null;
	/** The profile's own account when it was deleted: the coordinator may restore it. */
	deleted_account?: { name: string; deleted_at: string } | null;
};

/** The account the volunteer profile is linked to, as the coordinator sees it. */
export async function fetchVolunteerGrants(
	volunteer: Pick<Volunteer, '_id' | 'shelter_code'>
): Promise<VolunteerAccessView> {
	const query = new URLSearchParams({
		shelter_code: volunteer.shelter_code,
		volunteer_id: volunteer._id
	});
	const { email, has_account, grants, permanent_roles, last_ended, deleted_account } =
		await serviceFetch<{ ok: true } & VolunteerAccessView>(`/api/v1/volunteer-access?${query}`);
	return { email, has_account, grants, permanent_roles, last_ended, deleted_account };
}

/**
 * Where the volunteer stands, for the dialog's title, button and note (#1044): no account yet,
 * an account holding a role here, or an account whose role here has ended.
 */
export type AccessState =
	| { kind: 'none' }
	| { kind: 'active'; permanentRoles: string[] }
	| { kind: 'lapsed'; lastEnded: GrantEnding | null };

export function accessState(
	view: Pick<
		VolunteerAccessView,
		'has_account' | 'grants' | 'permanent_roles' | 'last_ended'
	> | null
): AccessState {
	if (!view?.has_account) return { kind: 'none' };
	if (view.grants.length > 0 || view.permanent_roles.length > 0) {
		return { kind: 'active', permanentRoles: view.permanent_roles };
	}
	return { kind: 'lapsed', lastEnded: view.last_ended };
}

/** Every volunteer account of the shelter with its roles there (#1044). */
export async function fetchShelterVolunteerAccounts(
	shelterCode: string
): Promise<VolunteerAccount[]> {
	const query = new URLSearchParams({ shelter_code: shelterCode });
	const { accounts } = await serviceFetch<{ ok: true; accounts: VolunteerAccount[] }>(
		`/api/v1/volunteer-access/accounts?${query}`
	);
	return accounts;
}

/** Take back a grant the caller issued: the role goes, the account and password stay. */
export async function revokeVolunteerGrant(
	volunteer: Pick<Volunteer, '_id' | 'shelter_code'>,
	input: { email: string; role: string }
): Promise<void> {
	await serviceFetch<{ ok: true }>('/api/v1/volunteer-access', {
		method: 'DELETE',
		body: JSON.stringify({
			shelter_code: volunteer.shelter_code,
			volunteer_id: volunteer._id,
			email: input.email,
			role: input.role
		})
	});
}

/** What became of the account: see `removeVolunteerAccount` on the server. */
export type AccountRemovalOutcome = 'deleted' | 'removed_here' | 'suspended' | 'none';

/**
 * Delete the account behind the profile: this shelter's roles go, and the account with them unless
 * it is used in another shelter. SA, SM and VC (CR-221 decision log 2026-12-23).
 */
export async function deleteVolunteerAccount(
	volunteer: Pick<Volunteer, '_id' | 'shelter_code'>,
	reason: string,
	options: { closingProfile?: boolean } = {}
): Promise<AccountRemovalOutcome> {
	const { outcome } = await serviceFetch<{ ok: true; outcome: AccountRemovalOutcome }>(
		'/api/v1/volunteer-access/account',
		{
			method: 'DELETE',
			body: JSON.stringify({
				shelter_code: volunteer.shelter_code,
				volunteer_id: volunteer._id,
				reason: reason.trim(),
				...(options.closingProfile ? { closing_profile: true } : {})
			})
		}
	);
	return outcome;
}

/** How the result of a delete reads in a toast; null when there was nothing to delete. */
export function accountRemovalLabel(outcome: AccountRemovalOutcome): string | null {
	switch (outcome) {
		case 'deleted':
			return 'ลบบัญชีแล้ว';
		case 'removed_here':
			return 'ถอนสิทธิ์ของศูนย์นี้แล้ว บัญชียังใช้ที่ศูนย์อื่นอยู่';
		case 'suspended':
			return 'บัญชียังถูกระงับโดยผู้ดูแลระบบ';
		case 'none':
			return null;
	}
}

/**
 * Other shelters' in-person results for the same person (CR-228), shown in the qualification
 * dialog for staff to accept. Read-only: accepting writes this shelter's profile directly.
 */
export async function fetchCrossShelterVerifications(
	volunteer: Pick<Volunteer, '_id' | 'shelter_code'>
): Promise<CrossShelterMatch[]> {
	const query = new URLSearchParams({
		shelter_code: volunteer.shelter_code,
		volunteer_id: volunteer._id
	});
	const { matches } = await serviceFetch<{ ok: true; matches: CrossShelterMatch[] }>(
		`/api/v1/volunteer-access/cross-shelter-verifications?${query}`
	);
	return matches;
}
