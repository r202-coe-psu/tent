/**
 * User-management data layer — talks to the central service plane `/api/v1/users`
 * (same-origin BFF in dev; a reverse proxy routes it to FastAPI in prod).
 */

import { serviceFetch } from '$lib/api/service';
import type { RoleGrant } from '$lib/auth/role-grants';
import type { UserConsentStatus } from '../domain/consent';
import type { ForgotPasswordVerifyInput, ForceSetupInput } from '../domain/schema';

const USERS_ENDPOINT = '/api/v1/users';
const RESET_PASSWORD_ENDPOINT = '/api/v1/users/reset-password';
const FORGOT_PASSWORD_ENDPOINT = '/api/v1/auth/forgot-password';
const FORCE_SETUP_ENDPOINT = '/api/v1/auth/force-setup';
const STAFF_CARD_RESOLVE_ENDPOINT = '/api/v1/users/staff-card/resolve';
const STAFF_CARD_ENDPOINT = '/api/v1/users/staff-card';
const STAFF_CARD_ROTATE_ENDPOINT = '/api/v1/users/staff-card/rotate';
const RESTORE_ENDPOINT = '/api/v1/users/restore';
const DELETION_HISTORY_ENDPOINT = '/api/v1/users/deletion-history';

export interface UserSummary {
	name: string;
	roles: string[];
	display_name?: string | null;
	shelter_id?: string | null;
	personnel_type?: 'staff' | 'volunteer';
	organization?: string | null;
	position?: string | null;
	phone?: string | null;
	email?: string | null;
	notes?: string | null;
	volunteer_id?: string | null;
	duty_window?: {
		start_ts: string;
		end_ts: string;
	} | null;
	active?: boolean;
	must_change_password?: boolean;
	has_security_question?: boolean;
	has_staff_card: boolean;
	affiliation_tags?: string[];
	/** Time-limited roles a volunteer coordinator issued (#955); absent/empty = none. */
	role_grants?: RoleGrant[];
	/** True when at least one MFA provider (Google or ThaID) is enrolled. */
	mfa_enrolled?: boolean;
	/** CR-124 — linked Google email (display). */
	mfa_google_email?: string | null;
	/** CR-ThaID — linked ThaID name (display). */
	mfa_thaid_name?: string | null;
	/** CR-ThaID — linked ThaID masked PID (display). */
	mfa_thaid_pid_masked?: string | null;
}

/**
 * `/api/v1/users` scoped to the shelter the caller works in (#477): the BFF checks their manager
 * role in it, and a manager of several shelters must name one. A system admin passes none.
 */
function withShelter(
	endpoint: string,
	shelterCode?: string | null,
	extra: Record<string, string> = {}
): string {
	const params = new URLSearchParams(extra);
	if (shelterCode) params.set('shelter_code', shelterCode);
	const query = params.toString();
	return query ? `${endpoint}?${query}` : endpoint;
}

function usersUrl(shelterCode?: string | null, extra: Record<string, string> = {}): string {
	return withShelter(USERS_ENDPOINT, shelterCode, extra);
}

export function listUsers(shelterCode?: string | null): Promise<UserSummary[]> {
	return serviceFetch<UserSummary[]>(usersUrl(shelterCode));
}

export function createUser(
	input: {
		name: string;
		password: string;
		display_name: string;
		roles: string[];
		personnel_type?: 'staff' | 'volunteer';
		organization?: string | null;
		position?: string | null;
		phone?: string | null;
		email?: string | null;
		notes?: string | null;
		volunteer_id?: string | null;
		duty_window?: {
			start_ts: string;
			end_ts: string;
		} | null;
		must_change_password?: boolean;
		affiliation_tags?: string[];
	},
	shelterCode?: string | null
): Promise<{ ok: true; merged?: boolean }> {
	return serviceFetch(usersUrl(shelterCode), { method: 'POST', body: JSON.stringify(input) });
}

/** What a scanned staff card resolves to: a staff member, or the volunteer linked to the account. */
export type ResolvedCardRecipient =
	| {
			kind: 'staff';
			recipient_id: string;
			display_name: string;
			role_label: string;
			position: string | null;
	  }
	| { kind: 'volunteer'; recipient_id: string; display_name: string; role_label: string };

