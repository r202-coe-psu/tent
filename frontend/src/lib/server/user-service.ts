import { randomBytes } from 'node:crypto';
import {
	activeManagerShelter,
	adminRaw,
	bootstrapAdminName,
	isProtectedBootstrapAdmin
} from '$lib/server/couch-admin';
import { ServiceError, serviceErrorFromCouch, type Caller } from '$lib/server/couch-admin';
import { AUDIT_CENTRAL_SCOPE, type AuditActorOption } from '$lib/features/audit-log/server';
import {
	SHELTER_MANAGER,
	STAFF_CAPABILITIES,
	VOLUNTEER_COORDINATOR,
	capabilitiesForShelter,
	compoundCapabilityRole,
	hasCapabilityInShelter,
	hasShelterScope,
	isAppSystemAdmin,
	isLastAppSystemAdmin,
	isStaffOnly,
	isSystemAdmin,
	mergeEdgeShelters,
	managerShelterCodes,
	mergeShelterAssignment,
	parseCompoundCapability,
	rolesFromAssignments,
	rolesWithoutShelter,
	shelterCodeFromRoles,
	shelterCodesFromRoles,
	shelterScopeRole,
	withoutShelterRoles
} from '$lib/auth/roles';
import { normalizeThaiPhone, THAI_MOBILE_PHONE_MESSAGE } from '$lib/db/model';
import {
	grantFor,
	isCoordinatorGrantableRole,
	pruneRoleGrants,
	withoutGrantedRole,
	type RoleGrant
} from '$lib/auth/role-grants';
import { assertUsersWritable, isEdgeMode } from '$lib/server/edge-mode';
import { printingServiceName } from '$lib/server/couch-printing-service';
import { publicWriterName } from '$lib/server/couch-public-writer';
import { recordRoleGrantAudit } from '$lib/server/role-grant-audit';
import { validatePassword, validateProvisionedPassword } from '$lib/server/password-policy';
import {
	hashSecurityAnswer,
	verifySecurityAnswer,
	getSecurityQuestionLabel
} from '$lib/server/security-questions';
import { generateTemporaryPassphrase } from '$lib/server/passphrase-generator';
import { mintStaffTokenHash } from '$lib/server/staff-card-token';
import { isValidStaffTokenHash } from '$lib/features/users/server';
import {
	CURRENT_CONSENT_VERSION,
	deleteReasonError,
	type UserConsentStatus
} from '$lib/features/users';
import { buildAuditEntry } from '$lib/features/shared';

/**
 * User service — the ONLY module that writes CouchDB `_users` with admin creds.
 * `/api/v1/users` (role-gated) calls it. `/api/register` used to call it for
 * public self-signup; that endpoint now answers 404 (#474). This keeps a
 * single audited admin-write surface that mirrors the
 * future FastAPI route boundary. Authorization happens in the handlers
 * (couch-admin.authorizeUserWrite / assertCanGrant) BEFORE these run.
 *
 * Uses `adminRaw` (status, no throw) so failures map to contract
 * {@link ServiceError} codes with a safe `description` (no admin URL).
 */

const USER_PREFIX = 'org.couchdb.user:';

/** MFA IdP — Google OIDC (CR-124) and ThaID Digital ID BORA (CR-ThaID). */
export type MfaProviderType = 'google' | 'thaid';

export interface MfaProvider {
	type: MfaProviderType;
	/** OIDC `sub` — stable identity; never use email or citizen ID as primary. */
	subject: string;
	/** Display-only (Google email). */
	email?: string | null;
	/** Display-only (ThaID full name in Thai). */
	name?: string | null;
	/** Display-only (ThaID masked citizen ID: 1-xxxx-xxxxx-12-3). */
	pid_masked?: string | null;
	linked_at: string;
	verified_at?: string | null;
}

export interface UserMfa {
	providers: MfaProvider[];
}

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
	/** True when a staff card token hash is stored; the hash itself is never returned. */
	has_staff_card: boolean;
	affiliation_tags?: string[];
	/** Time-limited roles issued by a volunteer coordinator (#955). Absent = none. */
	role_grants?: RoleGrant[];
	/** True when at least one MFA provider (Google or ThaID) is linked. */
	mfa_enrolled?: boolean;
	/** CR-124 — linked Google email for display (admin / me). */
	mfa_google_email?: string | null;
	/** CR-ThaID — linked ThaID name for display. */
	mfa_thaid_name?: string | null;
	/** CR-ThaID — linked ThaID masked PID for display. */
	mfa_thaid_pid_masked?: string | null;
}

export async function getCurrentUserProfile(
	name: string
): Promise<Pick<UserSummary, 'name' | 'display_name'>> {
	try {
		const user = toSummary(await readUserDoc(name, 'read current user'));
		return { name: user.name, display_name: user.display_name };
	} catch (e) {
		// Session can exist without a `_users` profile doc (bootstrap CouchDB
		// admin). Match `/api/v1/auth/me` — fall back to username, don't 422.
		if (e instanceof ServiceError && e.code === 'VALIDATION') {
			return { name, display_name: name };
		}
		throw e;
	}
}

export interface CouchUserDoc {
	_id: string;
	_rev?: string;
	name: string;
	roles: string[];
	type: string;
	display_name?: string | null;
	shelter_id?: string | null;
	personnel_type?: 'staff' | 'volunteer';
	organization?: string | null;
	position?: string | null;
	phone?: string | null;
	email?: string | null;
	notes?: string | null;
	volunteer_id?: string | null;
	staff_token_hash?: string;
	duty_window?: {
		start_ts: string;
		end_ts: string;
	} | null;
	active?: boolean;
	must_change_password?: boolean;
	security_question?: {
		question_id: string;
		answer_hash: string;
		salt: string;
		set_at: string;
	} | null;
	affiliation_tags?: string[];
	/** Time-limited roles issued by a volunteer coordinator (#955); the worker revokes them. */
	role_grants?: RoleGrant[];
	/** CR-124 — null / missing = not enrolled for Google step-up. */
	mfa?: UserMfa | null;
	/** CouchDB password salt — required to mint AuthSession (Phase 2). */
	salt?: string;
	/** CR-171 — every shelter code the user ever held `shelter:{code}` for (append-only; replication routing only). */
	edge_shelters?: string[];
	/** CR-171 — soft-delete timestamp; null / missing = live account. */
	deleted_at?: string | null;
	/** CR-171 — `_users` name of whoever soft-deleted the account. */
	deleted_by?: string | null;
	/** #1681 FR-19 — why the account was closed; null for accounts closed before it was asked. */
	deleted_reason?: string | null;
	/** #1681 FR-21 — every earlier close and restore (append-only, guard v4). */
	deletion_history?: DeletionRecord[];
	/** PDPA & Non-disclosure agreement consent status (issue #1246). */
	consent?: UserConsentStatus | null;
}

/** One closed-then-restored round of an account (#1681 FR-21). */
export type DeletionRecord = {
	deleted_at: string;
	deleted_by: string | null;
	deleted_reason: string | null;
	restored_at: string;
	restored_by: string;
};

/** A {@link DeletionRecord} with the display names of who closed and who restored it. */
export type DeletionRecordView = DeletionRecord & {
	deleted_by_display_name: string | null;
	restored_by_display_name: string | null;
};

/** A soft-deleted account as the restore banner shows it (#1681 FR-8): no other PII. */
export type DeletedUserInfo = {
	name: string;
	display_name: string | null;
	personnel_type: 'staff' | 'volunteer';
	volunteer_id: string | null;
	deleted_at: string;
	deleted_by: string | null;
	deleted_by_display_name: string | null;
	deleted_reason: string | null;
	deletion_history: DeletionRecordView[];
};

/** The trimmed delete reason, or VALIDATION when missing or out of bounds (#1681 FR-17). */
export function normalizeDeleteReason(value: unknown): string {
	const error = deleteReasonError(value);
	if (error) throw new ServiceError('VALIDATION', error);
	return (value as string).trim();
}

/** CR-171 FR-5 — a soft-deleted account is not a user for any management / login path. */
export function isDeletedUserDoc(doc: { deleted_at?: string | null } | null | undefined): boolean {
	return Boolean(doc?.deleted_at);
}

/** Closed (`active: false`): the account may not sign in until it is opened again (CR-221 A3-7). */
function isClosedUserDoc(doc: { active?: boolean } | null | undefined): boolean {
	return doc?.active === false;
}

/**
 * The credential part of a `_users` write that locks the account. CouchDB signs the browser in
 * itself and does not know `active`, so a closed or deleted account gets a password nobody has.
 * CouchDB hashes it with a new salt, which also ends every session signed with the old one, and
 * the change replicates to edge. Opening the account again needs a new password.
 */
function withLockedPassword<T extends object>(doc: T): T & { password: string } {
	const locked = { ...doc, password: randomBytes(32).toString('hex') } as T & {
		password: string;
		password_sha?: string;
		salt?: string;
	};
	delete locked.password_sha;
	delete locked.salt;
	return locked;
}

/**
 * CR-171 FR-1 — `edge_shelters` after a roles change: existing ∪ shelters in the OLD roles ∪ the
 * new roles. Folding in the old roles matters for docs written before the backfill — otherwise the
 * shelter being removed is never recorded and its edge never receives the revocation.
 */
function nextEdgeShelters(doc: CouchUserDoc, nextRoles: readonly string[]): string[] {
	return mergeEdgeShelters(mergeEdgeShelters(doc.edge_shelters, doc.roles ?? []), nextRoles);
}

/**
 * #1298 FR-5 — per-shelter edge replication accounts (`repl_<code>_<suffix>`, role `repl:<CODE>`)
 * are provisioned by `scripts/central-repl-user.sh`, never through user management. Treated as not
 * found by every read / list / update / reset / delete path here.
 */
export function isReplUserDoc(doc: { roles?: readonly string[] } | null | undefined): boolean {
	return (doc?.roles ?? []).some((role) => role.startsWith('repl:'));
}

function userDocId(name: string): string {
	return `${USER_PREFIX}${encodeURIComponent(name)}`;
}

/** Return the Google MFA provider on a `_users` doc, or null. */
export function getGoogleMfa(doc: CouchUserDoc): MfaProvider | null {
	const providers = doc.mfa?.providers;
	if (!providers?.length) return null;
	return providers.find((p) => p.type === 'google') ?? null;
}

/** Return the ThaID MFA provider on a `_users` doc, or null. */
export function getThaidMfa(doc: CouchUserDoc): MfaProvider | null {
	const providers = doc.mfa?.providers;
	if (!providers?.length) return null;
	return providers.find((p) => p.type === 'thaid') ?? null;
}

function toSummary(doc: CouchUserDoc): UserSummary {
	const google = getGoogleMfa(doc);
	const thaid = getThaidMfa(doc);
	return {
		name: doc.name,
		roles: doc.roles ?? [],
		display_name: doc.display_name ?? null,
		shelter_id: doc.shelter_id ?? null,
		personnel_type: doc.personnel_type ?? 'staff',
		organization: doc.organization ?? null,
		position: doc.position ?? null,
		phone: doc.phone ?? null,
		email: doc.email ?? null,
		notes: doc.notes ?? null,
		volunteer_id: doc.volunteer_id ?? null,
		duty_window: doc.duty_window ?? null,
		active: doc.active ?? true,
		must_change_password: doc.must_change_password ?? false,
		has_security_question: Boolean(doc.security_question?.answer_hash),
		has_staff_card: isValidStaffTokenHash(doc.staff_token_hash),
		affiliation_tags: doc.affiliation_tags ?? [],
		role_grants: doc.role_grants ?? [],
		mfa_enrolled: Boolean(google || thaid),
		mfa_google_email: google?.email ?? null,
		mfa_thaid_name: thaid?.name ?? null,
		mfa_thaid_pid_masked: thaid?.pid_masked ?? null
	};
}

function logBlockedBootstrapAdmin(caller: string, target: string, action: string): void {
	console.warn(`[users] blocked ${action} of bootstrap admin "${target}" by "${caller}"`);
}

function rejectBootstrapMutation(caller: Caller, target: string, action: string): never {
	logBlockedBootstrapAdmin(caller.name, target, action);
	throw new ServiceError('FORBIDDEN', 'Cannot modify the system bootstrap admin');
}

async function fetchAllUserDocs(): Promise<CouchUserDoc[]> {
	const res = await adminRaw('/_users/_all_docs?include_docs=true', 'GET');
	if (res.status >= 400) throw serviceErrorFromCouch('list users', res.status, res.data);
	const rows = (res.data as { rows?: { id: string; doc: CouchUserDoc }[] })?.rows ?? [];
	// Soft-deleted accounts (CR-171) and repl:* replication accounts (#1298) are invisible to list /
	// SA count / phone + OAuth lookups.
	return rows
		.filter(
			(r) =>
				r.id.startsWith(USER_PREFIX) && r.doc && !isDeletedUserDoc(r.doc) && !isReplUserDoc(r.doc)
		)
		.map((r) => r.doc);
}

/**
 * `display_name` per user name for the given names (CR-192 Amendment 2 rank). Names with no
 * user doc or no display name are left out — callers fall back to the name itself. Returns
 * nothing else from the user doc.
 */
export async function getDisplayNames(names: readonly string[]): Promise<Map<string, string>> {
	const out = new Map<string, string>();
	const unique = [...new Set(names)].filter(Boolean);
	if (unique.length === 0) return out;
	const res = await adminRaw('/_users/_all_docs?include_docs=true', 'POST', {
		keys: unique.map((n) => `${USER_PREFIX}${n}`)
	});
	if (res.status >= 400) throw serviceErrorFromCouch('read display names', res.status, res.data);
	const rows = (res.data as { rows?: { doc?: CouchUserDoc | null }[] })?.rows ?? [];
	for (const row of rows) {
		const doc = row.doc;
		if (
			doc?.name &&
			!isDeletedUserDoc(doc) &&
			typeof doc.display_name === 'string' &&
			doc.display_name.trim()
		) {
			out.set(doc.name, doc.display_name.trim());
		}
	}
	return out;
}

