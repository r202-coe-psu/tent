/**
 * Shelter hard delete (CR-277 FR-10, FR-14..16).
 *
 * Server-only. The route calls `requireSystemAdmin` first (FR-6); this module checks the shelter
 * and runs the steps in order. Each step is idempotent, and the registry doc becomes a tombstone
 * only after every other step succeeded — so a failed run leaves the shelter on the deleted page and
 * the SA can press "ลบถาวร" again (FR-14).
 *
 * Kept on purpose (FR-15): `audit_log`, `central_ops` (referral, transfer), central donations, and
 * `edge_shelters` on `_users` (CR-171 FR-2).
 */
import { error } from '@sveltejs/kit';
import {
	buildShelterTombstone,
	isHardDeleteConfirmed,
	isShelterDeleted,
	isShelterTombstone,
	SHELTER_MASTER_SCHEMA_V,
	type ShelterMaster
} from '$lib/features/shelters/server';
import { shelterScopeRole } from '$lib/auth/roles';
import { adminRaw, ServiceError } from './couch-admin';
import {
	findMasterByCode,
	nowIso,
	removeSecurityMemberRoles,
	SHELTER_REGISTRY_DB
} from './shelters.admin';
import { shelterDbName } from './shelter-access-design';
import { countUsersHoldingShelter, stripShelterFromAllUsers } from './user-service';
import { SHELTER_NOT_DELETED_MESSAGE } from './shelter-soft-delete';

export const HARD_DELETE_CONFIRM_MESSAGE = 'รหัสยืนยันไม่ตรงกับรหัสศูนย์';

export type HardDeleteStepName =
	'users' | 'catalog-security' | 'shelter-db' | 'kiosk-banners' | 'registry-tombstone';

export interface HardDeleteStep {
	step: HardDeleteStepName;
	/** `ok` done (or nothing to do), `failed` stopped here; later steps did not run. */
	status: 'ok' | 'failed';
	/** How many things the step changed: accounts, docs. */
	count?: number;
	error?: string;
}

export interface HardDeleteResult {
	code: string;
	name: string;
	steps: HardDeleteStep[];
	/** Accounts whose roles / grants of the shelter were removed (FR-18). */
	users_stripped: number;
}

/** A step failed: the route answers 500 with the steps so far; the SA can retry (FR-14). */
export class ShelterHardDeleteFailedError extends ServiceError {
	constructor(readonly result: HardDeleteResult) {
		super('INTERNAL', 'ลบถาวรไม่สำเร็จ กรุณาลองอีกครั้ง');
	}
}

const KIOSK_DOC_TYPES = ['kiosk_banner', 'kiosk_banner_group'] as const;

function notFound(code: string): ServiceError {
	return new ServiceError('NOT_FOUND', `Shelter "${code}" not found`);
}

/**
 * FR-10 gate, shared by the preview and the delete: 404 unknown or already a tombstone (done),
 * 409 not soft-deleted.
 */
async function readSoftDeletedMaster(code: string): Promise<ShelterMaster> {
	const master = await findMasterByCode(code, { includeDeleted: 'all' });
	if (!master || isShelterTombstone(master)) throw notFound(code);
	if (!isShelterDeleted(master)) throw new ServiceError('CONFLICT', SHELTER_NOT_DELETED_MESSAGE);
	return master;
}

/** FR-23: what the hard-delete dialog lists — how many accounts lose the shelter's roles. */
export async function previewShelterHardDelete(
	code: string
): Promise<{ code: string; name: string; user_count: number }> {
	const master = await readSoftDeletedMaster(code);
	return { code: master.code, name: master.name, user_count: await countUsersHoldingShelter(code) };
}

/** Step 3: drop `shelter_{code}`. A missing database is already done. */
async function deleteShelterDatabase(code: string): Promise<void> {
	const res = await adminRaw(`/${shelterDbName(code)}`, 'DELETE');
	if (res.status >= 400 && res.status !== 404) {
		throw new Error(`DELETE ${shelterDbName(code)} → HTTP ${res.status}`);
	}
}