export function resolveStaffCard(
	payload: string,
	shelterCode: string
): Promise<ResolvedCardRecipient> {
	return serviceFetch<ResolvedCardRecipient>(STAFF_CARD_RESOLVE_ENDPOINT, {
		method: 'POST',
		body: JSON.stringify({ payload, shelter_code: shelterCode })
	});
}

export interface StaffCardForPrint {
	name: string;
	display_name: string;
	position: string | null;
	roles: string[];
	payload: string;
}

/** `shelterCode` = the shelter the manager works in (CR-276 FR-13); a system admin passes none. */
export function getStaffCard(
	name: string,
	shelterCode?: string | null
): Promise<StaffCardForPrint> {
	return serviceFetch<StaffCardForPrint>(withShelter(STAFF_CARD_ENDPOINT, shelterCode, { name }));
}

export function rotateStaffCard(
	name: string,
	shelterCode?: string | null
): Promise<StaffCardForPrint> {
	return serviceFetch<StaffCardForPrint>(withShelter(STAFF_CARD_ROTATE_ENDPOINT, shelterCode), {
		method: 'POST',
		body: JSON.stringify({ name })
	});
}

/** `reason` is required (#1681 FR-17); it goes in the body, never the URL. */
export function deleteUser(
	name: string,
	reason: string,
	shelterCode?: string | null
): Promise<{ ok: true }> {
	return serviceFetch(usersUrl(shelterCode, { name }), {
		method: 'DELETE',
		body: JSON.stringify({ reason })
	});
}

/** One closed-then-restored round of an account (#1681 FR-21), with display names. */
export interface DeletionRecordView {
	deleted_at: string;
	deleted_by: string | null;
	deleted_by_display_name: string | null;
	deleted_reason: string | null;
	restored_at: string;
	restored_by: string;
	restored_by_display_name: string | null;
}

/** A soft-deleted account the caller may restore (#1681 FR-8). */
export interface DeletedUserInfo {
	name: string;
	display_name: string | null;
	personnel_type: 'staff' | 'volunteer';
	volunteer_id: string | null;
	deleted_at: string;
	deleted_by: string | null;
	deleted_by_display_name: string | null;
	deleted_reason: string | null;
	deletion_history: DeletionRecordView[];
}

/** The deleted account `name` if the caller may restore it, else `null` (#1681 FR-11). */
export async function readDeletedUser(
	name: string,
	shelterCode?: string | null
): Promise<DeletedUserInfo | null> {
	const res = await serviceFetch<{ deleted: DeletedUserInfo | null }>(
		withShelter(RESTORE_ENDPOINT, shelterCode, { name })
	);
	return res.deleted;
}

/** Restore a deleted account under its own name with these roles (#1681 FR-12). */
export function restoreUser(
	input: { name: string; roles: string[]; password: string },
	shelterCode?: string | null
): Promise<{ ok: true }> {
	return serviceFetch(withShelter(RESTORE_ENDPOINT, shelterCode), {
		method: 'POST',
		body: JSON.stringify(input)
	});
}

/** The close / restore history of a live account, newest first (#1681 FR-23). */
export async function readDeletionHistory(
	name: string,
	shelterCode?: string | null
): Promise<DeletionRecordView[]> {
	const res = await serviceFetch<{ history: DeletionRecordView[] }>(
		withShelter(DELETION_HISTORY_ENDPOINT, shelterCode, { name })
	);
	return res.history;
}

export function updateUser(
	name: string,
	input: {
		password?: string;
		display_name?: string;
		roles?: string[];
		personnel_type?: 'staff' | 'volunteer';
		organization?: string | null;
		position?: string | null;
		phone?: string | null;
		email?: string | null;
		notes?: string | null;
		volunteer_id?: string | null;
		duty_window?: {
			start_ts: string;
			end_ts: string;
		} | null;
		active?: boolean;
		must_change_password?: boolean;
		affiliation_tags?: string[];
		/** Compound roles (`SHxxx:<role>`) to make permanent ("ไม่มีวันหมด"): removes their grant. */
		permanent_roles?: string[];
	},
	shelterCode?: string | null
): Promise<{ ok: true }> {
	return serviceFetch(usersUrl(shelterCode), {
		method: 'PUT',
		body: JSON.stringify({ name, ...input })
	});
}