async function countAppSystemAdmins(): Promise<number> {
	const docs = await fetchAllUserDocs();
	return docs.filter((d) => isAppSystemAdmin(d.roles ?? []) && !isClosedUserDoc(d)).length;
}

/** A closed account cannot sign in (CR-221 A3-7), so it is not a system admin the system has left. */
async function assertNotLastAppSa(target: CouchUserDoc): Promise<void> {
	if (!isAppSystemAdmin(target.roles ?? []) || isClosedUserDoc(target)) return;
	const count = await countAppSystemAdmins();
	if (isLastAppSystemAdmin(target.roles ?? [], count)) {
		throw new ServiceError('FORBIDDEN', 'Cannot remove the last system admin');
	}
}

/** A new password would let a closed account sign in again: open it first (CR-221 A3-7). */
function closedAccountPasswordError(): ServiceError {
	return new ServiceError(
		'VALIDATION',
		'บัญชีนี้ถูกปิดใช้งาน ต้องเปิดบัญชีก่อนจึงจะตั้งรหัสผ่านใหม่ได้'
	);
}

/** CR-171 FR-6 — CONFLICT for a username reserved by a soft-deleted account. */
class DeletedNameConflictError extends ServiceError {
	constructor() {
		// #1681 FR-10 — the name stays reserved; the way back is restoring the account.
		super(
			'CONFLICT',
			'ชื่อผู้ใช้นี้เคยถูกใช้และถูกลบไปแล้ว ให้ผู้ดูแลระบบหรือผู้จัดการศูนย์กู้คืนบัญชี หรือใช้ชื่ออื่น'
		);
		this.name = 'DeletedNameConflictError';
	}
}

/** Exact name match wins; otherwise the one whose name differs only in case. Skips soft-deleted docs (CR-171). */
function findUserDocIgnoringCase(docs: CouchUserDoc[], name: string): CouchUserDoc | undefined {
	const lower = name.toLowerCase();
	const live = docs.filter((d) => !isDeletedUserDoc(d));
	return live.find((d) => d.name === name) ?? live.find((d) => d.name?.toLowerCase() === lower);
}

/** The `name` an account is actually stored under (legacy accounts may be mixed case). */
async function storedUserName(name: string): Promise<string> {
	const got = await adminRaw(`/_users/${userDocId(name)}`, 'GET');
	// A soft-deleted exact match (CR-171) is not "stored": fall through to a live case-variant.
	if (got.status !== 404 && !(got.status === 200 && isDeletedUserDoc(got.data as CouchUserDoc))) {
		return name;
	}
	return findUserDocIgnoringCase(await fetchAllUserDocs(), name)?.name ?? name;
}

/** Read a LIVE user; a soft-deleted doc (CR-171) is reported as not found. */
async function readUserDoc(name: string, action: string): Promise<CouchUserDoc> {
	const doc = await readUserDocIncludingDeleted(name, action);
	if (isDeletedUserDoc(doc) || isReplUserDoc(doc))
		throw new ServiceError('VALIDATION', `User "${name}" not found`);
	return doc;
}

async function readUserDocIncludingDeleted(name: string, action: string): Promise<CouchUserDoc> {
	const got = await adminRaw(`/_users/${userDocId(name)}`, 'GET');
	if (got.status === 404) {
		const body = got.data as { reason?: string } | null;
		if (body?.reason === 'Database does not exist.') {
			throw serviceErrorFromCouch(action, got.status, got.data);
		}
		throw new ServiceError('VALIDATION', `User "${name}" not found`);
	}
	if (got.status >= 400) throw serviceErrorFromCouch(action, got.status, got.data);
	return got.data as CouchUserDoc;
}

/** Account phone = a 10-digit mobile that also signs in (CR-210 — landlines no longer accepted). */
const PHONE_LOGIN_RE = /^0\d{9}$/;

function normalizePhone(value: string | null | undefined): string | null {
	if (value == null) return null;
	const normalized = normalizeThaiPhone(value);
	return normalized.length > 0 ? normalized : null;
}

/**
 * A set phone must be a 10-digit mobile. It signs in (`resolveLoginName`), so it must be unique
 * across `_users.phone` and must not collide with another account's CouchDB `name` (FR-5).
 */
/** Who is told about a phone conflict, and so whose account it may name. */
export type PhoneViewer =
	| { kind: 'admin' }
	| { kind: 'manager' | 'coordinator'; shelter_code: string }
	/** The account's own owner editing their profile: never told whose number it is. */
	| { kind: 'self' };

function phoneViewerOf(caller: Caller): PhoneViewer {
	if (caller.isSA) return { kind: 'admin' };
	const code = activeManagerShelter(caller);
	return code && managerShelterCodes(caller.roles).includes(code)
		? { kind: 'manager', shelter_code: code }
		: { kind: 'self' };
}

/**
 * The account holding the phone, as `viewer` may see it: a system admin sees any account, a manager
 * those of their shelter, a coordinator the volunteers of their shelter. Anyone else is only told
 * where to ask, so the message never reveals an account the viewer cannot already open.
 */
function phoneHolderText(holder: CouchUserDoc, viewer: PhoneViewer): string {
	if (viewer.kind === 'self') return 'บัญชีอื่นแล้ว';
	const named = `บัญชีของ ${holder.display_name?.trim() || holder.name} (${holder.name}) แล้ว`;
	if (viewer.kind === 'admin') return named;
	if (!hasShelterScope(holder.roles ?? [], viewer.shelter_code)) {
		return 'บัญชีที่อยู่นอกศูนย์ของคุณแล้ว กรุณาติดต่อผู้ดูแลระบบ';
	}
	if (viewer.kind === 'coordinator' && holder.personnel_type !== 'volunteer') {
		return 'บัญชีเจ้าหน้าที่ในศูนย์ของคุณแล้ว กรุณาติดต่อผู้จัดการศูนย์';
	}
	return named;
}

/** CONFLICT for a phone another live account holds, told apart from a username conflict. */
class PhoneConflictError extends ServiceError {
	constructor(message: string) {
		super('CONFLICT', message);
		this.name = 'PhoneConflictError';
	}
}

async function assertPhoneAvailable(
	phone: string | null,
	excludeName: string,
	viewer: PhoneViewer
): Promise<string | null> {
	const normalized = normalizePhone(phone);
	if (!normalized) return null;
	if (!PHONE_LOGIN_RE.test(normalized)) {
		throw new ServiceError('VALIDATION', THAI_MOBILE_PHONE_MESSAGE);
	}

	const docs = await fetchAllUserDocs();
	for (const doc of docs) {
		if (doc.name === excludeName) continue;
		if (doc.name === normalized) {
			throw new PhoneConflictError(
				`เบอร์ "${normalized}" ซ้ำกับชื่อผู้ใช้ของ${phoneHolderText(doc, viewer)}`
			);
		}
		if (doc.phone === normalized) {
			throw new PhoneConflictError(
				`เบอร์ "${normalized}" ถูกใช้โดย${phoneHolderText(doc, viewer)}`
			);
		}
	}
	return normalized;
}

/** Resolve a login identifier to CouchDB `name` (username or contact phone). */
export async function resolveLoginName(identifier: string): Promise<string> {
	const raw = identifier.trim();
	if (!raw) return raw;

	try {
		await readUserDoc(raw, 'resolve login');
		return raw;
	} catch (e) {
		if (!(e instanceof ServiceError) || e.code !== 'VALIDATION') throw e;
	}

	if (!PHONE_LOGIN_RE.test(raw)) return raw;

	const docs = await fetchAllUserDocs();
	const match = docs.find((d) => d.phone === raw);
	return match?.name ?? raw;
}

/** Find CouchDB username whose contact `phone` matches (or null). */
export async function findUserNameByPhone(phone: string): Promise<string | null> {
	const normalized = normalizePhone(phone);
	if (!normalized || !PHONE_LOGIN_RE.test(normalized)) return null;
	const docs = await fetchAllUserDocs();
	return docs.find((d) => d.phone === normalized)?.name ?? null;
}

/** Create a `_users` login. Caller authorization + role validation happen first. */
export async function createUser(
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
		active?: boolean;
		must_change_password?: boolean;
		security_question?: {
			question_id: string;
			answer_hash: string;
			salt: string;
			set_at: string;
		} | null;
		affiliation_tags?: string[];
		role_grants?: RoleGrant[];
	},
	viewer: PhoneViewer = { kind: 'self' }
): Promise<void> {
	assertUsersWritable();
	const {
		name,
		display_name,
		roles,
		personnel_type = 'staff',
		organization,
		position,
		phone,
		email,
		notes,
		volunteer_id,
		duty_window,
		active = true,
		must_change_password = false,
		security_question,
		affiliation_tags,
		role_grants
	} = input;
	const bootstrap = bootstrapAdminName();
	if (isProtectedBootstrapAdmin({ name, roles }, bootstrap)) {
		throw new ServiceError('FORBIDDEN', 'Cannot create a user with the bootstrap admin name');
	}
	const password = validateProvisionedPassword(input.password, {
		phone,
		personnelType: personnel_type,
		mustChangePassword: must_change_password
	});
	const normalizedPhone = await assertPhoneAvailable(phone ?? null, name, viewer);
	const newDoc = {
		name,
		password,
		display_name,
		roles,
		type: 'user',
		shelter_id: shelterCodeFromRoles(roles),
		personnel_type,
		organization: organization ?? null,
		position: position ?? null,
		phone: normalizedPhone,
		email: email ?? null,
		notes: notes ?? null,
		volunteer_id: volunteer_id ?? null,
		...(volunteer_id || personnel_type === 'volunteer'
			? {}
			: { staff_token_hash: await mintStaffTokenHash() }),
		duty_window: duty_window ?? null,
		active,
		must_change_password,
		security_question: security_question ?? null,
		affiliation_tags: affiliation_tags ?? [],
		edge_shelters: mergeEdgeShelters(null, roles),
		deleted_at: null,
		deleted_by: null,
		...(role_grants?.length ? { role_grants } : {})
	};
	const res = await adminRaw(
		`/_users/${userDocId(name)}`,
		'PUT',
		active ? newDoc : withLockedPassword(newDoc)
	);
	if (res.status === 409) {
		// CR-171 FR-6 — never overwrite an existing doc. A soft-deleted name stays reserved.
		const existing = await readUserDocIncludingDeleted(name, 'read user');
		if (isDeletedUserDoc(existing)) throw new DeletedNameConflictError();
		throw new ServiceError('CONFLICT', `User "${name}" already exists`);
	}
	if (res.status >= 400) throw serviceErrorFromCouch('create user', res.status, res.data);
}

/**
 * Create a user, or if the username already exists and the caller is a manager,
 * merge the caller's shelter assignment into the existing account (add from outside).
 */
export type UserWriteResult = {
	before: CouchUserDoc | null;
	after: CouchUserDoc | null;
};

export type UserDeleteResult = UserWriteResult & { deleted: boolean };

export type UserCreateResult = UserWriteResult & { merged: boolean };

/**
 * One volunteer profile, one account: refuse to create or merge `name` for a profile already
 * linked to a different live account in any shelter. The client checks only the accounts of the
 * shelter it works in (#477), so this is the guard that sees every shelter. Thrown before the
 * create, so its CONFLICT never reaches the add-from-outside merge.
 */
async function assertVolunteerProfileUnlinked(
	name: string,
	volunteerId: string | null | undefined
): Promise<void> {
	if (!volunteerId) return;
	const lower = name.toLowerCase();
	const other = (await fetchAllUserDocs()).find(
		(d) => d.volunteer_id === volunteerId && d.name.toLowerCase() !== lower
	);
	if (other) {
		throw new ServiceError(
			'CONFLICT',
			`อาสาสมัครนี้มีบัญชี ${other.name} แล้ว กรุณาจัดการผ่านหน้าผู้ใช้งาน`
		);
	}
}

