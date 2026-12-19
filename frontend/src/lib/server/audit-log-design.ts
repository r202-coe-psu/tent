/**
 * The `audit_log` database: `audit` entries that belong to no shelter (#1693). An entry that does
 * belong to a shelter lives in that shelter's own database.
 *
 * Deliberately free of `$env` / `@sveltejs/kit` so the maintenance scripts under
 * `frontend/scripts/` (plain `tsx`) can deploy it too. Keep it that way.
 */

import { SYSTEM_ADMIN } from '$lib/auth/roles';
import { AUDIT_VDU_FUNCTION, AUDIT_VIEWS } from '$lib/features/shared/server';
import type { CouchReq } from './ensure-public-writer';

export const AUDIT_LOG_DB = 'audit_log';
export const AUDIT_LOG_DESIGN_ID = '_design/app';
/**
 * Design docs an earlier version put on `audit_log`. `_design/audit` accepted only `audit_event`
 * documents, so left in place it refuses every `audit` entry the BFF or the migration writes.
 */
export const LEGACY_AUDIT_LOG_DESIGN_IDS = ['_design/audit'];
/** Bump when a view or the write policy (`AUDIT_VDU_FUNCTION` included) changes. */
export const AUDIT_LOG_DESIGN_VERSION = 4;

export const AUDIT_LOG_SECURITY = {
	admins: { names: [] as string[], roles: ['_admin'] },
	members: { names: [] as string[], roles: ['_admin', SYSTEM_ADMIN] }
};

export interface AuditLogDesignDoc {
	_id: string;
	version: number;
	language: 'javascript';
	views: Record<string, { map: string }>;
	validate_doc_update: string;
}

/** Append-only: the BFF writes with the server credential, a system_admin only as themselves. */
export function buildAuditLogValidateDocUpdate(): string {
	return `function (newDoc, oldDoc, userCtx) {
  var isServer = userCtx.roles.indexOf('_admin') !== -1;
  if (typeof newDoc._id === 'string' && newDoc._id.indexOf('_design/') === 0) {
    if (!isServer) throw({ forbidden: 'Only admins can change design documents' });
    return;
  }
  ${AUDIT_VDU_FUNCTION}
  if (oldDoc && !oldDoc._deleted) throw({ forbidden: 'audit entries are append-only' });
  if (newDoc._deleted) throw({ forbidden: 'audit entries cannot be deleted' });
  if (newDoc.type !== 'audit') throw({ forbidden: 'audit_log accepts only audit entries' });
  assertAuditEntry(newDoc, userCtx.name, isServer);
}`;
}

/**
 * The audit views, minus the shelter copies the worker once wrote here (`shelter_code` set, or
 * source `worker_copy`): the original is in the shelter's own database.
 */
function withoutShelterCopies(map: string): string {
	return `function (doc) {
  if (doc.shelter_code || doc.source === 'worker_copy') return;
  (${map})(doc);
}`;
}

export function buildAuditLogDesignDoc(): AuditLogDesignDoc {
	return {
		_id: AUDIT_LOG_DESIGN_ID,
		version: AUDIT_LOG_DESIGN_VERSION,
		language: 'javascript',
		views: Object.fromEntries(
			Object.entries(AUDIT_VIEWS).map(([name, view]) => [
				name,
				{ map: withoutShelterCopies(view.map) }
			])
		),
		validate_doc_update: buildAuditLogValidateDocUpdate()
	};
}

type CouchDetail = { reason?: string; error?: string } | null;

function fail(action: string, res: { status: number; data: unknown }): never {
	const detail = res.data as CouchDetail;
	throw new Error(
		`${AUDIT_LOG_DB} ${action} failed (${res.status}): ${detail?.reason ?? detail?.error ?? 'unknown'}`
	);
}

async function ensureDatabase(
	couchReq: CouchReq,
	dryRun: boolean
): Promise<'created' | 'existing'> {
	const existing = await couchReq('GET', `/${AUDIT_LOG_DB}`);
	if (existing.status === 200) return 'existing';
	if (existing.status !== 404) fail('check', existing);
	if (dryRun) return 'created';
	const res = await couchReq('PUT', `/${AUDIT_LOG_DB}`);
	if (res.status !== 201 && res.status !== 412) fail('create', res);
	return 'created';
}