/** Admin triggers reset of user password to a memorable temporary passphrase */
export function adminResetPassword(
	name: string,
	shelterCode?: string | null
): Promise<{ ok: true; temporary_password: string }> {
	return serviceFetch<{ ok: true; temporary_password: string }>(
		withShelter(RESET_PASSWORD_ENDPOINT, shelterCode),
		{
			method: 'POST',
			body: JSON.stringify({ name })
		}
	);
}

/** Retrieve security question challenge */
export function getSecurityQuestionChallenge(phone: string): Promise<{
	ok: boolean;
	found: boolean;
	question_id?: string;
	question_label?: string;
}> {
	return serviceFetch(`${FORGOT_PASSWORD_ENDPOINT}?phone=${encodeURIComponent(phone.trim())}`);
}

/** Submit answer to security question and reset password (Self-Service) */
export function verifySecurityQuestionAndReset(
	input: ForgotPasswordVerifyInput
): Promise<{ ok: true }> {
	return serviceFetch(FORGOT_PASSWORD_ENDPOINT, {
		method: 'POST',
		body: JSON.stringify(input)
	});
}

export interface AuthStatus {
	name: string;
	display_name: string;
	roles: string[];
	must_change_password: boolean;
	has_security_question: boolean;
	/** True when at least one MFA provider is enrolled. */
	mfa_enrolled: boolean;
	/** Enrolled and no valid session `mfa_ok` cookie. */
	pending_mfa: boolean;
	mfa_providers?: Array<'google' | 'thaid'>;
	mfa_provider_email?: string | null;
	mfa_thaid_name?: string | null;
	mfa_thaid_pid_masked?: string | null;
	phone?: string | null;
	email?: string | null;
	organization?: string | null;
	position?: string | null;
	personnel_type?: 'staff' | 'volunteer' | null;
	consent?: UserConsentStatus | null;
}

export interface OwnProfileUpdateInput {
	display_name?: string;
	phone?: string | null;
	email?: string | null;
	organization?: string | null;
	position?: string | null;
}

export interface OwnProfileUpdateResult {
	ok: true;
	name: string;
	display_name: string;
	phone: string | null;
	email: string | null;
	organization: string | null;
	position: string | null;
	personnel_type: 'staff' | 'volunteer' | null;
	roles: string[];
}

/** Complete first-time or forced security setup */
export async function submitForceSetup(input: ForceSetupInput): Promise<{ ok: true }> {
	const result = await serviceFetch<{ ok: true }>(FORCE_SETUP_ENDPOINT, {
		method: 'POST',
		body: JSON.stringify(input)
	});
	invalidateAuthStatusRequest();
	return result;
}

/** Submit PDPA and NDA consent acceptance (#1246) */
export async function submitConsent(
	agreed: boolean
): Promise<{ ok: true; consent: UserConsentStatus }> {
	const result = await serviceFetch<{ ok: true; consent: UserConsentStatus }>(
		'/api/v1/auth/consent',
		{ method: 'POST', body: JSON.stringify({ agreed }) }
	);
	invalidateAuthStatusRequest();
	return result;
}

/** Check security setup status of currently authenticated user */
let authStatusRequest: Promise<AuthStatus> | null = null;

/**
 * The last status `/api/v1/auth/me` returned this browser session (#476), so the auth guard can
 * fail closed on a gate (force-setup, MFA, consent) it already knows the user owes when a later
 * check fails. Cleared whenever the session or the user's gate state changes. In memory only:
 * a reload (or a BFF outage on the first load) starts unknown again and the guard lets the Couch
 * session through — the edge fallback may have no BFF (#476 option a).
 */
let lastKnownAuthStatus: AuthStatus | null = null;