export async function createOrMergeUser(
	input: Parameters<typeof createUser>[0],
	caller: Caller,
	options: VolunteerRoleOptions
): Promise<UserCreateResult> {
	assertUsersWritable();
	if (input.personnel_type === 'volunteer') {
		for (const code of shelterCodesFromRoles(input.roles)) {
			if (capabilitiesForShelter(input.roles, code).length === 0) {
				throw new ServiceError(
					'VALIDATION',
					`บัญชีอาสาสมัครไม่สามารถถือสิทธิ์ประจำศูนย์ ${code} โดยไม่มีบทบาทหน้าที่ได้`
				);
			}
		}
		const issued = addedShelterRoles([], input.roles);
		if (issued.length > 0) {
			if (!input.volunteer_id) {
				throw new ServiceError('VALIDATION', 'อาสาสมัครต้องยืนยันตัวตนก่อนจึงจะออกสิทธิ์ได้');
			}
			const shelters = [...new Set(issued.map((r) => r.shelter_code))];
			await options.verifyVolunteerRoles(shelters, input.volunteer_id);
		}
	}
	await assertVolunteerProfileUnlinked(input.name, input.volunteer_id);
	try {
		await createUser(input, phoneViewerOf(caller));
		if (input.personnel_type === 'volunteer') {
			try {
				await auditPermanentRoles(input.name, addedShelterRoles([], input.roles), caller.name);
			} catch (auditErr) {
				// Rollback newly created user doc so we never leave an account with permanent roles
				// that was not audited (W1 / fail-closed / retry-safe).
				const doc = await readUserDoc(input.name, 'rollback unaudited user');
				await adminRaw(`/_users/${userDocId(input.name)}?rev=${doc._rev}`, 'DELETE');
				throw auditErr;
			}
		}
		return { merged: false, before: null, after: null };
	} catch (e) {
		if (!(e instanceof ServiceError) || e.code !== 'CONFLICT' || caller.isSA) throw e;
		if (e instanceof DeletedNameConflictError) throw e; // reserved name: never merge into a deleted account
		if (input.active === false) throw e; // a closed account asked for: never add roles to another one
		if (e instanceof PhoneConflictError) {
			// The phone is taken, not the name: only an account of that name can be merged into.
			await readUserDoc(input.name, 'read user').catch(() => {
				throw e;
			});
		}
		const code = activeManagerShelter(caller);
		if (!code) throw e;
		const caps = capabilitiesForShelter(input.roles, code);
		if (caps.length === 0) throw e;
		// The account named must be the one the request means: a volunteer profile only merges
		// into its own active volunteer account (CR-221 A1-4), never another person's.
		if (input.volunteer_id || input.personnel_type === 'volunteer') {
			const existing = await readUserDoc(input.name, 'read user');
			if (
				(existing.volunteer_id ?? null) !== (input.volunteer_id ?? null) ||
				existing.personnel_type !== 'volunteer' ||
				existing.active === false
			) {
				throw new ServiceError(
					'FORBIDDEN',
					'อีเมลนี้มีบัญชีอยู่แล้วหรือสิทธิ์ไม่ตรงกัน กรุณาจัดการผ่านหน้าผู้ใช้งาน'
				);
			}
		}
		// A manager's merge gives the role for good: a coordinator grant of the same role becomes
		// permanent instead of lapsing or being replaced later (CR-221 A1).
		const merged = await updateUser(
			input.name,
			{
				roles: input.roles,
				permanent_roles: caps.map((cap) => compoundCapabilityRole(code, cap))
			},
			caller,
			options
		);
		return { merged: true, ...merged };
	}
}

/**
 * A grant or revoke is a read-modify-write on the `_rev` it read: a 409 means the account changed
 * meanwhile (another coordinator, or the worker sweep). Nothing was written, so answer CONFLICT
 * ("try again") rather than an opaque 500.
 */
function assertGrantWritten(action: string, res: { status: number; data: unknown }): void {
	if (res.status === 409) {
		throw new ServiceError('CONFLICT', 'ข้อมูลบัญชีเพิ่งถูกเปลี่ยนโดยผู้อื่น กรุณาลองอีกครั้ง');
	}
	if (res.status >= 400) throw serviceErrorFromCouch(action, res.status, res.data);
}

/**
 * An existing account a coordinator may extend (draft-coordinator-limited-access-grant FR-7):
 * the volunteer's own active volunteer account, never a system admin, a shelter manager or a
 * coordinator in any shelter, and never the caller's own account. 403 and no write otherwise.
 */
function assertGrantableTarget(existing: CouchUserDoc, volunteerId: string, actor: string): void {
	const roles = existing.roles ?? [];
	if (
		existing.name === actor ||
		existing.volunteer_id !== volunteerId ||
		existing.personnel_type !== 'volunteer' ||
		existing.active === false ||
		isProtectedBootstrapAdmin(existing, bootstrapAdminName()) ||
		isSystemAdmin(roles) ||
		hasCapabilityInShelter(roles, null, SHELTER_MANAGER) ||
		hasCapabilityInShelter(roles, null, VOLUNTEER_COORDINATOR)
	) {
		throw new ServiceError(
			'FORBIDDEN',
			'บัญชีนี้ออกสิทธิ์ผ่านผู้ประสานงานไม่ได้ กรุณาให้ผู้จัดการศูนย์จัดการผ่านหน้าผู้ใช้งาน'
		);
	}
}

/**
 * Set the time-limited staff roles a volunteer holds in one shelter (#955, #1755): `grants` is the
 * whole set after the save, one per role, all of one shelter, issuer and expiry. In one `_users`
 * write a new role is issued, a role already granted is renewed or shortened (or left as it is when
 * its expiry is the same), and a coordinator grant here that is not in the set is revoked. Creates
 * the account on first grant and never touches an existing password. A role the account holds
 * without a grant (given by a shelter manager) is left alone.
 * Who may grant, and what, is decided by the caller except the target-account rules, which are
 * enforced here before any write. The audits, one per grant that changed, are written after the
 * `_users` write succeeds (FR-14).
 */
export async function grantCoordinatorRoles(input: {
	name: string;
	password: string;
	display_name: string;
	organization: string | null;
	phone: string | null;
	volunteer_id: string;
	/** `volunteer.user_name` of the profile, when it is already linked to an account. */
	linked_user_name: string | null;
	grants: readonly RoleGrant[];
	/** Who is granting, when not a coordinator (SA / SM giving a timed role). */
	viewer?: PhoneViewer;
}): Promise<{ created: boolean; unchanged: boolean; name: string }> {
	assertUsersWritable();
	const { volunteer_id, grants } = input;
	if (grants.length === 0) throw new ServiceError('VALIDATION', 'roles is required');
	const { shelter_code: code, granted_by: actor } = grants[0];
	const requested = grants.map((g) => g.role);
	if (!requested.every(isCoordinatorGrantableRole)) {
		throw new ServiceError('FORBIDDEN', 'A coordinator may not grant this role');
	}
	const docs = await fetchAllUserDocs();
	// A legacy mixed-case account is found by any casing; its stored name is the doc id.
	const existing = findUserDocIgnoringCase(docs, input.name);
	const name = existing?.name ?? input.name;
	if (existing) assertGrantableTarget(existing, volunteer_id, actor);
	const otherLinked = docs.find(
		(d) =>
			d.volunteer_id === volunteer_id && d.name !== name && hasShelterScope(d.roles ?? [], code)
	);
	if (
		otherLinked ||
		(input.linked_user_name &&
			input.linked_user_name !== name &&
			docs.some((d) => d.name === input.linked_user_name))
	) {
		throw new ServiceError(
			'CONFLICT',
			'อาสาสมัครนี้มีบัญชีอื่นแล้ว กรุณาให้ผู้จัดการศูนย์จัดการผ่านหน้าผู้ใช้งาน'
		);
	}

	if (!existing) {
		await createUser(
			{
				name,
				password: input.password,
				display_name: input.display_name,
				roles: rolesFromAssignments([{ shelter_code: code, capabilities: requested }]),
				personnel_type: 'volunteer',
				organization: input.organization,
				phone: input.phone,
				email: name,
				volunteer_id,
				must_change_password: true,
				role_grants: [...grants]
			},
			input.viewer ?? { kind: 'coordinator', shelter_code: code }
		);
		for (const grant of grants) {
			await recordRoleGrantAudit({
				shelter_code: code,
				user_name: name,
				reason: 'role_grant.issued',
				role: grant.role,
				expires_at: grant.expires_at,
				actor,
				verified_by: grant.verified_by
			});
		}
		return { created: true, unchanged: false, name };
	}

	const roles = existing.roles ?? [];
	const holds = (role: string) => hasCapabilityInShelter(roles, code, role);
	const previousOf = (role: string) => grantFor(existing.role_grants, code, role);
	// A role a manager gave here (no grant) stays the manager's (CR-221 A1-2): a grant of the same
	// role would share its compound role, and its expiry would take the permanent role with it.
	// Other roles may still be granted beside it.
	if (requested.some((role) => holds(role) && previousOf(role) === null)) {
		throw new ServiceError('FORBIDDEN', 'ตำแหน่งนี้ผู้จัดการศูนย์ให้ไว้แล้ว');
	}
	// Any coordinator of the shelter may renew, shorten or drop any grant here (CR-221 FR-17); the
	// issuer stays on the grant and the audit records the caller as `actor`. One write for the whole
	// set, so the shelter scope never lapses in between. Roles a manager gave stay as they are.
	const here = (existing.role_grants ?? []).filter((g) => g.shelter_code === code);
	const kept = new Set<string>(requested);
	const dropped = here.filter((g) => !kept.has(g.role));
	const changed = grants.filter(
		(g) => !holds(g.role) || Date.parse(previousOf(g.role)!.expires_at) !== Date.parse(g.expires_at)
	);
	if (dropped.length === 0 && changed.length === 0) {
		return { created: false, unchanged: true, name };
	}
	const droppedRoles = new Set(dropped.map((g) => g.role));
	const nextRoles =
		dropped.length === 0 && requested.every(holds)
			? roles
			: mergeShelterAssignment(roles, code, [
					...capabilitiesForShelter(roles, code).filter(
						(cap) => !droppedRoles.has(cap) && !kept.has(cap)
					),
					...requested
				]);
	// Editing a grant needs no new identity check (CR-221 FR-3), so a grant may carry none: it
	// keeps the verification it, or the grants already here, were issued under.
	const inherited = here.find((g) => g.verified_by)?.verified_by;
	const nextGrants = grants.map((grant): RoleGrant => {
		const previous = previousOf(grant.role);
		const verified_by = grant.verified_by ?? previous?.verified_by ?? inherited;
		return {
			...grant,
			...(previous ? { granted_by: previous.granted_by, granted_at: previous.granted_at } : {}),
			...(verified_by ? { verified_by } : {})
		};
	});
	const res = await adminRaw(`/_users/${userDocId(name)}`, 'PUT', {
		...existing,
		roles: nextRoles,
		shelter_id: shelterCodeFromRoles(nextRoles),
		role_grants: [
			...(existing.role_grants ?? []).filter((g) => g.shelter_code !== code),
			...nextGrants
		],
		edge_shelters: nextEdgeShelters(existing, nextRoles) // CR-171 FR-1
	});
	assertGrantWritten('grant volunteer role', res);
	for (const old of dropped) {
		await recordRoleGrantAudit({
			shelter_code: code,
			user_name: name,
			reason: 'role_grant.revoked',
			role: old.role,
			expires_at: old.expires_at,
			actor,
			granted_by: old.granted_by
		});
	}
	for (const { role, expires_at } of changed) {
		const previous = previousOf(role);
		await recordRoleGrantAudit({
			shelter_code: code,
			user_name: name,
			reason: !previous
				? 'role_grant.issued'
				: Date.parse(expires_at) < Date.parse(previous.expires_at)
					? 'role_grant.shortened'
					: 'role_grant.renewed',
			role,
			expires_at,
			...(previous ? { previous_expires_at: previous.expires_at } : {}),
			actor,
			...(previous ? { granted_by: previous.granted_by } : {}),
			verified_by: nextGrants.find((g) => g.role === role)?.verified_by
		});
	}
	return { created: false, unchanged: false, name };
}

/**
 * A coordinator takes back coordinator grants in their shelter (CR-221 FR-17), not only ones
 * they issued, in one `_users` write: each role and its grant go, and the shelter scope with the
 * last role there, as the worker sweep does for an expiry. Any role without a grant (given by a
 * manager) is 403 and nothing is written.
 * The audit records the caller as `actor` and the original issuer as `granted_by`. The account
 * and password stay.
 */
export async function revokeCoordinatorGrants(input: {
	name: string;
	volunteer_id: string;
	shelter_code: string;
	roles: readonly string[];
	actor: string;
}): Promise<void> {
	assertUsersWritable();
	const { volunteer_id, shelter_code: code, roles, actor } = input;
	if (roles.length === 0) throw new ServiceError('VALIDATION', 'roles is required');
	if (!roles.every(isCoordinatorGrantableRole)) {
		throw new ServiceError('FORBIDDEN', 'A coordinator may not revoke this role');
	}
	const doc = await readUserDoc(await storedUserName(input.name), 'read user');
	const name = doc.name;
	const revoked = roles.flatMap((role) => grantFor(doc.role_grants, code, role) ?? []);
	if (doc.volunteer_id !== volunteer_id || revoked.length !== roles.length) {
		throw new ServiceError('FORBIDDEN', 'ไม่พบสิทธิ์ที่ผู้ประสานงานถอนได้ในศูนย์นี้');
	}
	const next = revoked.reduce(
		(left, grant) => withoutGrantedRole(left.roles, left.role_grants, code, grant.role),
		{ roles: doc.roles ?? [], role_grants: doc.role_grants ?? [] }
	);
	const res = await adminRaw(`/_users/${userDocId(name)}`, 'PUT', {
		...doc,
		roles: next.roles,
		role_grants: next.role_grants,
		shelter_id: shelterCodeFromRoles(next.roles),
		edge_shelters: nextEdgeShelters(doc, next.roles) // CR-171 FR-1
	});
	assertGrantWritten('revoke volunteer role', res);
	for (const grant of revoked) {
		await recordRoleGrantAudit({
			shelter_code: code,
			user_name: name,
			reason: 'role_grant.revoked',
			role: grant.role,
			expires_at: grant.expires_at,
			actor,
			granted_by: grant.granted_by
		});
	}
}

/**
 * What the coordinator dialog may know about the account linked to a volunteer, in one shelter
 * (FR-8, #1044): whether it exists, its grants there, and the roles a manager gave there (no
 * grant). Never the account doc. A missing account, or one linked to another volunteer, counts as
 * none.
 */
export async function readVolunteerAccount(input: {
	name: string;
	volunteer_id: string;
	shelter_code: string;
}): Promise<{ exists: boolean; grants: RoleGrant[]; permanent_roles: string[] }> {
	const none = { exists: false, grants: [], permanent_roles: [] };
	const got = await adminRaw(`/_users/${userDocId(input.name)}`, 'GET');
	if (got.status === 404) return none;
	if (got.status >= 400) throw serviceErrorFromCouch('read user', got.status, got.data);
	const doc = got.data as CouchUserDoc;
	if (doc.volunteer_id !== input.volunteer_id || isDeletedUserDoc(doc)) return none; // CR-171 FR-5
	const grants = (doc.role_grants ?? []).filter((g) => g.shelter_code === input.shelter_code);
	const granted = new Set(grants.map((g) => g.role));
	return {
		exists: true,
		grants,
		permanent_roles: capabilitiesForShelter(doc.roles ?? [], input.shelter_code).filter(
			(role) => !granted.has(role)
		)
	};
}

