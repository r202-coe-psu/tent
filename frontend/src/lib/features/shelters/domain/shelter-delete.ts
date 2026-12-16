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