/** Forget the cached status (in-flight + last known) when the session or its gates change. */
export function invalidateAuthStatusRequest(): void {
	authStatusRequest = null;
	lastKnownAuthStatus = null;
}

/** The last successful status for account `name`, or `null` when none is known for it. */
export function lastKnownAuthStatusFor(name: string): AuthStatus | null {
	return lastKnownAuthStatus?.name === name ? lastKnownAuthStatus : null;
}

export function fetchAuthStatus(): Promise<AuthStatus> {
	if (authStatusRequest) return authStatusRequest;

	const request = serviceFetch<AuthStatus>('/api/v1/auth/me');
	authStatusRequest = request;
	void request.then(
		(status) => {
			// A request superseded by invalidateAuthStatusRequest() must not repopulate the cache.
			if (authStatusRequest !== request) return;
			authStatusRequest = null;
			// `serviceFetch` yields null for a non-JSON 200 (e.g. a captive portal page); that is
			// not a status and must not overwrite a known gate.
			if (status && typeof status.name === 'string') lastKnownAuthStatus = status;
		},
		() => {
			if (authStatusRequest === request) authStatusRequest = null;
		}
	);

	return request;
}

/** Self-service PATCH for soft profile fields on `/api/v1/auth/me`. */
export function updateOwnProfile(input: OwnProfileUpdateInput): Promise<OwnProfileUpdateResult> {
	return serviceFetch<OwnProfileUpdateResult>('/api/v1/auth/me', {
		method: 'PATCH',
		body: JSON.stringify(input)
	});
}

/** Clear BFF `mfa_ok` cookie (after password login / logout). */
export function clearMfaOk(): Promise<{ ok: true }> {
	return serviceFetch('/api/v1/auth/mfa/clear', { method: 'POST', body: '{}' });
}

/** Skip BFF MFA challenge for the current session (sets `mfa_ok` cookie). */
export async function skipMfa(): Promise<{ ok: true }> {
	const result = await serviceFetch<{ ok: true }>('/api/v1/auth/mfa/skip', {
		method: 'POST',
		body: '{}'
	});
	invalidateAuthStatusRequest();
	return result;
}

/**
 * Unlink Google MFA. Omit `name` for self-unlink; pass `name` for admin/manager.
 */
export async function unlinkGoogleMfa(
	name?: string,
	shelterCode?: string | null
): Promise<{ ok: true }> {
	// `shelter_code` only for another user's unlink (CR-276 FR-13); self-unlink sends none.
	const endpoint = withShelter('/api/v1/auth/oauth/google/unlink', name ? shelterCode : null);
	const result = await serviceFetch<{ ok: true }>(endpoint, {
		method: 'POST',
		body: JSON.stringify(name ? { name } : {})
	});
	// Unlinking can change the caller's MFA gate; drop the cached status so it is re-learned.
	invalidateAuthStatusRequest();
	return result;
}

/** Browser navigation target for Google OAuth start (BFF redirects to Google). */
export function googleOAuthStartHref(mode: 'link' | 'stepup' | 'login'): string {
	return `/api/v1/auth/oauth/google/start?mode=${mode}`;
}

/**
 * Unlink ThaID MFA. Omit `name` for self-unlink; pass `name` for admin/manager.
 */
export async function unlinkThaidMfa(
	name?: string,
	shelterCode?: string | null
): Promise<{ ok: true }> {
	// `shelter_code` only for another user's unlink (CR-276 FR-13); self-unlink sends none.
	const endpoint = withShelter('/api/v1/auth/oauth/thaid/unlink', name ? shelterCode : null);
	const result = await serviceFetch<{ ok: true }>(endpoint, {
		method: 'POST',
		body: JSON.stringify(name ? { name } : {})
	});
	// Unlinking can change the caller's MFA gate; drop the cached status so it is re-learned.
	invalidateAuthStatusRequest();
	return result;
}

/** Browser navigation target for ThaID OAuth start (BFF redirects to ThaID). */
export function thaidOAuthStartHref(mode: 'link' | 'stepup' | 'login'): string {
	return `/api/v1/auth/oauth/thaid/start?mode=${mode}`;
}
