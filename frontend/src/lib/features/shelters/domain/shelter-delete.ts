/**
 * Pure helpers of the shelter soft delete UI (CR-277 FR-20, FR-23). No I/O.
 */
import { UNKNOWN_STATUS_LABEL } from './schema';

/** Thai label of an `operation_status` — the restore dialog says which status comes back. */
export const OPERATION_STATUS_LABELS: Record<string, string> = {
	standby: 'กำลังเตรียมการ',
	active: 'เปิดรับผู้พักพิง',
	full_capacity: 'เต็มความจุ',
	closed: 'ปิดศูนย์',
	cancelled: 'ยกเลิกศูนย์',
	unknown: UNKNOWN_STATUS_LABEL
};

export function operationStatusLabel(status: string | null | undefined): string {
	if (!status) return OPERATION_STATUS_LABELS.standby;
	return OPERATION_STATUS_LABELS[status] ?? status;
}

export interface DeletedShelterFilter {
	query: string;
	siteKind: string | 'all';
}

/**
 * FR-20: search by name / code (case-insensitive, trimmed) and filter by `site_kind`, like the main
 * list. Keeps the server order (newest deletion first).
 */
export function filterDeletedShelters<T extends { code: string; name: string; site_kind: string }>(
	rows: readonly T[],
	filter: DeletedShelterFilter
): T[] {
	const q = filter.query.trim().toLowerCase();
	return rows.filter(
		(r) =>
			(filter.siteKind === 'all' || r.site_kind === filter.siteKind) &&
			(!q || r.name.toLowerCase().includes(q) || r.code.toLowerCase().includes(q))
	);
}

// ===== Hard delete (CR-277 FR-10, FR-14) =====

/**
 * FR-10: the typed confirmation matches the shelter code (trimmed, case-insensitive). The dialog
 * enables its button with this and the BFF answers 400 without it — one rule for both.
 */
export function isHardDeleteConfirmed(code: string, typed: string | null | undefined): boolean {
	const want = code.trim().toUpperCase();
	return want.length > 0 && (typed ?? '').trim().toUpperCase() === want;
}

/**
 * What a hard delete leaves of a shelter in `registry` (FR-14 step 5): the code and name, so screens
 * that still quote the code can name it (FR-15, D-4), and who deleted it when. Nothing else.
 */
export interface ShelterTombstone {
	_id: string;
	_rev?: string;
	type: 'shelter';
	code: string;
	name: string;
	deleted_at: string | null;
	deleted_by: string | null;
	hard_deleted_at: string;
	hard_deleted_by: string;
	schema_v: number;
}

/** FR-14 step 5: the tombstone that replaces `master` (same `_id` / `_rev`, every other field gone). */
export function buildShelterTombstone(
	master: {
		_id: string;
		_rev?: string;
		code: string;
		name?: string | null;
		deleted_at?: string | null;
		deleted_by?: string | null;
		schema_v?: number;
	},
	actor: string,
	now: string,
	schemaV: number
): ShelterTombstone {
	return {
		_id: master._id,
		...(master._rev ? { _rev: master._rev } : {}),
		type: 'shelter',
		code: master.code,
		name: master.name ?? master.code,
		deleted_at: master.deleted_at ?? now,
		deleted_by: master.deleted_by ?? actor,
		hard_deleted_at: now,
		hard_deleted_by: actor,
		schema_v: master.schema_v ?? schemaV
	};
}

/**
 * CR-277 FR-15 (D-4): how a screen names a shelter it only knows by code — "ชื่อ (รหัส)" when the
 * registry knows the name (live, soft-deleted or tombstone), else the code. Display only.
 */
export function shelterCodeLabel(
	code: string | null | undefined,
	namesByCode: Readonly<Record<string, string>> | null | undefined
): string {
	if (!code) return '';
	const name = namesByCode?.[code];
	return name ? `${name} (${code})` : code;
}