/** One volunteer account as the shelter's volunteer table shows it (#1044). */
export type ShelterVolunteerAccount = {
	volunteer_id: string;
	name: string;
	active: boolean;
	/** Coordinator grants in this shelter, each with its expiry and who issued it. */
	grants: { role: string; expires_at: string; granted_by: string }[];
	/** Roles a manager gave in this shelter (no expiry). */
	permanent_roles: string[];
};

/** The only `_users` fields `ShelterVolunteerAccount` is built from; never a hash, salt or key. */
const SHELTER_ACCOUNT_FIELDS = [
	'_id',
	'name',
	'personnel_type',
	'volunteer_id',
	'active',
	'roles',
	'role_grants',
	'deleted_at'
];

/**
 * The accounts linked to a shelter's volunteer profiles, read in one request (#1044). A profile
 * whose `user_name` points at no account, or at an account linked to another volunteer, is left
 * out. Kept even when it holds nothing in the shelter any more: that is the "expired" state.
 *
 * `narrow` reads only `SHELTER_ACCOUNT_FIELDS` (`_find` + `fields`) instead of whole user docs:
 * for the anonymous portal path, so a password hash or salt is never loaded for a phone-number
 * request. The back-office keeps the whole-doc read.
 */
export async function readShelterVolunteerAccounts(
	links: readonly { volunteer_id: string; name: string }[],
	shelterCode: string,
	opts: { narrow?: boolean } = {}
): Promise<ShelterVolunteerAccount[]> {
	if (links.length === 0) return [];
	// `_all_docs` keys are raw doc ids; `userDocId` is URL-encoded for paths.
	const idOf = (name: string) => `${USER_PREFIX}${name}`;
	const ids = [...new Set(links.map((link) => idOf(link.name)))];
	let docs: Map<string, CouchUserDoc>;
	if (opts.narrow) {
		const res = await adminRaw('/_users/_find', 'POST', {
			selector: { _id: { $in: ids } },
			fields: SHELTER_ACCOUNT_FIELDS,
			limit: ids.length
		});
		if (res.status >= 400) throw serviceErrorFromCouch('read users', res.status, res.data);
		const found = (res.data as { docs?: CouchUserDoc[] } | null)?.docs ?? [];
		docs = new Map(found.map((doc) => [doc._id, doc] as const));
	} else {
		const res = await adminRaw('/_users/_all_docs?include_docs=true', 'POST', { keys: ids });
		if (res.status >= 400) throw serviceErrorFromCouch('read users', res.status, res.data);
		const rows = (res.data as { rows?: { key: string; doc?: CouchUserDoc | null }[] })?.rows ?? [];
		docs = new Map(rows.flatMap((row) => (row.doc ? [[row.key, row.doc] as const] : [])));
	}
	return links.flatMap((link) => {
		const doc = docs.get(idOf(link.name));
		// Only the volunteer's own volunteer account counts (CR-221 FR-6, FR-7), as in
		// `readVolunteerAccount`: never a staff account a profile's `user_name` happens to name.
		if (
			!doc ||
			isDeletedUserDoc(doc) || // CR-171 FR-5
			doc.personnel_type !== 'volunteer' ||
			doc.volunteer_id !== link.volunteer_id
		) {
			return [];
		}
		const grants = (doc.role_grants ?? []).filter((g) => g.shelter_code === shelterCode);
		const granted = new Set(grants.map((g) => g.role));
		return [
			{
				volunteer_id: link.volunteer_id,
				name: doc.name,
				active: doc.active ?? true,
				grants: grants.map((g) => ({
					role: g.role,
					expires_at: g.expires_at,
					granted_by: g.granted_by
				})),
				permanent_roles: capabilitiesForShelter(doc.roles ?? [], shelterCode).filter(
					(role) => !granted.has(role)
				)
			}
		];
	});
}

/** List users, scoped: SA sees all; a manager sees the users of the shelter they work in (#477). */
export async function listUsers(caller: Caller): Promise<UserSummary[]> {
	const bootstrap = bootstrapAdminName();
	const all = (await fetchAllUserDocs())
		.filter((d) => !isProtectedBootstrapAdmin(d, bootstrap))
		.map(toSummary);
	if (caller.isSA) return all;
	// The shelter the manager works in (#477), not every shelter they manage.
	const active = activeManagerShelter(caller);
	const codes = active ? [active] : [];
	return all.filter((u) => codes.some((code) => hasShelterScope(u.roles, code)));
}

/** Roleless technical logins (BFF public writer, printing service) — never a person acting. */
function technicalAccountNames(): Set<string> {
	return new Set(
		[publicWriterName(), printingServiceName(), 'public_writer', 'printing_service'].filter(
			(name): name is string => !!name
		)
	);
}

/**
 * Accounts the audit log may be filtered by: those of the shelter (inactive ones and volunteers
 * too, their entries remain), then the system admins, who act in every shelter. Without a scope,
 * every account but the technical ones; with the central one, system admins only. `adminsActed`
 * narrows the system admins to those it returns (for a shelter: the ones its log names). Names
 * only, no contact/PII.
 */
export async function listAuditActors(
	scope?: string,
	adminsActed?: (admins: readonly string[]) => Promise<Set<string>>
): Promise<AuditActorOption[]> {
	const bootstrap = bootstrapAdminName();
	const option = (d: CouchUserDoc): AuditActorOption => ({
		name: d.name,
		display_name: toSummary(d).display_name ?? null
	});
	const byLabel = (a: AuditActorOption, b: AuditActorOption) =>
		(a.display_name ?? a.name).localeCompare(b.display_name ?? b.name, 'th');
	const docs = await fetchAllUserDocs();
	const isAdmin = (d: CouchUserDoc) => d.name === bootstrap || isSystemAdmin(d.roles ?? []);
	const admins = docs.filter(isAdmin).map(option);
	// The bootstrap admin lives in CouchDB's config and usually has no `_users` doc.
	if (!admins.some((a) => a.name === bootstrap)) {
		admins.push({ name: bootstrap, display_name: null });
	}
	const shown = adminsActed ? await adminsActed(admins.map((a) => a.name)) : null;
	const listedAdmins = shown ? admins.filter((a) => shown.has(a.name)) : admins;
	const technical = technicalAccountNames();
	const members = docs
		.filter((d) => !isAdmin(d) && !technical.has(d.name))
		.filter((d) => {
			if (scope === undefined) return true;
			return scope !== AUDIT_CENTRAL_SCOPE && hasShelterScope(d.roles ?? [], scope);
		})
		.map(option);
	return [...members.sort(byLabel), ...listedAdmins.sort(byLabel)];
}

/** Minimal colleague entry — enough to pick a handover target, no contact/PII fields. */
export interface StaffDirectoryEntry {
	name: string;
	display_name: string | null;
}

/**
 * Active staff of a shelter (incident handover picker, IL-P5): holds at least one shelter
 * capability for `code` and is not a volunteer account (`personnel_type = volunteer`).
 * Optional `capabilities` narrows to staff holding at least one of them in `code`.
 * Callers are gated by `requireShelterScopeOrSA` — colleagues' names only, no contact/PII.
 */
export async function listShelterStaffDirectory(
	code: string,
	opts?: { capabilities?: readonly string[] }
): Promise<StaffDirectoryEntry[]> {
	const wanted = opts?.capabilities;
	const bootstrap = bootstrapAdminName();
	return (await fetchAllUserDocs())
		.filter((d) => !isProtectedBootstrapAdmin(d, bootstrap))
		.filter((d) => (d.active ?? true) && d.personnel_type !== 'volunteer')
		.filter((d) => {
			const caps = capabilitiesForShelter(d.roles ?? [], code);
			return wanted ? caps.some((c) => wanted.includes(c)) : caps.length > 0;
		})
		.map((d) => ({ name: d.name, display_name: toSummary(d).display_name ?? null }))
		.sort((a, b) => (a.display_name ?? a.name).localeCompare(b.display_name ?? b.name, 'th'));
}

function managerMayMutateTarget(caller: Caller, targetRoles: readonly string[]): string {
	if (isAppSystemAdmin(targetRoles)) {
		throw new ServiceError('FORBIDDEN', 'A manager may not modify a system admin');
	}
	const code = activeManagerShelter(caller);
	if (!code) {
		throw new ServiceError('FORBIDDEN', 'Manager has no shelter scope');
	}
	// Never a manager of ANY shelter, not only one this caller manages: the write can change the
	// password, reset it or unlink MFA, so a manager of SH002 must not take over an SH001 manager
	// who is merely staff in SH002 (PR #1523 review). Only a system admin edits managers.
	if (managerShelterCodes(targetRoles).length > 0) {
		throw new ServiceError('FORBIDDEN', 'A manager may not modify another shelter manager');
	}
	// Allow add-from-outside: target need not already be in this shelter.
	const capsHere = capabilitiesForShelter(targetRoles, code);
	const staff = STAFF_CAPABILITIES as readonly string[];
	if (capsHere.some((c) => !staff.includes(c))) {
		throw new ServiceError('FORBIDDEN', 'A manager may only manage staff users in their shelter');
	}
	return code;
}

/**
 * One `404` for "no such account" and "not in the shelter you work in" (CR-276 FR-14): a phone
 * number is the username, so a different answer would let a manager probe other shelters.
 */
export const MANAGED_TARGET_NOT_FOUND = 'ไม่พบผู้ใช้';

/**
 * Read the target of a manager's per-user action (reset password, MFA unlink, staff card —
 * CR-276 FR-9..14). Missing, soft-deleted (CR-171), replication accounts and accounts without
 * `shelter:{shelter the caller works in}` all throw the same `NOT_FOUND`, before any other rule
 * (volunteer `409`, manager/SA `403`, …) so none of those leak that the account exists. The
 * bootstrap admin is answered as not found too (CR-276 Acceptance), never `403`.
 */
export async function readManagerTarget(caller: Caller, name: string): Promise<CouchUserDoc> {
	const code = activeManagerShelter(caller);
	const got = await adminRaw(`/_users/${userDocId(name)}`, 'GET');
	const missingDb =
		got.status === 404 &&
		(got.data as { reason?: string } | null)?.reason === 'Database does not exist.';
	if (missingDb || (got.status >= 400 && got.status !== 404)) {
		throw serviceErrorFromCouch('read user', got.status, got.data);
	}
	const doc = got.status === 404 ? null : (got.data as CouchUserDoc);
	if (doc && isProtectedBootstrapAdmin(doc, bootstrapAdminName())) {
		logBlockedBootstrapAdmin(caller.name, name, 'manager action');
	}
	if (
		!doc ||
		!code ||
		isDeletedUserDoc(doc) ||
		isReplUserDoc(doc) ||
		isProtectedBootstrapAdmin(doc, bootstrapAdminName()) ||
		!hasShelterScope(doc.roles ?? [], code)
	) {
		throw new ServiceError('NOT_FOUND', MANAGED_TARGET_NOT_FOUND);
	}
	return doc;
}

/**
 * Every shelter the target belongs to must be one the caller manages (CR-276 FR-10 step 3,
 * CR-211 FR-SQR-12): otherwise a manager could pull an SH001 staff into SH002, reset the password
 * or unlink MFA, sign in as them and act in SH001.
 */
export function assertManagerCoversTarget(
	caller: Caller,
	targetRoles: readonly string[],
	message: string
): void {
	const managed = managerShelterCodes(caller.roles);
	const targetCodes = shelterCodesFromRoles(targetRoles);
	if (targetCodes.length === 0 || targetCodes.some((code) => !managed.includes(code))) {
		throw new ServiceError('FORBIDDEN', message);
	}
}

/** A manager's reset / MFA unlink of `name` (CR-276 FR-10): `404` first, then the `403` rules. */
async function readTargetForCredentialChange(caller: Caller, name: string): Promise<CouchUserDoc> {
	const doc = await readManagerTarget(caller, name);
	managerMayMutateTarget(caller, doc.roles ?? []);
	assertManagerCoversTarget(
		caller,
		doc.roles ?? [],
		'A manager may only change sign-in for users whose every shelter they manage'
	);
	return doc;
}

/** `doc` as a soft delete leaves it: no roles, an unknown password, who closed it and why. */
function softDeletedDoc(doc: CouchUserDoc, actor: string, reason: string): CouchUserDoc {
	return withLockedPassword({
		...doc,
		roles: [],
		shelter_id: null,
		active: false,
		deleted_at: new Date().toISOString(),
		deleted_by: actor,
		deleted_reason: reason,
		edge_shelters: nextEdgeShelters(doc, [])
	} as CouchUserDoc);
}

/**
 * Delete a user. A manager strips own-shelter assignment; full delete only if no shelters remain.
 * `reason` is required (#1681 FR-17) and kept on the soft-deleted doc (FR-19).
 */
