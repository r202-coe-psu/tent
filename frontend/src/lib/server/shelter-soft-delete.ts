/**
 * Shelter soft delete / restore / deleted list (CR-277 FR-6..9, FR-18, FR-20).
 *
 * Server-only. The routes call `requireSystemAdmin` first (FR-6); this module only checks the
 * shelter. Soft delete and restore touch `deleted_at` / `deleted_by` (plus `updated_*` stamped by
 * `updateMaster`) and nothing else — `operation_status` and `closed_at` stay as they were (FR-2).
 */
import {
	DEFAULT_SITE_KIND,
	isShelterDeleted,
	isShelterTombstone,
	type ShelterMaster
} from '$lib/features/shelters/server';
import type { StayStatus } from '$lib/features/people/server';
import { ServiceError } from './couch-admin';
import {
	findMasterByCode,
	listShelterMasters,
	migrate,
	nowIso,
	updateMaster
} from './shelters.admin';
import { previewShelterClose } from './shelter-close';
import { adminCouchReq, getShelterCloseStore } from './shelter-close-job-runtime';
import { getDisplayNames } from './user-service';

export const SHELTER_HAS_OCCUPANTS_MESSAGE = 'ศูนย์นี้ยังมีผู้พักพิงอยู่ กรุณาปิดศูนย์ก่อนลบ';
export const SHELTER_ALREADY_DELETED_MESSAGE = 'ศูนย์นี้ถูกลบแล้ว';
export const SHELTER_NOT_DELETED_MESSAGE = 'ศูนย์นี้ยังไม่ถูกลบ';
export const SHELTER_HARD_DELETED_MESSAGE = 'ศูนย์นี้ถูกลบถาวรแล้ว';
export const SHELTER_CLOSING_MESSAGE = 'กำลังปิดศูนย์อยู่ ลบศูนย์ไม่ได้ในขณะนี้';

/** FR-7 409: the shelter still has people in a close-affected status. */
export class ShelterHasOccupantsError extends ServiceError {
	constructor(
		readonly total: number,
		readonly by_status: Partial<Record<StayStatus, number>>
	) {
		super('CONFLICT', SHELTER_HAS_OCCUPANTS_MESSAGE);
	}
}

function notFound(code: string): ServiceError {
	return new ServiceError('NOT_FOUND', `Shelter "${code}" not found`);
}

/**
 * FR-7/FR-8: soft delete an empty shelter. 404 unknown / tombstone; 409 already deleted, a close
 * job still running (CR-243) or anyone left in a close-affected status (live `previewShelterClose`).
 */
export async function softDeleteShelter(
	code: string,
	actor: string
): Promise<{ before: ShelterMaster; after: ShelterMaster }> {
	const master = await findMasterByCode(code, { includeDeleted: 'soft' });
	if (!master) throw notFound(code);
	if (isShelterDeleted(master)) throw new ServiceError('CONFLICT', SHELTER_ALREADY_DELETED_MESSAGE);
	if ((await getShelterCloseStore().getActiveJob(master.code)) !== null) {
		throw new ServiceError('CONFLICT', SHELTER_CLOSING_MESSAGE);
	}
	const preview = await previewShelterClose(adminCouchReq, master.code);
	if (preview.total > 0) throw new ShelterHasOccupantsError(preview.total, preview.by_status);

	const { before, after } = await updateMaster(
		master.code,
		actor,
		(current) => {
			// Re-checked on every MVCC retry: a concurrent soft delete wins once.
			if (isShelterDeleted(current)) {
				throw new ServiceError('CONFLICT', SHELTER_ALREADY_DELETED_MESSAGE);
			}
			return { patch: { deleted_at: nowIso(), deleted_by: actor } };
		},
		{ includeDeleted: 'soft' }
	);
	return { before, after };
}

/** FR-9: restore a soft-deleted shelter with its previous status. 409 not deleted / tombstone. */
export async function restoreShelter(
	code: string,
	actor: string
): Promise<{ before: ShelterMaster; after: ShelterMaster }> {
	const master = await findMasterByCode(code, { includeDeleted: 'all' });
	if (!master) throw notFound(code);
	if (isShelterTombstone(master)) throw new ServiceError('CONFLICT', SHELTER_HARD_DELETED_MESSAGE);
	if (!isShelterDeleted(master)) throw new ServiceError('CONFLICT', SHELTER_NOT_DELETED_MESSAGE);

	const { before, after } = await updateMaster(
		master.code,
		actor,
		(current) => {
			if (!isShelterDeleted(current)) {
				throw new ServiceError('CONFLICT', SHELTER_NOT_DELETED_MESSAGE);
			}
			return { patch: { deleted_at: null, deleted_by: null } };
		},
		{ includeDeleted: 'soft' }
	);
	return { before, after };
}

export interface DeletedShelterSummary {
	code: string;
	name: string;
	site_kind: string;
	operation_status: string;
	is_external: boolean;
	capacity: number | null;
	province: string | null;
	district: string | null;
	deleted_at: string;
	deleted_by: string | null;
	deleted_by_name: string | null;
}

/** FR-20: soft-deleted shelters, newest deletion first. Tombstones are never listed. */
export async function listDeletedShelters(): Promise<DeletedShelterSummary[]> {
	const masters = (await listShelterMasters({ includeDeleted: 'soft' }))
		.filter((m) => isShelterDeleted(m))
		.map((m) => migrate(m));
	const deleters = [...new Set(masters.map((m) => m.deleted_by).filter((n): n is string => !!n))];
	const names = await getDisplayNames(deleters).catch(() => new Map<string, string>());
	return masters
		.map((m) => ({
			code: m.code,
			name: m.name,
			site_kind: m.site_kind ?? DEFAULT_SITE_KIND,
			operation_status: m.operation_status ?? 'standby',
			is_external: m.is_external === true,
			capacity: m.capacity ?? null,
			province: m.province ?? null,
			district: m.district ?? null,
			deleted_at: m.deleted_at as string,
			deleted_by: m.deleted_by ?? null,
			deleted_by_name: m.deleted_by ? (names.get(m.deleted_by) ?? m.deleted_by) : null
		}))
		.sort((a, b) => b.deleted_at.localeCompare(a.deleted_at));
}
