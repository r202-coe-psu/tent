/**
 * Pure planning for the closed-account-roles migration (CR-221 A3-10, #1735).
 *
 * Closing an account takes its shelter roles and grants with it (A3-7). Accounts closed before that
 * rule still hold theirs; this plans the same change for one `_users` doc, and names the accounts
 * a system admin has to decide. Free of I/O
 * (only the pure role kernel and audit builder are imported) so `scripts/migrate-closed-account-roles.ts` runs under
 * plain `tsx`.
 */

import {
	capabilitiesForShelter,
	mergeEdgeShelters,
	parseCompoundCapability,
	shelterCodeFromRoles,
	shelterCodesFromRoles,
	withoutShelterRoles
} from '$lib/auth/roles';
import { buildAuditEntry, type AuditEntry } from '$lib/features/shared/server';

/** `actor` stamped on every audit the migration writes. */
export const MIGRATION_ACTOR = 'system:migrate-closed-account-roles';

export type MigrationArgs = { ok: true; write: boolean } | { ok: false; error: string };

/** Dry-run by default; `--write --confirm` applies. */
export function parseMigrationArgs(argv: readonly string[]): MigrationArgs {
	let write = false;
	let confirm = false;
	let dryRun = false;
	for (const arg of argv) {
		if (arg === '--write') write = true;
		else if (arg === '--confirm') confirm = true;
		else if (arg === '--dry-run') dryRun = true;
		else return { ok: false, error: `unknown argument: ${arg}` };
	}
	if (write && dryRun) return { ok: false, error: '--dry-run and --write cannot be combined' };
	if (write && !confirm) {
		return { ok: false, error: '--write requires --confirm (a typo could write to production)' };
	}
	if (confirm && !write) return { ok: false, error: '--confirm only applies with --write' };
	return { ok: true, write };
}

type RoleGrantLike = {
	shelter_code: string;
	role: string;
	expires_at?: string | null;
	granted_by?: string;
};

export interface ClosedAccountDoc {
	_id: string;
	name: string;
	roles?: string[];
	role_grants?: RoleGrantLike[];
	edge_shelters?: string[];
	/** Set on a soft-deleted account (CR-171 FR-3). */
	deleted_at?: string | null;
	shelter_id?: string | null;
	personnel_type?: string;
	active?: boolean;
	[key: string]: unknown;
}

/** One `role_grant.revoked` audit the migration owes a shelter. */
export interface ClosedRoleAudit {
	shelter_code: string;
	role: string;
	expires_at: string | null;
	/** Who issued the grant, when there was one (CR-221 FR-19). */
	granted_by?: string;
}

export type ClosedAccountPlan<T extends ClosedAccountDoc> = {
	/** The account without its shelter roles and grants; `edge_shelters` keeps the shelters it held. */
	doc: T;
	audits: ClosedRoleAudit[];
	/** Short summary for the report: `SH001:kitchen_staff · shelter:SH001 …`. */
	removed: string[];
};

/**
 * Whether the account must lose its password (CR-221 A3-7): any closed account, whoever closed it.
 * CouchDB signs the browser in itself and does not know `active`, so one closed by older code still
 * signs in. The doc does not show that it was locked before; locking it again changes nothing.
 */
export function needsPasswordLock(doc: ClosedAccountDoc): boolean {
	if (doc.active !== false || doc.deleted_at) return false;
	return !(doc.roles ?? []).some((r) => r.startsWith('repl:'));
}

/** The doc with a password nobody has. CouchDB hashes it with a new salt, which ends old sessions. */
export function withLockedPassword<T extends ClosedAccountDoc>(
	doc: T,
	password: string
): T & { password: string } {
	const locked: T & { password: string } = { ...doc, password };
	delete (locked as ClosedAccountDoc).password_sha;
	delete (locked as ClosedAccountDoc).salt;
	return locked;
}