export async function deleteUser(
	name: string,
	caller: Caller,
	reason: string
): Promise<UserDeleteResult> {
	assertUsersWritable();
	const deletedReason = normalizeDeleteReason(reason);
	const doc = await readUserDoc(name, 'read user');

	if (isProtectedBootstrapAdmin(doc, bootstrapAdminName())) {
		rejectBootstrapMutation(caller, name, 'delete');
	}

	if (!caller.isSA) {
		const code = managerMayMutateTarget(caller, doc.roles ?? []);
		if (!hasShelterScope(doc.roles ?? [], code)) {
			throw new ServiceError('FORBIDDEN', 'A manager may only remove users in their own shelter');
		}
		const remaining = mergeShelterAssignment(doc.roles ?? [], code, []);
		if (remaining.length > 0) {
			// The shelter's grants go with its roles, or a later permanent re-grant would expire.
			const roleGrants = pruneRoleGrants(doc.role_grants, remaining);
			const updatedDoc = {
				...doc,
				...(doc.role_grants !== undefined ? { role_grants: roleGrants } : {}),
				roles: remaining,
				shelter_id: shelterCodeFromRoles(remaining),
				edge_shelters: nextEdgeShelters(doc, remaining)
			};
			const res = await adminRaw(`/_users/${userDocId(name)}`, 'PUT', updatedDoc);
			if (res.status >= 400) throw serviceErrorFromCouch('delete user', res.status, res.data);
			await auditDroppedGrants(name, doc.role_grants, roleGrants, remaining, [], caller.name);
			return { deleted: false, before: doc, after: updatedDoc as CouchUserDoc };
		}
	} else {
		await assertNotLastAppSa(doc);
	}

	// CR-171 FR-3 — never DELETE: a tombstone has no `roles`, so the filtered edge replica would
	// never receive it. Soft delete keeps `edge_shelters`, so the new revision still replicates.
	const softDeleted = softDeletedDoc(doc, caller.name, deletedReason);

	const res = await adminRaw(`/_users/${userDocId(name)}`, 'PUT', softDeleted);
	if (res.status >= 400) throw serviceErrorFromCouch('delete user', res.status, res.data);
	return { deleted: true, before: doc, after: softDeleted };
}

export type VolunteerAccountRemoval = UserWriteResult & {
	/**
	 * `deleted`: soft-deleted. `removed_here`: this shelter's roles are gone, the account lives on in
	 * other shelters. `suspended`: left as the admin suspended it. `none`: no such account.
	 */
	outcome: 'deleted' | 'removed_here' | 'suspended' | 'none';
};

/**
 * Take a volunteer's account out of one shelter (CR-221 decision log 2026-12-23): the roles held
 * there go, permanent ones included, with their grants; an account left with no shelter is
 * soft-deleted. The same for SA, SM and VC, so another shelter never loses the person. Only the
 * profile's own volunteer account counts: anything else its `user_name` names is `none`, so a
 * staff account is never touched and a retry succeeds. Who may act in the shelter is checked by
 * the caller; `asCoordinator` adds the limits of a volunteer coordinator.
 */
export async function removeVolunteerAccount(input: {
	name: string;
	volunteer_id: string;
	shelter_code: string;
	reason: unknown;
	actor: string;
	actorIsSA: boolean;
	asCoordinator: boolean;
	/** Closing the profile: a suspended account does not stop a coordinator, it is left as it is. */
	closingProfile: boolean;
}): Promise<VolunteerAccountRemoval> {
	const { shelter_code: code, actor } = input;
	const none: VolunteerAccountRemoval = { outcome: 'none', before: null, after: null };
	const got = await adminRaw(`/_users/${userDocId(input.name)}`, 'GET');
	if (got.status === 404) return none;
	if (got.status >= 400) throw serviceErrorFromCouch('read user', got.status, got.data);
	const doc = got.data as CouchUserDoc;
	if (
		isDeletedUserDoc(doc) ||
		isReplUserDoc(doc) ||
		doc.personnel_type !== 'volunteer' ||
		doc.volunteer_id !== input.volunteer_id
	) {
		return none;
	}

	const roles = doc.roles ?? [];
	if (doc.name === actor) {
		throw new ServiceError('FORBIDDEN', 'ลบบัญชีของตัวเองไม่ได้');
	}
	const managerHere = hasCapabilityInShelter(roles, code, SHELTER_MANAGER);
	if (
		isProtectedBootstrapAdmin(doc, bootstrapAdminName()) ||
		isSystemAdmin(roles) ||
		(managerHere && !input.actorIsSA) ||
		(input.asCoordinator && hasCapabilityInShelter(roles, code, VOLUNTEER_COORDINATOR))
	) {
		throw new ServiceError('FORBIDDEN', 'บัญชีนี้ต้องให้ผู้ดูแลระบบหรือผู้จัดการศูนย์จัดการ');
	}
	// CR-221 FR-23: a restore makes the account active again, so a coordinator who could delete a
	// suspended account could also lift the suspension.
	if (input.asCoordinator && doc.active === false) {
		if (input.closingProfile) return { outcome: 'suspended', before: doc, after: doc };
		throw new ServiceError('FORBIDDEN', 'บัญชีถูกระงับโดยผู้ดูแลระบบ ลบไม่ได้');
	}

	assertUsersWritable();
	const reason = normalizeDeleteReason(input.reason);
	const remaining = mergeShelterAssignment(roles, code, []);
	const deleted = shelterCodesFromRoles(remaining).length === 0;
	const finalRoles = deleted ? [] : remaining;
	const grants = deleted ? [] : pruneRoleGrants(doc.role_grants, finalRoles);
	const next: CouchUserDoc = {
		...(deleted
			? softDeletedDoc(doc, actor, reason)
			: {
					...doc,
					roles: finalRoles,
					shelter_id: shelterCodeFromRoles(finalRoles),
					edge_shelters: nextEdgeShelters(doc, finalRoles)
				}),
		...(doc.role_grants !== undefined ? { role_grants: grants } : {})
	};
	// Nothing held here and still used elsewhere: there is nothing to take.
	if (!deleted && !holdsShelter(doc, code)) {
		return { outcome: 'removed_here', before: doc, after: doc };
	}
	const res = await adminRaw(`/_users/${userDocId(doc.name)}`, 'PUT', next);
	assertGrantWritten('remove volunteer account', res);
	await auditDroppedGrants(doc.name, doc.role_grants, grants, finalRoles, [], actor);
	return { outcome: deleted ? 'deleted' : 'removed_here', before: doc, after: next };
}

/**
 * The volunteer's own deleted account, when it once held a role in this shelter. Its name and date
 * only: a coordinator is not told who closed it or why (CR-273 FR-24).
 */
export async function readDeletedVolunteerAccount(input: {
	name: string;
	volunteer_id: string;
	shelter_code: string;
}): Promise<{ name: string; deleted_at: string } | null> {
	const got = await adminRaw(`/_users/${userDocId(input.name)}`, 'GET');
	if (got.status === 404) return null;
	if (got.status >= 400) throw serviceErrorFromCouch('read user', got.status, got.data);
	const doc = got.data as CouchUserDoc;
	return isRestorableByCoordinator(doc, input)
		? { name: doc.name, deleted_at: doc.deleted_at as string }
		: null;
}

function isRestorableByCoordinator(
	doc: CouchUserDoc,
	input: { volunteer_id: string; shelter_code: string }
): boolean {
	return (
		isDeletedUserDoc(doc) &&
		!isReplUserDoc(doc) &&
		!isProtectedBootstrapAdmin(doc, bootstrapAdminName()) &&
		doc.personnel_type === 'volunteer' &&
		doc.volunteer_id === input.volunteer_id &&
		(doc.edge_shelters ?? []).includes(input.shelter_code)
	);
}

/**
 * A coordinator restores the volunteer's deleted account under its own name with time-limited
 * roles only (CR-221 decision log 2026-12-23): never a permanent one. `grants` is one per role,
 * all of one shelter, issuer and expiry. The caller has checked the role,
 * the expiry, the open profile and its identity in this shelter.
 */
export async function restoreVolunteerWithGrant(input: {
	name: string;
	volunteer_id: string;
	password: string;
	grants: readonly RoleGrant[];
	/** Who is granting, when not a coordinator (SA / SM giving a timed role). */
	viewer?: PhoneViewer;
}): Promise<UserRestoreResult> {
	assertUsersWritable();
	const { grants } = input;
	if (grants.length === 0) throw new ServiceError('VALIDATION', 'roles is required');
	const { shelter_code: code, granted_by: actor } = grants[0];
	const requested = grants.map((g) => g.role);
	if (!requested.every(isCoordinatorGrantableRole)) {
		throw new ServiceError('FORBIDDEN', 'A coordinator may not grant this role');
	}
	const got = await adminRaw(`/_users/${userDocId(input.name)}`, 'GET');
	if (got.status === 404) throw new ServiceError('NOT_FOUND', MANAGED_TARGET_NOT_FOUND);
	if (got.status >= 400) throw serviceErrorFromCouch('read user', got.status, got.data);
	const doc = got.data as CouchUserDoc;
	if (!isRestorableByCoordinator(doc, { volunteer_id: input.volunteer_id, shelter_code: code })) {
		if (!isDeletedUserDoc(doc)) throw new ServiceError('CONFLICT', 'บัญชีนี้ยังใช้งานอยู่');
		throw new ServiceError('FORBIDDEN', 'กู้คืนได้เฉพาะบัญชีอาสาสมัครที่เคยอยู่ศูนย์ของคุณ');
	}
	const roles = rolesFromAssignments([{ shelter_code: code, capabilities: requested }]);
	const { restored, record } = await restoredUserDoc(doc, {
		roles,
		password: input.password,
		roleGrants: [...grants],
		actor,
		viewer: input.viewer ?? { kind: 'coordinator', shelter_code: code }
	});
	const res = await adminRaw(`/_users/${userDocId(doc.name)}`, 'PUT', restored);
	assertGrantWritten('restore user', res);
	for (const grant of grants) {
		await recordRoleGrantAudit({
			shelter_code: code,
			user_name: doc.name,
			reason: 'role_grant.issued',
			role: grant.role,
			expires_at: grant.expires_at,
			actor,
			verified_by: grant.verified_by
		});
	}
	return { before: doc, after: restored, record };
}

/**
 * The shelter a manager restores in (#1681 FR-1): the one they work in, when the deleted account
 * once held a role there (`edge_shelters`). `null` = out of scope. A system admin needs none.
 */
function managerRestoreShelter(caller: Caller, doc: CouchUserDoc): string | null {
	const code = activeManagerShelter(caller);
	if (!code || !managerShelterCodes(caller.roles).includes(code)) return null;
	return (doc.edge_shelters ?? []).includes(code) ? code : null;
}

/** May `caller` see the close / restore history of the live account `doc` (#1681 FR-24)? */
function mayReadDeletionHistory(caller: Caller, doc: CouchUserDoc): boolean {
	if (caller.isSA) return true;
	const code = activeManagerShelter(caller);
	return Boolean(
		code &&
		managerShelterCodes(caller.roles).includes(code) &&
		hasShelterScope(doc.roles ?? [], code)
	);
}

/** History newest first, with who closed and who restored each round by display name. */
async function deletionHistoryView(
	history: readonly DeletionRecord[] | undefined
): Promise<DeletionRecordView[]> {
	const records = [...(history ?? [])];
	if (records.length === 0) return [];
	const names = await getDisplayNames(
		records.flatMap((r) => [r.deleted_by ?? '', r.restored_by]).filter(Boolean)
	);
	// Append-only, so the stored order is oldest first.
	return records.reverse().map((r) => ({
		...r,
		deleted_by_display_name: (r.deleted_by && names.get(r.deleted_by)) || null,
		restored_by_display_name: names.get(r.restored_by) ?? null
	}));
}

/**
 * The soft-deleted account `name`, as a restore banner shows it (#1681 FR-8). `null` when there is
 * no such doc, it is live, or the caller may not restore it: a manager out of scope is not told
 * that a deleted account exists.
 */
export async function readDeletedUser(
	name: string,
	caller: Caller
): Promise<DeletedUserInfo | null> {
	const got = await adminRaw(`/_users/${userDocId(name)}`, 'GET');
	if (got.status === 404) return null;
	if (got.status >= 400) throw serviceErrorFromCouch('read user', got.status, got.data);
	const doc = got.data as CouchUserDoc;
	if (!isDeletedUserDoc(doc) || isReplUserDoc(doc)) return null;
	if (isProtectedBootstrapAdmin(doc, bootstrapAdminName())) return null;
	if (!caller.isSA && !managerRestoreShelter(caller, doc)) return null;
	const names = doc.deleted_by ? await getDisplayNames([doc.deleted_by]) : new Map();
	return {
		name: doc.name,
		display_name: doc.display_name ?? null,
		personnel_type: doc.personnel_type ?? 'staff',
		volunteer_id: doc.volunteer_id ?? null,
		deleted_at: doc.deleted_at as string,
		deleted_by: doc.deleted_by ?? null,
		deleted_by_display_name: (doc.deleted_by && names.get(doc.deleted_by)) || null,
		deleted_reason: doc.deleted_reason ?? null,
		deletion_history: await deletionHistoryView(doc.deletion_history)
	};
}

/**
 * The close / restore history of the live account `name` (#1681 FR-23, FR-24): a system admin, or
 * the manager of a shelter the account holds a role in. Anyone else → FORBIDDEN.
 */
export async function readDeletionHistory(
	name: string,
	caller: Caller
): Promise<DeletionRecordView[]> {
	const doc = await readUserDoc(name, 'read user');
	if (
		isProtectedBootstrapAdmin(doc, bootstrapAdminName()) ||
		!mayReadDeletionHistory(caller, doc)
	) {
		throw new ServiceError('FORBIDDEN', 'ไม่มีสิทธิ์ดูประวัติการปิดบัญชีนี้');
	}
	return deletionHistoryView(doc.deletion_history);
}

export type UserRestoreResult = UserWriteResult & { record: DeletionRecord };