async function ensureDesign(couchReq: CouchReq, dryRun: boolean): Promise<'current' | 'deployed'> {
	const desired = buildAuditLogDesignDoc();
	const existing = await couchReq('GET', `/${AUDIT_LOG_DB}/${AUDIT_LOG_DESIGN_ID}`);
	const current =
		existing.status === 200
			? (existing.data as (Partial<AuditLogDesignDoc> & { _rev?: string }) | null)
			: null;
	if (
		current &&
		current.version === desired.version &&
		current.validate_doc_update === desired.validate_doc_update &&
		Object.entries(desired.views).every(([name, view]) => current.views?.[name]?.map === view.map)
	) {
		return 'current';
	}
	if (dryRun) return 'deployed';
	const res = await couchReq('PUT', `/${AUDIT_LOG_DB}/${AUDIT_LOG_DESIGN_ID}`, {
		...desired,
		...(current?._rev ? { _rev: current._rev } : {})
	});
	if (res.status >= 400) fail(`${AUDIT_LOG_DESIGN_ID} deploy`, res);
	return 'deployed';
}

/** Deletes the legacy design docs that exist; returns their ids (on a dry run: would delete). */
async function removeLegacyDesigns(couchReq: CouchReq, dryRun: boolean): Promise<string[]> {
	const removed: string[] = [];
	for (const id of LEGACY_AUDIT_LOG_DESIGN_IDS) {
		const existing = await couchReq('GET', `/${AUDIT_LOG_DB}/${id}`);
		if (existing.status === 404) continue;
		if (existing.status !== 200) fail(`${id} check`, existing);
		if (!dryRun) {
			const rev = (existing.data as { _rev?: string } | null)?._rev;
			const res = await couchReq(
				'DELETE',
				`/${AUDIT_LOG_DB}/${id}?rev=${encodeURIComponent(rev ?? '')}`
			);
			if (res.status >= 400 && res.status !== 404) fail(`${id} removal`, res);
		}
		removed.push(id);
	}
	return removed;
}

type Security = {
	admins?: { names?: string[]; roles?: string[] };
	members?: { names?: string[]; roles?: string[] };
};

async function ensureSecurity(
	couchReq: CouchReq,
	dryRun: boolean
): Promise<'already_current' | 'updated'> {
	const res = await couchReq('GET', `/${AUDIT_LOG_DB}/_security`);
	const existing = (res.status === 200 ? res.data : null) as Security | null;
	const hasAll = (have: string[] | undefined, want: string[]) =>
		want.every((role) => have?.includes(role));
	if (
		hasAll(existing?.admins?.roles, AUDIT_LOG_SECURITY.admins.roles) &&
		hasAll(existing?.members?.roles, AUDIT_LOG_SECURITY.members.roles)
	) {
		return 'already_current';
	}
	if (dryRun) return 'updated';
	const merge = (a: string[] = [], b: string[] = []) => [...new Set([...a, ...b])];
	const put = await couchReq('PUT', `/${AUDIT_LOG_DB}/_security`, {
		admins: {
			names: merge(existing?.admins?.names, AUDIT_LOG_SECURITY.admins.names),
			roles: merge(existing?.admins?.roles, AUDIT_LOG_SECURITY.admins.roles)
		},
		members: {
			names: merge(existing?.members?.names, AUDIT_LOG_SECURITY.members.names),
			roles: merge(existing?.members?.roles, AUDIT_LOG_SECURITY.members.roles)
		}
	});
	if (put.status >= 400) fail('_security update', put);
	return 'updated';
}

export interface EnsureAuditLogReport {
	database: 'created' | 'existing';
	design: 'current' | 'deployed';
	security: 'already_current' | 'updated';
	/** Legacy design docs removed (on a dry run: that would be removed). */
	legacyDesigns: string[];
}

/**
 * Idempotent: the database, its `_design/app` (views + write policy) and `_security`, and the
 * removal of legacy design docs (their write policy would refuse every entry).
 */
export async function ensureAuditLogDatabase(
	couchReq: CouchReq,
	dryRun: boolean
): Promise<EnsureAuditLogReport> {
	const database = await ensureDatabase(couchReq, dryRun);
	// A dry run on a missing database cannot read its design doc or `_security`.
	if (dryRun && database === 'created') {
		return { database, design: 'deployed', security: 'updated', legacyDesigns: [] };
	}
	const legacyDesigns = await removeLegacyDesigns(couchReq, dryRun);
	const design = await ensureDesign(couchReq, dryRun);
	const security = await ensureSecurity(couchReq, dryRun);
	return { database, design, security, legacyDesigns };
}
