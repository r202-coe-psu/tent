import { serviceFetch, ServiceRequestError } from '$lib/api/service';
import { shelterStore } from '$lib/stores/shelter.svelte';
import type { Shelter, SubStorageItem, Zone } from '../domain/schema';
import type { ShelterClosePreview } from '../domain/shelter-close';
import type {
	ShelterCloseActiveJob,
	ShelterCloseJobStarted,
	ShelterCloseJobView
} from '../domain/shelter-close-job';
import type { ShelterSummary } from './shelters.repository';

export type { ShelterSummary };

const SHELTER_ENDPOINT = '/api/back-office/shelter';

export async function listShelters(init: RequestInit = {}): Promise<ShelterSummary[]> {
	const shelters = await serviceFetch<ShelterSummary[]>(SHELTER_ENDPOINT, {
		cache: 'no-store',
		...init
	});
	if (shelters.length > 0 && !shelterStore.listDefaultCode) {
		shelterStore.listDefaultCode = shelters[0].code;
	}
	return shelters;
}

/**
 * One shelter from the BFF. `includeDeleted` = the SA's read-only view of a soft-deleted shelter
 * (CR-277 FR-21); without it a deleted shelter answers 404 like a missing one.
 */
export function getShelter(
	code: string,
	options: { includeDeleted?: boolean } = {}
): Promise<ShelterSummary> {
	const query = options.includeDeleted ? '?include_deleted=1' : '';
	return serviceFetch<ShelterSummary>(`${SHELTER_ENDPOINT}/${encodeURIComponent(code)}${query}`);
}

// ===== Soft delete / restore (CR-277) =====

/** A soft-deleted shelter in `GET /api/back-office/shelter/deleted` (FR-20). */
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

/** FR-7: soft delete refused because people are still in the shelter — counts by stay status. */
export class ShelterDeleteBlockedError extends Error {
	constructor(
		message: string,
		readonly total: number,
		readonly by_status: Record<string, number>
	) {
		super(message);
		this.name = 'ShelterDeleteBlockedError';
	}
}

/** `POST …/[code]/delete` (FR-7, FR-8). A 409 with counts throws {@link ShelterDeleteBlockedError}. */
export async function softDeleteShelter(
	code: string
): Promise<{ ok: true; code: string; deleted_at: string; deleted_by: string }> {
	const res = await fetch(`${SHELTER_ENDPOINT}/${encodeURIComponent(code)}/delete`, {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json', Accept: 'application/json' }
	});
	const data = (await res.json().catch(() => null)) as {
		error?: { message?: string };
		total?: unknown;
		by_status?: unknown;
	} | null;
	if (res.ok) return data as { ok: true; code: string; deleted_at: string; deleted_by: string };
	const message = data?.error?.message || `Request failed (${res.status})`;
	if (res.status === 409 && typeof data?.total === 'number' && data.total > 0) {
		throw new ShelterDeleteBlockedError(
			message,
			data.total,
			(data.by_status as Record<string, number> | undefined) ?? {}
		);
	}
	throw new ServiceRequestError(message, res.status);
}

/** `POST …/[code]/restore` (FR-9). */
export function restoreShelter(
	code: string
): Promise<{ ok: true; code: string; operation_status: string }> {
	return serviceFetch(`${SHELTER_ENDPOINT}/${encodeURIComponent(code)}/restore`, {
		method: 'POST'
	});
}

// ===== Hard delete (CR-277 FR-10, FR-14, FR-23) =====

export type HardDeleteStepName =
	'users' | 'catalog-security' | 'shelter-db' | 'kiosk-banners' | 'registry-tombstone';

export interface HardDeleteStep {
	step: HardDeleteStepName;
	status: 'ok' | 'failed';
	count?: number;
	error?: string;
}

/** `GET …/[code]/hard-delete-preview`: how many accounts lose the shelter's roles (FR-23). */
export function getShelterHardDeletePreview(
	code: string
): Promise<{ code: string; name: string; user_count: number }> {
	return serviceFetch(`${SHELTER_ENDPOINT}/${encodeURIComponent(code)}/hard-delete-preview`, {
		cache: 'no-store'
	});
}

/**
 * `DELETE …/[code]` with `{ confirm_code }` (FR-10, FR-14). A failed step answers 500 and throws
 * with the server's message; pressing again resumes.
 */
export function hardDeleteShelter(
	code: string,
	confirmCode: string
): Promise<{ ok: true; code: string; steps: HardDeleteStep[]; users_stripped: number }> {
	return serviceFetch(`${SHELTER_ENDPOINT}/${encodeURIComponent(code)}`, {
		method: 'DELETE',
		body: JSON.stringify({ confirm_code: confirmCode })
	});
}

/** `GET /api/back-office/shelter/deleted` (FR-20), newest deletion first. */
export function listDeletedShelters(): Promise<DeletedShelterSummary[]> {
	return serviceFetch<DeletedShelterSummary[]>(`${SHELTER_ENDPOINT}/deleted`, {
		cache: 'no-store'
	});
}