/** The one write that brings `doc` back: checks the password, phone and profile, then builds it. */
async function restoredUserDoc(
	doc: CouchUserDoc,
	input: {
		roles: string[];
		password: string;
		roleGrants: RoleGrant[];
		actor: string;
		viewer: PhoneViewer;
	}
): Promise<{ restored: CouchUserDoc; record: DeletionRecord }> {
	const personnelType = doc.personnel_type ?? 'staff';
	const password = validateProvisionedPassword(input.password, {
		phone: doc.phone,
		personnelType,
		mustChangePassword: true
	});
	// While the account was deleted its phone and profile were free to take (CR-171 FR-7).
	const phone = normalizePhone(doc.phone);
	if (phone && PHONE_LOGIN_RE.test(phone)) {
		await assertPhoneAvailable(phone, doc.name, input.viewer);
	}
	await assertVolunteerProfileUnlinked(doc.name, doc.volunteer_id);

	const record: DeletionRecord = {
		deleted_at: doc.deleted_at as string,
		deleted_by: doc.deleted_by ?? null,
		deleted_reason: doc.deleted_reason ?? null,
		restored_at: new Date().toISOString(),
		restored_by: input.actor
	};
	const restored = {
		...doc,
		roles: input.roles,
		shelter_id: shelterCodeFromRoles(input.roles),
		edge_shelters: nextEdgeShelters(doc, input.roles),
		active: true,
		password,
		must_change_password: true,
		security_question: null,
		// OD-3 — the Google / ThaID subject may have been linked to another account meanwhile.
		mfa: null,
		// Old grants would expire (and revoke) the roles given now.
		...(doc.role_grants !== undefined || input.roleGrants.length > 0
			? { role_grants: input.roleGrants }
			: {}),
		...(doc.volunteer_id || personnelType === 'volunteer'
			? {}
			: { staff_token_hash: await mintStaffTokenHash() }),
		deleted_at: null,
		deleted_by: null,
		deleted_reason: null,
		deletion_history: [...(doc.deletion_history ?? []), record]
	} as CouchUserDoc & { password?: string; password_sha?: string; derived_key?: string };
	delete restored.password_sha;
	delete restored.derived_key;
	delete restored.salt;
	return { restored, record };
}

/**
 * Restore a soft-deleted account under its own name (#1681, amends CR-171 FR-6): one PUT that
 * moves the close into `deletion_history`, gives `roles`, sets a new password that must be changed
 * on first login and clears MFA. A system admin restores any account; a manager only one that was
 * in their shelter, with roles of that shelter only (FR-1, FR-3).
 */
export async function restoreUser(
	name: string,
	input: { roles: readonly string[]; password: string },
	caller: Caller,
	options: VolunteerRoleOptions
): Promise<UserRestoreResult> {
	assertUsersWritable();
	const got = await adminRaw(`/_users/${userDocId(name)}`, 'GET');
	if (got.status === 404) throw new ServiceError('NOT_FOUND', `User "${name}" not found`);
	if (got.status >= 400) throw serviceErrorFromCouch('read user', got.status, got.data);
	const doc = got.data as CouchUserDoc;
	if (isReplUserDoc(doc) || isProtectedBootstrapAdmin(doc, bootstrapAdminName())) {
		throw new ServiceError('FORBIDDEN', 'Cannot restore this account');
	}
	if (!isDeletedUserDoc(doc)) throw new ServiceError('CONFLICT', 'บัญชีนี้ยังใช้งานอยู่');

	const roles = [...input.roles];
	if (roles.length === 0) {
		throw new ServiceError('VALIDATION', 'กรุณาเลือกสิทธิ์อย่างน้อยหนึ่งศูนย์ก่อนกู้คืนบัญชี');
	}
	if (!caller.isSA) {
		const code = managerRestoreShelter(caller, doc);
		if (!code) throw new ServiceError('FORBIDDEN', 'กู้คืนได้เฉพาะบัญชีที่เคยอยู่ศูนย์ของคุณ');
		const ownShelterOnly = roles.every(
			(r) => r === shelterScopeRole(code) || parseCompoundCapability(r)?.code === code
		);
		if (!ownShelterOnly || !roles.includes(shelterScopeRole(code)) || !isStaffOnly(roles)) {
			throw new ServiceError('FORBIDDEN', `ให้สิทธิ์ได้เฉพาะบทบาทเจ้าหน้าที่ของศูนย์ ${code}`);
		}
	}

	const personnelType = doc.personnel_type ?? 'staff';
	const issued = personnelType === 'volunteer' ? addedShelterRoles([], roles) : [];
	if (personnelType === 'volunteer') {
		for (const code of shelterCodesFromRoles(roles)) {
			if (capabilitiesForShelter(roles, code).length === 0) {
				throw new ServiceError(
					'VALIDATION',
					`บัญชีจิตอาสาไม่สามารถถือสิทธิ์ประจำศูนย์ ${code} โดยไม่มีบทบาทหน้าที่ได้`
				);
			}
		}
		if (issued.length > 0) {
			if (!doc.volunteer_id) {
				throw new ServiceError('VALIDATION', 'อาสาสมัครต้องยืนยันตัวตนก่อนจึงจะออกสิทธิ์ได้');
			}
			await options.verifyVolunteerRoles(
				[...new Set(issued.map((r) => r.shelter_code))],
				doc.volunteer_id
			);
		}
	}
	const { restored, record } = await restoredUserDoc(doc, {
		roles,
		password: input.password,
		roleGrants: [],
		actor: caller.name,
		viewer: phoneViewerOf(caller)
	});

	const res = await adminRaw(`/_users/${userDocId(name)}`, 'PUT', restored);
	assertGrantWritten('restore user', res);
	if (issued.length > 0) {
		try {
			await auditPermanentRoles(name, issued, caller.name);
		} catch (auditErr) {
			// Fail-closed (FR-7): never leave a restored account whose roles were not audited.
			const latest = await readUserDoc(name, 'rollback unaudited restore');
			await adminRaw(`/_users/${userDocId(name)}`, 'PUT', { ...doc, _rev: latest._rev });
			throw auditErr;
		}
	}
	return { before: doc, after: restored, record };
}

// ===== Shelter hard delete (CR-277 FR-14 step 1, FR-16) =====

/** Does this account hold anything of the shelter — a role or a time-limited grant? */
function holdsShelter(doc: CouchUserDoc, code: string): boolean {
	const roles = doc.roles ?? [];
	return (
		rolesWithoutShelter(roles, code).length !== roles.length ||
		(doc.role_grants ?? []).some((g) => g.shelter_code === code)
	);
}

/** Every account (deleted ones too — they may still carry grants) except repl:* (#1298). */
async function fetchUserDocsHolding(code: string): Promise<CouchUserDoc[]> {
	const res = await adminRaw('/_users/_all_docs?include_docs=true', 'GET');
	if (res.status >= 400) throw serviceErrorFromCouch('list users', res.status, res.data);
	const rows = (res.data as { rows?: { id: string; doc: CouchUserDoc }[] })?.rows ?? [];
	return rows
		.filter((r) => r.id.startsWith(USER_PREFIX) && r.doc && !isReplUserDoc(r.doc))
		.map((r) => r.doc)
		.filter((doc) => holdsShelter(doc, code));
}

/** How many accounts a hard delete of the shelter would take its roles from (FR-23 dialog). */
export async function countUsersHoldingShelter(code: string): Promise<number> {
	return (await fetchUserDocsHolding(code)).length;
}

/**
 * FR-14 step 1: take the shelter's `shelter:{code}`, `{code}:*` roles and `role_grants` off every
 * account. `edge_shelters` keeps the code (CR-171 FR-2, append-only) and an account left with no
 * shelter stays as it is (FR-16, D-5). The grants are not audited per grant: that audit lives in
 * `shelter_{code}`, which the hard delete removes next. Idempotent — a re-run finds nobody left.
 * Returns how many accounts changed.
 */
export async function stripShelterFromAllUsers(code: string): Promise<number> {
	assertUsersWritable();
	let changed = 0;
	for (const listed of await fetchUserDocsHolding(code)) {
		for (let attempt = 0; ; attempt++) {
			const doc =
				attempt === 0 ? listed : await readUserDocIncludingDeleted(listed.name, 'read user');
			if (!holdsShelter(doc, code)) break;
			const roles = rolesWithoutShelter(doc.roles ?? [], code);
			const updated: CouchUserDoc = {
				...doc,
				roles,
				...(doc.role_grants !== undefined
					? { role_grants: doc.role_grants.filter((g) => g.shelter_code !== code) }
					: {}),
				shelter_id: shelterCodeFromRoles(roles),
				edge_shelters: nextEdgeShelters(doc, roles)
			};
			const res = await adminRaw(`/_users/${userDocId(doc.name)}`, 'PUT', updated);
			if (res.status === 409 && attempt < 3) continue;
			if (res.status >= 400) throw serviceErrorFromCouch('update user', res.status, res.data);
			changed++;
			break;
		}
	}
	return changed;
}

/** How a save checks roles it newly gives a volunteer account (CR-221 A1-7). Required: no default. */
export type VolunteerRoleOptions = {
	/**
	 * Checks the linked profile is verified in these shelters, before anything is written; throws to
	 * refuse. Lives with the volunteers feature, so callers pass it in.
	 */
	verifyVolunteerRoles: (shelterCodes: string[], volunteerId: string) => Promise<void>;
};

/** Update an existing user. Managers merge roles for their shelter only. */
export async function updateUser(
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
		/** Compound roles (`SHxxx:<role>`) to make permanent: their coordinator grant is removed. */
		permanent_roles?: string[];
	},
	caller: Caller,
	options: VolunteerRoleOptions
): Promise<UserWriteResult> {
	assertUsersWritable();
	const doc = await readUserDoc(name, 'read user');

	if (isProtectedBootstrapAdmin(doc, bootstrapAdminName())) {
		rejectBootstrapMutation(caller, name, 'update');
	}

	// A volunteer account is closed whole by a system admin only (CR-221 FR-23); a manager takes the
	// volunteer's role in the shelter back instead. An unchanged `active` echoed by a form is fine.
	if (
		!caller.isSA &&
		input.active !== undefined &&
		doc.personnel_type === 'volunteer' &&
		input.active !== (doc.active ?? true)
	) {
		throw new ServiceError('FORBIDDEN', 'บัญชีอาสาสมัครใช้การถอนสิทธิ์ในศูนย์แทนการปิดบัญชี');
	}

	// One volunteer profile, one account (CR FR-5b) — also when an edit relinks the profile.
	if (input.volunteer_id && input.volunteer_id !== doc.volunteer_id) {
		await assertVolunteerProfileUnlinked(name, input.volunteer_id);
	}

	let nextRoles = input.roles;

	if (!caller.isSA) {
		// Another user's password goes through reset-password only, which checks the manager covers
		// every shelter of the target (CR-276 FR-10) — closes "add to my shelter, then set password".
		if (input.password !== undefined || input.must_change_password !== undefined) {
			throw new ServiceError(
				'FORBIDDEN',
				'A manager may not set a password here; use reset password instead'
			);
		}
		const code = managerMayMutateTarget(caller, doc.roles ?? []);
		if (!hasShelterScope(doc.roles ?? [], code)) {
			// Add-from-outside: a target not yet in this shelter may only be pulled in via `roles`.
			// Allow-list (not deny-list) so any other/new field is rejected by default; a mixed
			// request (roles + any other field) is rejected whole, never partially applied.
			// `permanent_roles` rides with a merge's roles and is limited to the manager's shelter below.
			const extra = Object.entries(input).filter(
				([k, v]) => k !== 'roles' && k !== 'permanent_roles' && v !== undefined
			);
			if (!input.roles || extra.length > 0) {
				throw new ServiceError(
					'FORBIDDEN',
					'A manager may only edit users in their own shelter (outside users: roles only)'
				);
			}
		}
		if (input.roles) {
			const { assertCanGrant } = await import('./couch-admin');
			assertCanGrant(caller, input.roles);
			const caps = capabilitiesForShelter(input.roles, code);
			nextRoles = mergeShelterAssignment(doc.roles ?? [], code, caps);
		}
	} else {
		if (input.roles) {
			const { assertCanGrant } = await import('./couch-admin');
			assertCanGrant(caller, input.roles);
			if (isAppSystemAdmin(doc.roles ?? []) && !isAppSystemAdmin(input.roles)) {
				await assertNotLastAppSa(doc);
			}
			nextRoles = input.roles;
		}
	}

	// Closing an account takes its roles and grants with it (CR A3-7): every shelter's when a system
	// admin closes it, only the manager's own shelter's when a manager closes a staff account. The
	// roles of the same save are dropped, not merged — and a manager's never decide other shelters'.
	const closesAccount = input.active === false && (doc.active ?? true);
	const closingShelter = caller.isSA ? undefined : (activeManagerShelter(caller) ?? undefined);
	if (closesAccount) {
		await assertNotLastAppSa(doc);
		nextRoles = caller.isSA
			? withoutShelterRoles(input.roles ?? doc.roles ?? [])
			: withoutShelterRoles(doc.roles ?? [], closingShelter);
	}

	const permanentRoles = input.permanent_roles ?? [];
	if (!caller.isSA) {
		const code = activeManagerShelter(caller);
		if (permanentRoles.some((role) => !code || !role.startsWith(`${code}:`))) {
			throw new ServiceError('FORBIDDEN', 'A manager may only change grants in their own shelter');
		}
	}
	// A grant lives only as long as its role: keep it when a save keeps the role (#955). A grant
	// whose role was already gone is stale; a manager re-adding that role gives it for good (FR-9).
	const roleGrants = pruneRoleGrants(
		pruneRoleGrants(doc.role_grants, doc.roles ?? []),
		nextRoles ?? doc.roles ?? [],
		permanentRoles
	);
	// A role newly given to a volunteer account is permanent, so it needs the identity check a
	// coordinator grant needs, and leaves an audit (CR-221 A1-7, A1-8). Keeping, removing or making
	// a role permanent adds nothing. Switching the account to or from volunteer in the same save
	// does not slip past it: becoming a volunteer issues every role it keeps (CR-221 A1).
	const volunteerBefore = doc.personnel_type === 'volunteer';
	const volunteerAfter = (input.personnel_type ?? doc.personnel_type) === 'volunteer';
	if (volunteerAfter && (nextRoles !== undefined || !volunteerBefore)) {
		const rawRoles = nextRoles ?? doc.roles ?? [];
		for (const code of shelterCodesFromRoles(rawRoles)) {
			if (capabilitiesForShelter(rawRoles, code).length === 0) {
				throw new ServiceError(
					'VALIDATION',
					`บัญชีอาสาสมัครไม่สามารถถือสิทธิ์ประจำศูนย์ ${code} โดยไม่มีบทบาทหน้าที่ได้`
				);
			}
		}
	}
	const issued =
		volunteerBefore || volunteerAfter
			? addedShelterRoles(volunteerBefore ? (doc.roles ?? []) : [], nextRoles ?? doc.roles ?? [])
			: [];
	// The profile the account is linked to before the save counts too, so clearing or swapping
	// `volunteer_id` in the same save cannot skip the check (fail-closed).
	const profileIds = [doc.volunteer_id, input.volunteer_id].filter(
		(id, i, all): id is string =>
			typeof id === 'string' && id.trim() !== '' && all.indexOf(id) === i
	);
	if (issued.length > 0) {
		if (profileIds.length === 0) {
			throw new ServiceError('VALIDATION', 'อาสาสมัครต้องยืนยันตัวตนก่อนจึงจะออกสิทธิ์ได้');
		}
		const shelters = [...new Set(issued.map((r) => r.shelter_code))];
		for (const volunteerId of profileIds) await options.verifyVolunteerRoles(shelters, volunteerId);
	}

	let updatedDoc = {
		...doc,
		...(doc.role_grants !== undefined ? { role_grants: roleGrants } : {}),
		...(input.display_name !== undefined ? { display_name: input.display_name } : {}),
		...(nextRoles
			? {
					roles: nextRoles,
					shelter_id: shelterCodeFromRoles(nextRoles),
					edge_shelters: nextEdgeShelters(doc, nextRoles)
				}
			: {}),
		...(input.personnel_type !== undefined ? { personnel_type: input.personnel_type } : {}),
		...(input.organization !== undefined ? { organization: input.organization } : {}),
		...(input.position !== undefined ? { position: input.position } : {}),
		...(input.phone !== undefined
			? { phone: await assertPhoneAvailable(input.phone, name, phoneViewerOf(caller)) }
			: {}),
		...(input.email !== undefined ? { email: input.email } : {}),
		...(input.notes !== undefined ? { notes: input.notes } : {}),
		...(input.volunteer_id !== undefined ? { volunteer_id: input.volunteer_id } : {}),
		...(input.duty_window !== undefined ? { duty_window: input.duty_window } : {}),
		...(input.active !== undefined ? { active: input.active } : {}),
		...(input.must_change_password !== undefined
			? { must_change_password: input.must_change_password }
			: {}),
		...(input.affiliation_tags ? { affiliation_tags: input.affiliation_tags } : {})
	} as CouchUserDoc & { password?: string; password_sha?: string; salt?: string };

	if (input.password) {
		const password = validatePassword(input.password);
		if (isClosedUserDoc(updatedDoc) && !closesAccount) throw closedAccountPasswordError();
		updatedDoc.password = password;
		delete updatedDoc.password_sha;
		delete updatedDoc.salt;
	}
	// After the password of the same save, so closing always wins.
	if (closesAccount) updatedDoc = withLockedPassword(updatedDoc);

	// Permanent roles leave an audit record before giving the role in _users (W1 / fail-closed / retry-safe).
	await auditPermanentRoles(name, issued, caller.name);

	const res = await adminRaw(`/_users/${userDocId(name)}`, 'PUT', updatedDoc);
	assertGrantWritten('update user', res);

	if (closesAccount) {
		await auditClosedAccountRoles(name, doc, caller.name, closingShelter);
	} else {
		await auditDroppedGrants(
			name,
			doc.role_grants,
			roleGrants,
			nextRoles ?? doc.roles ?? [],
			permanentRoles,
			caller.name
		);
	}

	return { before: doc, after: updatedDoc as CouchUserDoc };
}