/** Every shelter the account holds or ever held, in the order first seen. */
function shelterCodesOf(doc: ClosedAccountDoc): string[] {
	const roles = doc.roles ?? [];
	return [
		...new Set([
			...mergeEdgeShelters(doc.edge_shelters, roles),
			...roles.flatMap((r) => parseCompoundCapability(r)?.code ?? []),
			...(doc.role_grants ?? []).map((g) => g.shelter_code)
		])
	];
}

/**
 * The shelters of a closed staff account the migration must not decide for, or `null` when it may.
 *
 * A manager closing a staff account takes only their own shelter's roles (A3-7), and the doc does
 * not say who closed it. With one shelter both rules give the same result; with several, the roles
 * left may be there on purpose. `edge_shelters` counts too: it still names the shelter a manager
 * already took. A volunteer account can only be closed by a system admin (FR-23), so it never is.
 */
export function ambiguousShelters(doc: ClosedAccountDoc): string[] | null {
	if (doc.personnel_type === 'volunteer' || !planClosedAccountRoles(doc)) return null;
	const codes = shelterCodesOf(doc);
	return codes.length > 1 ? codes : null;
}

/**
 * The change for one `_users` doc, or `null` when it is not a closed account holding shelter roles,
 * or it was deleted: deleting took its roles, and restoring replaces the grants left behind.
 * Check `ambiguousShelters` first: this plans the change whoever closed the account.
 */
export function planClosedAccountRoles<T extends ClosedAccountDoc>(
	doc: T
): ClosedAccountPlan<T> | null {
	// An edge replication account (`repl:{code}`) is provisioned by script and never closed here.
	if (doc.active !== false || (doc.roles ?? []).some((r) => r.startsWith('repl:'))) return null;
	if (doc.deleted_at) return null;
	const roles = doc.roles ?? [];
	const grants = doc.role_grants ?? [];
	const kept = withoutShelterRoles(roles);
	if (kept.length === roles.length && grants.length === 0) return null;

	const codes = new Set([
		...shelterCodesFromRoles(roles),
		...roles.flatMap((r) => parseCompoundCapability(r)?.code ?? [])
	]);
	const audits = [...codes].flatMap((code) =>
		capabilitiesForShelter(roles, code).map((role) => {
			const grant = grants.find((g) => g.shelter_code === code && g.role === role);
			return {
				shelter_code: code,
				role,
				expires_at: grant?.expires_at ?? null,
				...(grant?.granted_by ? { granted_by: grant.granted_by } : {})
			};
		})
	);
	return {
		doc: {
			...doc,
			roles: kept,
			role_grants: [],
			shelter_id: shelterCodeFromRoles(kept),
			edge_shelters: mergeEdgeShelters(doc.edge_shelters, roles)
		},
		audits,
		removed: [
			...roles.filter((r) => !kept.includes(r)),
			// A grant whose role is already gone owes no audit; name it so the report is not empty.
			...grants
				.filter((g) => !new Set<string>(capabilitiesForShelter(roles, g.shelter_code)).has(g.role))
				.map((g) => `grant ${g.shelter_code}:${g.role}`)
		]
	};
}

/** The `audit` doc for one revoked role, built the way `recordRoleGrantAudit` builds it (schema.md §2.12). */
export function closedRoleAuditDoc(
	userName: string,
	audit: ClosedRoleAudit,
	id: string,
	now: string
): AuditEntry {
	return buildAuditEntry({
		id,
		actor: MIGRATION_ACTOR,
		shelterCode: audit.shelter_code,
		action: 'other',
		entityType: 'user',
		entityId: `org.couchdb.user:${userName}`,
		reason: 'role_grant.revoked',
		context: {
			role: audit.role,
			expires_at: audit.expires_at,
			...(audit.granted_by ? { granted_by: audit.granted_by } : {}),
			actor: MIGRATION_ACTOR,
			cause: 'account_disabled'
		},
		occurredAt: now
	});
}