export function createShelter(input: Shelter): Promise<{ ok: true; code: string }> {
	return serviceFetch(SHELTER_ENDPOINT, {
		method: 'POST',
		body: JSON.stringify(input)
	});
}

export function updateShelter(
	code: string,
	input: Partial<Shelter>,
	rev?: string
): Promise<{ ok: true; code: string; rev: string }> {
	// A cleared capacity (External shelter) is `undefined`, which JSON.stringify drops, so the
	// server would keep the old value. Send an explicit `null`; the server reads it as "clear".
	// Only a full form save (carries `is_external`) does this, never a partial patch.
	const payload =
		input.is_external === true && input.capacity === undefined
			? { ...input, capacity: null }
			: input;
	return serviceFetch(`${SHELTER_ENDPOINT}/${encodeURIComponent(code)}`, {
		method: 'PATCH',
		// `_rev` makes the server 409 when the doc changed since the form loaded.
		body: JSON.stringify(rev ? { ...payload, _rev: rev } : payload)
	});
}

/** CR-219 FR-7 preview + CR-243 FR-5 `active_job` while a close job is queued / running. */
export type ShelterClosePreviewWithJob = ShelterClosePreview & {
	active_job?: ShelterCloseActiveJob;
};

export function getShelterClosePreview(code: string): Promise<ShelterClosePreviewWithJob> {
	return serviceFetch<ShelterClosePreviewWithJob>(
		`${SHELTER_ENDPOINT}/${encodeURIComponent(code)}/close`,
		{ cache: 'no-store' }
	);
}

/** CR-243 FR-6: start the durable close job — answers `202 { job_id }` right away. */
export function closeShelter(code: string, confirmText: string): Promise<ShelterCloseJobStarted> {
	return serviceFetch<ShelterCloseJobStarted>(
		`${SHELTER_ENDPOINT}/${encodeURIComponent(code)}/close`,
		{
			method: 'POST',
			body: JSON.stringify({ confirm_text: confirmText })
		}
	);
}

/** CR-243 FR-8: status / progress of one close job. */
export function getShelterCloseJob(code: string, jobId: string): Promise<ShelterCloseJobView> {
	return serviceFetch<ShelterCloseJobView>(
		`${SHELTER_ENDPOINT}/${encodeURIComponent(code)}/close/jobs/${encodeURIComponent(jobId)}`,
		{ cache: 'no-store' }
	);
}

export type ZoneTransitionResponse = {
	ok: true;
	code: string;
	zoneCode: string;
	status: string;
	rev: string;
	capacity: number;
	zone: Zone;
};

export function closeZone(
	code: string,
	zoneCode: string,
	reason?: string
): Promise<ZoneTransitionResponse> {
	return serviceFetch(
		`${SHELTER_ENDPOINT}/${encodeURIComponent(code)}/zones/${encodeURIComponent(zoneCode)}`,
		{
			method: 'POST',
			body: JSON.stringify({ reason })
		}
	);
}

export function reopenZone(code: string, zoneCode: string): Promise<ZoneTransitionResponse> {
	return serviceFetch(
		`${SHELTER_ENDPOINT}/${encodeURIComponent(code)}/zones/${encodeURIComponent(zoneCode)}/reopen`,
		{
			method: 'POST',
			body: JSON.stringify({})
		}
	);
}

/** Fields of a storage point a client may send — the server issues `id` and ignores any other key. */
export type StoragePointInput = Omit<SubStorageItem, 'id'>;

/** The shelter's storage points plus the `_rev` a following write must quote (#1186). */
export interface StoragePointsSnapshot {
	rev: string;
	points: SubStorageItem[];
}

const storagePointsEndpoint = (code: string) =>
	`${SHELTER_ENDPOINT}/${encodeURIComponent(code)}/storage-points`;

export function getStoragePoints(code: string): Promise<StoragePointsSnapshot> {
	return serviceFetch<StoragePointsSnapshot>(storagePointsEndpoint(code), { cache: 'no-store' });
}

export function addStoragePoint(
	code: string,
	rev: string,
	point: StoragePointInput
): Promise<{ ok: true; rev: string; point: SubStorageItem }> {
	return serviceFetch(storagePointsEndpoint(code), {
		method: 'POST',
		body: JSON.stringify({ _rev: rev, point })
	});
}

export function editStoragePoint(
	code: string,
	pointId: string,
	rev: string,
	point: StoragePointInput
): Promise<{ ok: true; rev: string; point: SubStorageItem }> {
	return serviceFetch(`${storagePointsEndpoint(code)}/${encodeURIComponent(pointId)}`, {
		method: 'PATCH',
		body: JSON.stringify({ _rev: rev, point })
	});
}

export function deleteStoragePoint(
	code: string,
	pointId: string,
	rev: string
): Promise<{ ok: true; rev: string }> {
	return serviceFetch(`${storagePointsEndpoint(code)}/${encodeURIComponent(pointId)}`, {
		method: 'DELETE',
		body: JSON.stringify({ _rev: rev })
	});
}