/**
 * One `role_grant.revoked` audit per role the closed account held in a shelter, a manager's
 * permanent role included (no grant behind it), with `context.cause: account_disabled` the way the
 * worker marks `profile_inactive` (CR A3-7). Written after the `_users` change like every revoke.
 */
async function auditClosedAccountRoles(
	name: string,
	doc: CouchUserDoc,
	actor: string,
	onlyShelter?: string
): Promise<void> {
	const roles = doc.roles ?? [];
	const codes = new Set([
		...shelterCodesFromRoles(roles),
		...roles.flatMap((r) => parseCompoundCapability(r)?.code ?? [])
	]);
	for (const code of codes) {
		if (onlyShelter !== undefined && code !== onlyShelter) continue;
		for (const role of capabilitiesForShelter(roles, code)) {
			const grant = grantFor(doc.role_grants, code, role);
			await recordRoleGrantAudit({
				shelter_code: code,
				user_name: name,
				reason: 'role_grant.revoked',
				role,
				expires_at: grant?.expires_at ?? null,
				...(grant?.granted_by ? { granted_by: grant.granted_by } : {}),
				cause: 'account_disabled',
				actor
			});
		}
	}
}

/** The roles `after` holds in a shelter that `before` did not hold there (compound or legacy flat). */
function addedShelterRoles(
	before: readonly string[],
	after: readonly string[]
): { shelter_code: string; role: string }[] {
	return shelterCodesFromRoles(after).flatMap((code) => {
		const held = new Set<string>(capabilitiesForShelter(before, code));
		return capabilitiesForShelter(after, code)
			.filter((role) => !held.has(role))
			.map((role) => ({ shelter_code: code, role }));
	});
}

/** One `role_grant.permanent_issued` audit per role a manager newly gave a volunteer (A1-8). Fail-closed so an audit failure prevents giving the role without an audit record (W1). */
async function auditPermanentRoles(
	name: string,
	issued: readonly { shelter_code: string; role: string }[],
	actor: string
): Promise<void> {
	for (const { shelter_code, role } of issued) {
		const ok = await recordRoleGrantAudit({
			shelter_code,
			user_name: name,
			reason: 'role_grant.permanent_issued',
			role,
			expires_at: null,
			actor
		});
		if (!ok) {
			throw new ServiceError(
				'INTERNAL',
				`ไม่สามารถบันทึกประวัติการออกสิทธิ์ถาวรในศูนย์ ${shelter_code} ได้ กรุณาลองใหม่อีกครั้ง`
			);
		}
	}
}

/** Audit every grant a manager save dropped: made permanent on purpose, or revoked with its role. */
async function auditDroppedGrants(
	name: string,
	before: readonly RoleGrant[] | undefined,
	after: readonly RoleGrant[],
	finalRoles: readonly string[],
	permanentRoles: readonly string[],
	actor: string
): Promise<void> {
	for (const dropped of (before ?? []).filter(
		(g) => grantFor(after, g.shelter_code, g.role) === null
	)) {
		const compound = compoundCapabilityRole(dropped.shelter_code, dropped.role);
		await recordRoleGrantAudit({
			shelter_code: dropped.shelter_code,
			user_name: name,
			reason:
				permanentRoles.includes(compound) && finalRoles.includes(compound)
					? 'role_grant.made_permanent'
					: 'role_grant.revoked',
			role: dropped.role,
			expires_at: dropped.expires_at,
			actor
		});
	}
}

/** Fields a logged-in staff member may change on their own `_users` doc (no roles/password/MFA). */
export type OwnProfileFields = {
	display_name?: string;
	phone?: string | null;
	email?: string | null;
	organization?: string | null;
	position?: string | null;
};

const OWN_PROFILE_KEYS = new Set<string>([
	'display_name',
	'phone',
	'email',
	'organization',
	'position'
]);

function normalizeOptionalText(value: unknown): string | null {
	if (value === null || value === undefined) return null;
	if (typeof value !== 'string') {
		throw new ServiceError('VALIDATION', 'Profile fields must be strings or null');
	}
	const trimmed = value.trim();
	return trimmed.length > 0 ? trimmed : null;
}

/**
 * Self-service profile update for the session user only.
 * Does not call {@link updateUser} / manager authorization — any authenticated staff may
 * update these soft fields on their own doc. Rejects unknown keys and empty display_name.
 */
export async function updateOwnProfile(
	name: string,
	fields: OwnProfileFields & Record<string, unknown>
): Promise<UserSummary> {
	assertUsersWritable();
	const keys = Object.keys(fields);
	const rejected = keys.filter((k) => !OWN_PROFILE_KEYS.has(k));
	if (rejected.length > 0) {
		throw new ServiceError('VALIDATION', `Cannot update restricted fields: ${rejected.join(', ')}`);
	}
	if (keys.length === 0) {
		throw new ServiceError('VALIDATION', 'No profile fields to update');
	}

	const doc = await readUserDoc(name, 'read own profile');

	const patch: Partial<CouchUserDoc> = {};

	if ('display_name' in fields) {
		const displayName = normalizeOptionalText(fields.display_name);
		if (!displayName) {
			throw new ServiceError('VALIDATION', 'ชื่อที่แสดงต้องไม่ว่าง');
		}
		patch.display_name = displayName;
	}
	if ('phone' in fields) {
		patch.phone = await assertPhoneAvailable(normalizeOptionalText(fields.phone), name, {
			kind: 'self'
		});
	}
	if ('email' in fields) {
		patch.email = normalizeOptionalText(fields.email);
	}
	if ('organization' in fields) {
		patch.organization = normalizeOptionalText(fields.organization);
	}
	if ('position' in fields) {
		patch.position = normalizeOptionalText(fields.position);
	}

	const updatedDoc = { ...doc, ...patch };
	const res = await adminRaw(`/_users/${userDocId(name)}`, 'PUT', updatedDoc);
	if (res.status >= 400) throw serviceErrorFromCouch('update own profile', res.status, res.data);

	const summary = toSummary(updatedDoc);
	// Do not fall back phone→username for self-profile (admin list still uses toSummary).
	return {
		...summary,
		phone: updatedDoc.phone ?? null,
		email: updatedDoc.email ?? null,
		organization: updatedDoc.organization ?? null,
		position: updatedDoc.position ?? null
	};
}

/** Admin resets user password to a memorable temporary passphrase. */
export async function resetUserPasswordByAdmin(
	name: string,
	caller: Caller
): Promise<{ temporary_password: string; user: CouchUserDoc }> {
	assertUsersWritable();
	let doc: CouchUserDoc;
	if (caller.isSA) {
		doc = await readUserDoc(name, 'read user');
		if (isProtectedBootstrapAdmin(doc, bootstrapAdminName())) {
			rejectBootstrapMutation(caller, name, 'reset password');
		}
	} else {
		doc = await readTargetForCredentialChange(caller, name);
	}

	if (isClosedUserDoc(doc)) throw closedAccountPasswordError();

	const temporary_password = generateTemporaryPassphrase();
	const validPassword = validatePassword(temporary_password);

	const updatedDoc = {
		...doc,
		password: validPassword,
		must_change_password: true
	} as CouchUserDoc & { password?: string; password_sha?: string; salt?: string };

	delete updatedDoc.password_sha;
	delete updatedDoc.salt;

	const res = await adminRaw(`/_users/${userDocId(name)}`, 'PUT', updatedDoc);
	if (res.status >= 400) throw serviceErrorFromCouch('admin reset password', res.status, res.data);

	return { temporary_password, user: doc };
}

/** Get security question challenge for a user by phone/username */
export async function getSecurityQuestionChallenge(phoneOrUsername: string): Promise<{
	found: boolean;
	question_id?: string;
	question_label?: string;
}> {
	const name = await resolveLoginName(phoneOrUsername);
	try {
		const doc = await readUserDoc(name, 'get security question');
		// Anyone may ask: a closed account answers like one that does not exist (CR-221 A3-7).
		if (isClosedUserDoc(doc)) return { found: false };
		if (!doc.security_question?.question_id) {
			return { found: true, question_id: undefined, question_label: undefined };
		}
		const label = getSecurityQuestionLabel(doc.security_question.question_id);
		return {
			found: true,
			question_id: doc.security_question.question_id,
			question_label: label ?? undefined
		};
	} catch (e) {
		if (e instanceof ServiceError && e.code === 'VALIDATION') {
			return { found: false };
		}
		throw e;
	}
}

/** Verify security question answer and update user password directly (Self-Service) */
export async function verifySecurityQuestionAndResetPassword(
	phoneOrUsername: string,
	question_id: string,
	rawAnswer: string,
	newPassword: string
): Promise<void> {
	assertUsersWritable();
	const name = await resolveLoginName(phoneOrUsername);
	const doc = await readUserDoc(name, 'verify security question');

	if (
		isClosedUserDoc(doc) ||
		!doc.security_question ||
		doc.security_question.question_id !== question_id
	) {
		throw new ServiceError('VALIDATION', 'คำถามความปลอดภัยไม่ถูกต้องหรือไม่พบบัญชีนี้');
	}

	const isValid = verifySecurityAnswer(
		rawAnswer,
		doc.security_question.salt,
		doc.security_question.answer_hash
	);

	if (!isValid) {
		throw new ServiceError('VALIDATION', 'คำตอบความปลอดภัยไม่ถูกต้อง');
	}

	const validPassword = validatePassword(newPassword);
	const updatedDoc = {
		...doc,
		password: validPassword,
		must_change_password: false
	} as CouchUserDoc & { password?: string; password_sha?: string; salt?: string };

	delete updatedDoc.password_sha;
	delete updatedDoc.salt;

	const res = await adminRaw(`/_users/${userDocId(name)}`, 'PUT', updatedDoc);
	if (res.status >= 400) throw serviceErrorFromCouch('reset password', res.status, res.data);
}