/** Step 4 (D-3): delete the shelter's kiosk banners and banner groups from `registry`. */
async function deleteKioskBanners(code: string): Promise<number> {
	let deleted = 0;
	for (const type of KIOSK_DOC_TYPES) {
		for (;;) {
			const found = await adminRaw(`/${SHELTER_REGISTRY_DB}/_find`, 'POST', {
				selector: { type, shelter_code: code },
				fields: ['_id', '_rev'],
				limit: 200
			});
			if (found.status >= 400) throw new Error(`registry _find ${type} → HTTP ${found.status}`);
			const docs = (found.data as { docs?: { _id: string; _rev: string }[] })?.docs ?? [];
			if (docs.length === 0) break;
			const bulk = await adminRaw(`/${SHELTER_REGISTRY_DB}/_bulk_docs`, 'POST', {
				docs: docs.map((d) => ({ _id: d._id, _rev: d._rev, _deleted: true }))
			});
			if (bulk.status >= 400) throw new Error(`registry _bulk_docs → HTTP ${bulk.status}`);
			const rows = (bulk.data as { ok?: boolean; error?: string }[] | null) ?? [];
			const failed = rows.filter((r) => r.error && r.error !== 'conflict');
			if (failed.length > 0) throw new Error(`registry delete ${type}: ${failed[0].error}`);
			deleted += rows.filter((r) => r.ok).length;
			// A conflict means someone touched it meanwhile; the next _find returns the new rev.
			if (rows.every((r) => !r.ok)) throw new Error(`registry delete ${type}: conflicts only`);
		}
	}
	return deleted;
}

/**
 * Step 5: replace the master with its tombstone. Written directly (not `updateMaster`, which keeps
 * every field and re-stamps `closed_at` / `updated_*`). On a 409 it re-reads and writes only while
 * the doc is still a soft-deleted shelter.
 */
async function writeTombstone(code: string, actor: string): Promise<void> {
	for (let attempt = 0; attempt < 3; attempt++) {
		const current = await findMasterByCode(code, { includeDeleted: 'all' });
		if (!current || isShelterTombstone(current)) return;
		if (!isShelterDeleted(current)) throw new Error(SHELTER_NOT_DELETED_MESSAGE);
		const tombstone = buildShelterTombstone(current, actor, nowIso(), SHELTER_MASTER_SCHEMA_V);
		const res = await adminRaw(
			`/${SHELTER_REGISTRY_DB}/${encodeURIComponent(current._id)}`,
			'PUT',
			tombstone
		);
		if (res.status === 409) continue;
		if (res.status >= 400) throw new Error(`registry tombstone → HTTP ${res.status}`);
		return;
	}
	throw new Error('registry tombstone: conflict after 3 attempts');
}

/**
 * FR-10/FR-14: hard delete a soft-deleted shelter. 404 unknown / tombstone, 409 not deleted,
 * 400 `confirmCode` not the shelter code. A failing step throws {@link ShelterHardDeleteFailedError}
 * with the steps so far.
 */
export async function hardDeleteShelter(
	code: string,
	actor: string,
	confirmCode: unknown
): Promise<HardDeleteResult> {
	const master = await readSoftDeletedMaster(code);
	if (typeof confirmCode !== 'string' || !isHardDeleteConfirmed(master.code, confirmCode)) {
		// FR-10 says 400 (a `VALIDATION` ServiceError answers 422).
		error(400, { message: HARD_DELETE_CONFIRM_MESSAGE });
	}

	const result: HardDeleteResult = {
		code: master.code,
		name: master.name,
		steps: [],
		users_stripped: 0
	};
	const run = async (step: HardDeleteStepName, fn: () => Promise<number | void>) => {
		try {
			const count = await fn();
			result.steps.push({ step, status: 'ok', ...(typeof count === 'number' ? { count } : {}) });
		} catch (e) {
			const message = e instanceof Error ? e.message : String(e);
			console.error(`[shelter-hard-delete] ${master.code} step ${step} failed`, e);
			result.steps.push({ step, status: 'failed', error: message });
			throw new ShelterHardDeleteFailedError(result);
		}
	};

	await run('users', async () => {
		result.users_stripped = await stripShelterFromAllUsers(master.code);
		return result.users_stripped;
	});
	await run('catalog-security', async () => {
		await removeSecurityMemberRoles('catalog', [shelterScopeRole(master.code)]);
	});
	await run('shelter-db', () => deleteShelterDatabase(master.code));
	await run('kiosk-banners', () => deleteKioskBanners(master.code));
	await run('registry-tombstone', () => writeTombstone(master.code, actor));
	return result;
}

/**
 * One line for `audit_event.reason` (FR-18): every step and the accounts changed. A run that stopped
 * at a failed step is audited too — steps 1–4 cannot be undone, and a retry finds the accounts
 * already stripped (its count is 0), so the failed run is where the real count is kept.
 */
export function hardDeleteAuditReason(result: HardDeleteResult): string {
	const steps = result.steps
		.map((s) => `${s.step}:${s.status}${s.count !== undefined ? `(${s.count})` : ''}`)
		.join(', ');
	const failed = result.steps.find((s) => s.status === 'failed');
	const head = failed ? `ลบถาวรไม่สำเร็จ (ล้มที่ขั้น ${failed.step})` : 'ลบถาวร';
	return `${head} — ถอดสิทธิ์ผู้ใช้ ${result.users_stripped} คน · ${steps}`;
}