/** First-time login / Force setup: set security question and optionally update password */
export async function setupSecurityQuestionAndResetPassword(input: {
	username: string;
	new_password?: string;
	question_id: string;
	raw_answer: string;
}): Promise<void> {
	assertUsersWritable();
	const { username, new_password, question_id, raw_answer } = input;
	const doc = await readUserDoc(username, 'setup security question');
	if (isClosedUserDoc(doc)) throw closedAccountPasswordError();

	const { answer_hash, salt } = hashSecurityAnswer(raw_answer);

	const updatedDoc = {
		...doc,
		must_change_password: false,
		security_question: {
			question_id,
			answer_hash,
			salt,
			set_at: new Date().toISOString()
		}
	} as CouchUserDoc & { password?: string; password_sha?: string; salt?: string };

	if (new_password) {
		const validPassword = validatePassword(new_password);
		updatedDoc.password = validPassword;
		delete updatedDoc.password_sha;
		delete updatedDoc.salt;
	}

	const res = await adminRaw(`/_users/${userDocId(username)}`, 'PUT', updatedDoc);
	if (res.status >= 400) throw serviceErrorFromCouch('force setup', res.status, res.data);
}

/**
 * Find the single `_users` doc with a Google MFA provider matching `subject` (CR-124 Phase 2).
 * Returns null when not enrolled / unknown. Uniqueness is enforced at link time.
 */
export async function findUserByGoogleSubject(subject: string): Promise<CouchUserDoc | null> {
	const trimmed = subject.trim();
	if (!trimmed) return null;

	const all = await fetchAllUserDocs();
	for (const doc of all) {
		const linked = getGoogleMfa(doc);
		if (linked && linked.subject === trimmed) {
			return doc;
		}
	}
	return null;
}

/**
 * Link a Google OIDC identity as step-up MFA (CR-124).
 * Enforces one Google per user and global uniqueness of `subject`.
 */
export async function linkGoogleMfa(
	name: string,
	input: { subject: string; email?: string | null }
): Promise<void> {
	assertUsersWritable();
	const subject = input.subject.trim();
	if (!subject) {
		throw new ServiceError('VALIDATION', 'Google subject is required');
	}

	const all = await fetchAllUserDocs();
	for (const other of all) {
		const linked = getGoogleMfa(other);
		if (linked && linked.subject === subject && other.name !== name) {
			throw new ServiceError('CONFLICT', 'Google account is already linked to another user');
		}
	}

	const doc = await readUserDoc(name, 'link google mfa');
	if (getGoogleMfa(doc)) {
		throw new ServiceError('CONFLICT', 'User already has a Google MFA provider linked');
	}

	const now = new Date().toISOString();
	const provider: MfaProvider = {
		type: 'google',
		subject,
		email: input.email ?? null,
		linked_at: now,
		verified_at: now
	};

	const updatedDoc: CouchUserDoc = {
		...doc,
		mfa: { providers: [...(doc.mfa?.providers ?? []).filter((p) => p.type !== 'google'), provider] }
	};

	const res = await adminRaw(`/_users/${userDocId(name)}`, 'PUT', updatedDoc);
	if (res.status >= 400) throw serviceErrorFromCouch('link google mfa', res.status, res.data);
}

/** Clear Google MFA link. Pass `caller` for admin/manager authz; omit for self-service. */
export async function unlinkGoogleMfa(name: string, caller?: Caller): Promise<void> {
	assertUsersWritable();
	let doc: CouchUserDoc;
	if (caller && !caller.isSA) {
		doc = await readTargetForCredentialChange(caller, name);
	} else {
		doc = await readUserDoc(name, 'unlink google mfa');
		if (caller && isProtectedBootstrapAdmin(doc, bootstrapAdminName())) {
			rejectBootstrapMutation(caller, name, 'unlink google mfa');
		}
	}

	if (!getGoogleMfa(doc)) {
		return;
	}

	const remaining = (doc.mfa?.providers ?? []).filter((p) => p.type !== 'google');
	const updatedDoc: CouchUserDoc = {
		...doc,
		mfa: remaining.length > 0 ? { providers: remaining } : null
	};

	const res = await adminRaw(`/_users/${userDocId(name)}`, 'PUT', updatedDoc);
	if (res.status >= 400) throw serviceErrorFromCouch('unlink google mfa', res.status, res.data);
}

/** Update `verified_at` on the linked Google provider after a successful step-up. */
export async function touchGoogleMfaVerified(name: string): Promise<void> {
	if (isEdgeMode()) return;
	const doc = await readUserDoc(name, 'touch google mfa verified');
	const google = getGoogleMfa(doc);
	if (!google) {
		throw new ServiceError('VALIDATION', 'User is not enrolled in Google MFA');
	}

	const now = new Date().toISOString();
	const providers = (doc.mfa?.providers ?? []).map((p) =>
		p.type === 'google' ? { ...p, verified_at: now } : p
	);
	const updatedDoc: CouchUserDoc = { ...doc, mfa: { providers } };

	const res = await adminRaw(`/_users/${userDocId(name)}`, 'PUT', updatedDoc);
	if (res.status >= 400) {
		throw serviceErrorFromCouch('touch google mfa verified', res.status, res.data);
	}
}

/**
 * Find the single `_users` doc with a ThaID MFA provider matching `subject`.
 * Returns null when not enrolled / unknown. Uniqueness is enforced at link time.
 */
export async function findUserByThaidSubject(subject: string): Promise<CouchUserDoc | null> {
	const trimmed = subject.trim();
	if (!trimmed) return null;

	const all = await fetchAllUserDocs();
	for (const doc of all) {
		const linked = getThaidMfa(doc);
		if (linked && linked.subject === trimmed) {
			return doc;
		}
	}
	return null;
}

/**
 * Link a ThaID (DOPA BORA) identity as step-up MFA.
 * Enforces one ThaID per user and global uniqueness of `subject`.
 */
export async function linkThaidMfa(
	name: string,
	input: { subject: string; name?: string | null; pid_masked?: string | null }
): Promise<void> {
	assertUsersWritable();
	const subject = input.subject.trim();
	if (!subject) {
		throw new ServiceError('VALIDATION', 'ThaID subject is required');
	}

	const all = await fetchAllUserDocs();
	for (const other of all) {
		const linked = getThaidMfa(other);
		if (linked && linked.subject === subject && other.name !== name) {
			throw new ServiceError('CONFLICT', 'ThaID account is already linked to another user');
		}
	}

	const doc = await readUserDoc(name, 'link thaid mfa');
	if (getThaidMfa(doc)) {
		throw new ServiceError('CONFLICT', 'User already has a ThaID MFA provider linked');
	}

	const now = new Date().toISOString();
	const provider: MfaProvider = {
		type: 'thaid',
		subject,
		name: input.name ?? null,
		pid_masked: input.pid_masked ?? null,
		linked_at: now,
		verified_at: now
	};

	const updatedDoc: CouchUserDoc = {
		...doc,
		mfa: { providers: [...(doc.mfa?.providers ?? []).filter((p) => p.type !== 'thaid'), provider] }
	};

	const res = await adminRaw(`/_users/${userDocId(name)}`, 'PUT', updatedDoc);
	if (res.status >= 400) throw serviceErrorFromCouch('link thaid mfa', res.status, res.data);
}

/** Clear ThaID MFA link. Pass `caller` for admin/manager authz; omit for self-service. */
export async function unlinkThaidMfa(name: string, caller?: Caller): Promise<void> {
	assertUsersWritable();
	let doc: CouchUserDoc;
	if (caller && !caller.isSA) {
		doc = await readTargetForCredentialChange(caller, name);
	} else {
		doc = await readUserDoc(name, 'unlink thaid mfa');
		if (caller && isProtectedBootstrapAdmin(doc, bootstrapAdminName())) {
			rejectBootstrapMutation(caller, name, 'unlink thaid mfa');
		}
	}

	if (!getThaidMfa(doc)) {
		return;
	}

	const remaining = (doc.mfa?.providers ?? []).filter((p) => p.type !== 'thaid');
	const updatedDoc: CouchUserDoc = {
		...doc,
		mfa: remaining.length > 0 ? { providers: remaining } : null
	};

	const res = await adminRaw(`/_users/${userDocId(name)}`, 'PUT', updatedDoc);
	if (res.status >= 400) throw serviceErrorFromCouch('unlink thaid mfa', res.status, res.data);
}

/** Update `verified_at` on the linked ThaID provider after a successful step-up or login. */
export async function touchThaidMfaVerified(name: string): Promise<void> {
	if (isEdgeMode()) return;
	const doc = await readUserDoc(name, 'touch thaid mfa verified');
	const thaid = getThaidMfa(doc);
	if (!thaid) {
		throw new ServiceError('VALIDATION', 'User is not enrolled in ThaID MFA');
	}

	const now = new Date().toISOString();
	const providers = (doc.mfa?.providers ?? []).map((p) =>
		p.type === 'thaid' ? { ...p, verified_at: now } : p
	);
	const updatedDoc: CouchUserDoc = { ...doc, mfa: { providers } };

	const res = await adminRaw(`/_users/${userDocId(name)}`, 'PUT', updatedDoc);
	if (res.status >= 400) {
		throw serviceErrorFromCouch('touch thaid mfa verified', res.status, res.data);
	}
}

/** Why a `_users` doc may / may not be linked from `/login/link` (CR-141 FR-16). */
export type LinkEligibility =
	'ok' | 'bootstrap' | 'deleted' | 'closed' | 'not_new' | 'has_provider' | 'missing_salt';

/**
 * Pure eligibility check for link-on-first-login (CR-141).
 *
 * Only a fresh, admin-provisioned account qualifies: still on its temporary password
 * (`must_change_password`) and with no provider linked yet. That keeps an attacker who
 * learns an active user's password from permanently binding their own OAuth identity.
 */
export function assessLinkEligibility(
	doc: CouchUserDoc,
	bootstrapName: string = bootstrapAdminName()
): LinkEligibility {
	if (isProtectedBootstrapAdmin(doc, bootstrapName)) return 'bootstrap';
	if (isDeletedUserDoc(doc)) return 'deleted'; // CR-171 FR-8
	if (isClosedUserDoc(doc)) return 'closed'; // CR-221 A3-7
	if (doc.must_change_password !== true) return 'not_new';
	if (doc.mfa?.providers?.length) return 'has_provider';
	if (typeof doc.salt !== 'string' || !doc.salt) return 'missing_salt';
	return 'ok';
}

/** Read a `_users` doc for link-on-first-login; null when it does not exist. */
export async function readUserDocForLink(name: string): Promise<CouchUserDoc | null> {
	try {
		return await readUserDoc(name, 'read user for link');
	} catch (e) {
		if (e instanceof ServiceError && e.code === 'VALIDATION') return null;
		throw e;
	}
}

/** Record user PDPA and NDA consent acceptance with audit trail (issue #1246). */
export async function recordUserConsent(
	username: string
): Promise<{ ok: true; consent: UserConsentStatus }> {
	const userRes = await adminRaw(`/_users/${userDocId(username)}`, 'GET');
	if (userRes.status !== 200 || !userRes.data) {
		throw new ServiceError('NOT_FOUND', 'User profile doc not found');
	}
	const doc = userRes.data as CouchUserDoc;
	if (isDeletedUserDoc(doc)) {
		throw new ServiceError('NOT_FOUND', 'User profile doc not found');
	}
	const previousConsent = doc.consent;
	const nowIso = new Date().toISOString();
	const consent: UserConsentStatus = {
		agreed: true,
		agreed_at: nowIso,
		version: CURRENT_CONSENT_VERSION
	};
	doc.consent = consent;

	const saveRes = await adminRaw(`/_users/${userDocId(username)}`, 'PUT', doc);
	if (saveRes.status !== 200 && saveRes.status !== 201) {
		throw new ServiceError('INTERNAL', 'Failed to update user consent');
	}

	// Record audit entry in central_ops
	const auditDoc = buildAuditEntry({
		actor: username,
		shelterCode: 'central',
		action: 'privacy_change',
		entityType: 'user',
		entityId: `org.couchdb.user:${username}`,
		reason: 'PDPA and Non-disclosure Agreement accepted',
		context: {
			version: CURRENT_CONSENT_VERSION,
			personnel_type: doc.personnel_type ?? null,
			roles: doc.roles ?? []
		},
		occurredAt: nowIso
	});

	try {
		const auditRes = await adminRaw(`/central_ops/${auditDoc._id}`, 'PUT', auditDoc);
		if (auditRes.status !== 200 && auditRes.status !== 201) {
			throw new Error(`Audit HTTP ${auditRes.status}`);
		}
	} catch {
		// Rollback consent update on user doc to stay fail-closed and retry-safe
		try {
			const rollbackDoc = await readUserDocIncludingDeleted(username, 'rollback unaudited consent');
			rollbackDoc.consent = previousConsent ?? null;
			await adminRaw(`/_users/${userDocId(username)}`, 'PUT', rollbackDoc);
		} catch {
			// ignore rollback error, primary error takes precedence
		}
		throw new ServiceError('INTERNAL', 'Failed to record consent audit entry');
	}

	return { ok: true, consent };
}
