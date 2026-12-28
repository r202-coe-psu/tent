import {
	createMutation,
	createQuery,
	useQueryClient,
	type QueryClient
} from '@tanstack/svelte-query';
import { toast } from 'svelte-sonner';
import { ServiceRequestError } from '$lib/api/service';
import {
	subscribeDataChanges,
	type SubscribeDataChangesHandle
} from '$lib/db/subscribe-data-changes';
import { sheltersRepository, SHELTER_REGISTRY_DB } from '../data/shelters.remote';
import {
	createShelter,
	getShelter,
	updateShelter,
	closeZone,
	reopenZone,
	getShelterClosePreview,
	getShelterCloseJob,
	closeShelter,
	getStoragePoints,
	addStoragePoint,
	editStoragePoint,
	deleteStoragePoint,
	softDeleteShelter,
	restoreShelter,
	getShelterHardDeletePreview,
	hardDeleteShelter,
	listDeletedShelters,
	type StoragePointInput
} from '../data/shelters.api';
import { listProvinces, listDistricts, listSubdistricts } from '../data/thailand-location.api';
import { withoutExternalShelters, type Shelter } from '../domain/schema';
import type { ShelterBasic, ShelterSummary } from '../data/shelters.repository';
import { auditLogKeys } from '$lib/features/audit-log';
import {
	describeShelterCloseJobOutcome,
	isShelterCloseJobActive,
	type ShelterCloseJobView
} from '../domain/shelter-close-job';

export const sheltersKeys = {
	all: ['shelters'] as const,
	list: () => [...sheltersKeys.all, 'list'] as const,
	search: () => [...sheltersKeys.all, 'search'] as const,
	detail: (code: string) => [...sheltersKeys.all, 'detail', code] as const,
	/** CR-277: the SA's read-only view of a soft-deleted shelter, and the deleted list. */
	deletedDetail: (code: string) => [...sheltersKeys.all, 'deleted', code] as const,
	deleted: () => [...sheltersKeys.all, 'deleted'] as const,
	deletedCodes: () => [...sheltersKeys.all, 'deleted-codes'] as const,
	/** CR-277 FR-23: accounts a hard delete would take the shelter's roles from. */
	hardDeletePreview: (code: string) => [...sheltersKeys.all, 'hard-delete-preview', code] as const,
	/** CR-277 FR-15 (D-4): code → name of every shelter, tombstones included. Display only. */
	namesByCode: () => [...sheltersKeys.all, 'names-by-code'] as const,
	actors: (code: string) => [...sheltersKeys.detail(code), 'actors'] as const,
	storagePoints: (code: string) => [...sheltersKeys.all, 'storage-points', code] as const,
	closePreview: (code: string) => [...sheltersKeys.all, 'close-preview', code] as const,
	closeActive: (code: string) => [...sheltersKeys.all, 'close-active', code] as const,
	closeJob: (code: string, jobId: string) =>
		[...sheltersKeys.all, 'close-job', code, jobId] as const
};

export interface ShelterListOptions {
	/**
	 * CR-252 FR-18: external shelters (run in another system) are hidden from every operational
	 * picker. Only the system-management list opts in. Filtering is a `select`, so all callers
	 * share one cached list.
	 */
	includeExternal?: boolean;
}

export const useShelters = (opts: ShelterListOptions = {}) =>
	createQuery(() => ({
		queryKey: sheltersKeys.list(),
		queryFn: () => sheltersRepository().listShelters(),
		select: (all: ShelterSummary[]) => (opts.includeExternal ? all : withoutExternalShelters(all))
	}));

export const useSearchShelters = (opts: ShelterListOptions = {}) =>
	createQuery(() => ({
		queryKey: sheltersKeys.search(),
		queryFn: () => sheltersRepository().searchShelters(),
		select: (all: ShelterBasic[]) => (opts.includeExternal ? all : withoutExternalShelters(all))
	}));

export const useShelter = (
	code: () => string,
	enabled: () => boolean = () => true,
	/** CR-277 FR-21: read a soft-deleted shelter (SA view page) through the BFF instead. */
	includeDeleted: () => boolean = () => false
) =>
	createQuery(() => ({
		queryKey: includeDeleted() ? sheltersKeys.deletedDetail(code()) : sheltersKeys.detail(code()),
		queryFn: () =>
			includeDeleted()
				? getShelter(code(), { includeDeleted: true })
				: sheltersRepository().getShelter(code()),
		enabled: !!code() && enabled()
	}));

/**
 * CR-277 FR-4: codes of deleted shelters, read from the registry with the user's own session (any
 * staff member). The active shelter switcher drops them from the role codes.
 */
export const useDeletedShelterCodes = () =>
	createQuery(() => ({
		queryKey: sheltersKeys.deletedCodes(),
		queryFn: () => sheltersRepository().listDeletedShelterCodes()
	}));

/**
 * CR-277 FR-23 (lead review on #1719): before "ลบศูนย์" opens anything, read who is still in the
 * shelter. Anyone left → the page goes straight to its close dialog instead of a delete dialog that
 * can only say "close it first". Fresh read every time (no cache), like the close preview.
 */
export const usePrepareSoftDelete = () =>
	createMutation(() => ({
		mutationFn: (code: string) => getShelterClosePreview(code)
	}));

/** CR-277 FR-20: soft-deleted shelters (SA only), newest deletion first. */
export const useDeletedShelters = () =>
	createQuery(() => ({
		queryKey: sheltersKeys.deleted(),
		queryFn: () => listDeletedShelters()
	}));

/**
 * CR-277 FR-22..24: soft delete / restore. Both refresh every shelter list (the main list and the
 * deleted one, FR-24) and the audit log; the caller toasts and navigates (soft delete has a 409
 * with counts the dialog shows).
 */
export const useSoftDeleteShelter = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: (code: string) => softDeleteShelter(code),
		// Mark stale without refetching: the page that deleted it is leaving, and refetching its
		// detail now would 404 and flash an error. Lists refetch when they mount.
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: sheltersKeys.all, refetchType: 'none' });
			queryClient.invalidateQueries({ queryKey: auditLogKeys.all });
		}
	}));
};

export const useRestoreShelter = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: (code: string) => restoreShelter(code),
		onSuccess: async () => {
			await queryClient.invalidateQueries({ queryKey: sheltersKeys.all });
			queryClient.invalidateQueries({ queryKey: auditLogKeys.all });
		}
	}));
};

/** CR-277 FR-23: the hard-delete dialog's user count, read fresh while the dialog is open. */
export const useShelterHardDeletePreview = (code: () => string, enabled: () => boolean) =>
	createQuery(() => ({
		queryKey: sheltersKeys.hardDeletePreview(code()),
		queryFn: () => getShelterHardDeletePreview(code()),
		enabled: enabled() && !!code(),
		staleTime: 0,
		gcTime: 0
	}));

/**
 * CR-277 FR-14, FR-24: hard delete. Refreshes every shelter list (the deleted page drops the row),
 * the names map (the tombstone keeps the name) and the audit log; the caller toasts.
 */
export const useHardDeleteShelter = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: (input: { code: string; confirmCode: string }) =>
			hardDeleteShelter(input.code, input.confirmCode),
		// Stale without refetch: the view page of this shelter is leaving and would 404.
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: sheltersKeys.all, refetchType: 'none' });
			queryClient.invalidateQueries({ queryKey: sheltersKeys.deleted() });
			queryClient.invalidateQueries({ queryKey: auditLogKeys.all });
		}
	}));
};

/**
 * CR-277 FR-15 (D-4): code → display name of every shelter in the registry, hard-deleted ones
 * included. For naming a code an old record quotes — never for a list or picker.
 */
export const useShelterNamesByCode = () =>
	createQuery(() => ({
		queryKey: sheltersKeys.namesByCode(),
		queryFn: () => sheltersRepository().listShelterNamesByCode(),
		staleTime: 5 * 60_000
	}));

export const useShelterActors = (code: () => string) =>
	createQuery(() => ({
		queryKey: sheltersKeys.actors(code()),
		queryFn: () => getShelter(code()),
		enabled: !!code(),
		select: (s: ShelterSummary) => ({
			created_at: s.created_at,
			updated_at: s.updated_at,
			created_by_name: s.created_by_name ?? null,
			updated_by_name: s.updated_by_name ?? null
		})
	}));

// ===== Thailand province/district/subdistrict cascade (address selects) =====

export const thailandLocationKeys = {
	all: ['thailand-location'] as const,
	provinces: () => [...thailandLocationKeys.all, 'provinces'] as const,
	districts: (province: string) => [...thailandLocationKeys.all, 'districts', province] as const,
	subdistricts: (province: string, district: string) =>
		[...thailandLocationKeys.all, 'subdistricts', province, district] as const
};

export const useProvinces = () =>
	createQuery(() => ({
		queryKey: thailandLocationKeys.provinces(),
		queryFn: listProvinces,
		staleTime: Infinity
	}));

export const useDistricts = (province: () => string | null) =>
	createQuery(() => ({
		queryKey: thailandLocationKeys.districts(province() ?? ''),
		queryFn: () => listDistricts(province()!),
		enabled: !!province(),
		staleTime: Infinity
	}));

export const useSubdistricts = (province: () => string | null, district: () => string | null) =>
	createQuery(() => ({
		queryKey: thailandLocationKeys.subdistricts(province() ?? '', district() ?? ''),
		queryFn: () => listSubdistricts(province()!, district()!),
		enabled: !!province() && !!district(),
		staleTime: Infinity
	}));

export const useCreateShelter = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: (input: Shelter) => createShelter(input),
		onSuccess: (result) => {
			queryClient.invalidateQueries({ queryKey: sheltersKeys.all });
			if (result?.code) {
				queryClient.invalidateQueries({ queryKey: sheltersKeys.detail(result.code) });
			}
			toast.success(`บันทึกข้อมูลและสร้างศูนย์พักพิง ${result?.code ?? ''} สำเร็จ`);
		},
		onError: (err: Error) => {
			toast.error(err.message || 'เกิดข้อผิดพลาดในการสร้างศูนย์พักพิง');
		}
	}));
};

export const useUpdateShelter = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({ code, input, rev }: { code: string; input: Partial<Shelter>; rev?: string }) =>
			updateShelter(code, input, rev),
		// The detail refetch is awaited before toasting so the edit form (which waits on this
		// mutation) sees the doc it must reload from the moment the save is reported.
		onSuccess: async (_, variables) => {
			queryClient.invalidateQueries({ queryKey: sheltersKeys.all });
			queryClient.invalidateQueries({ queryKey: auditLogKeys.all });
			await queryClient.invalidateQueries({ queryKey: sheltersKeys.detail(variables.code) });
			toast.success(`อัปเดตข้อมูลศูนย์พักพิง ${variables.code} สำเร็จ`);
		},
		onError: async (err: Error, variables) => {
			// Stale `_rev` (409): refetch so the form reloads the latest doc; unsaved edits are replaced.
			await queryClient.invalidateQueries({ queryKey: sheltersKeys.detail(variables.code) });
			if (err instanceof ServiceRequestError && err.status === 409) {
				toast.error('ข้อมูลศูนย์ถูกแก้ไขโดยผู้อื่น โหลดข้อมูลล่าสุดให้แล้ว กรุณาแก้ไขซ้ำอีกครั้ง');
				return;
			}
			toast.error(err.message || 'เกิดข้อผิดพลาดในการอัปเดตข้อมูล');
		}
	}));
};

/** CR-219 FR-7: live preview of who the close touches; fetched only while the modal is open. */
export const useShelterClosePreview = (code: () => string, enabled: () => boolean) =>
	createQuery(() => ({
		queryKey: sheltersKeys.closePreview(code()),
		queryFn: () => getShelterClosePreview(code()),
		enabled: !!code() && enabled(),
		staleTime: 0,
		gcTime: 0,
		refetchOnWindowFocus: false
	}));

/**
 * CR-243 FR-28: the close job queued / running for this shelter, if any — read from the close
 * route's `active_job` so a freshly opened page still sees a job started earlier. Staff without
 * close permission get a 403, which reads as "no job".
 */
export const useShelterActiveCloseJob = (code: () => string, enabled: () => boolean) =>
	createQuery(() => ({
		queryKey: sheltersKeys.closeActive(code()),
		queryFn: async () => {
			try {
				return (await getShelterClosePreview(code())).active_job ?? null;
			} catch (err) {
				if (err instanceof ServiceRequestError && (err.status === 403 || err.status === 404)) {
					return null;
				}
				throw err;
			}
		},
		enabled: !!code() && enabled(),
		staleTime: 0,
		refetchOnWindowFocus: false
	}));

/** CR-243 FR-27: poll one close job until it reaches a terminal status. */
export const useShelterCloseJob = (
	code: () => string,
	jobId: () => string | null | undefined,
	enabled: () => boolean = () => true
) =>
	createQuery(() => ({
		queryKey: sheltersKeys.closeJob(code(), jobId() ?? ''),
		queryFn: () => getShelterCloseJob(code(), jobId()!),
		enabled: !!code() && !!jobId() && enabled(),
		staleTime: 0,
		refetchOnWindowFocus: false,
		refetchInterval: (query: { state: { data: ShelterCloseJobView | undefined } }) => {
			const view = query.state.data;
			return view && !isShelterCloseJobActive(view) ? false : 2000;
		}
	}));

const announcedCloseJobs = new Set<string>();

/**
 * CR-243 FR-29: toast the outcome of a finished close job — once per job, whichever of the
 * dialog or the page banner sees it first. Returns true when it toasted.
 */
export function announceShelterCloseJob(view: ShelterCloseJobView): boolean {
	if (isShelterCloseJobActive(view) || announcedCloseJobs.has(view.job_id)) return false;
	announcedCloseJobs.add(view.job_id);
	const outcome = describeShelterCloseJobOutcome(view);
	if (outcome.kind === 'success') toast.success(outcome.message);
	else toast.error(outcome.message);
	return true;
}

/**
 * CR-243 FR-6: start the close job (`202 { job_id }`). The work happens in the worker; callers
 * poll {@link useShelterCloseJob}. Only list/search caches are refreshed here.
 */
export const useCloseShelter = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({ code, confirmText }: { code: string; confirmText: string }) =>
			closeShelter(code, confirmText),
		onSettled: (_data, _err, variables) => {
			queryClient.invalidateQueries({ queryKey: sheltersKeys.list() });
			queryClient.invalidateQueries({ queryKey: sheltersKeys.search() });
			queryClient.invalidateQueries({ queryKey: sheltersKeys.closeActive(variables.code) });
		}
	}));
};

export const useCloseZone = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({
			code,
			zoneCode,
			reason
		}: {
			code: string;
			zoneCode: string;
			zoneName?: string;
			reason?: string;
		}) => closeZone(code, zoneCode, reason),
		onSuccess: (_, variables) => {
			queryClient.invalidateQueries({ queryKey: sheltersKeys.detail(variables.code) });
			queryClient.invalidateQueries({ queryKey: sheltersKeys.all });
			queryClient.invalidateQueries({ queryKey: auditLogKeys.all });
			const label = variables.zoneName?.trim() || variables.zoneCode;
			toast.success(`ปิดโซน ${label} ของศูนย์ ${variables.code} เรียบร้อย`);
		},
		onError: (err: Error) => {
			toast.error(err.message || 'ไม่สามารถปิดโซนได้');
		}
	}));
};

export const useReopenZone = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({ code, zoneCode }: { code: string; zoneCode: string; zoneName?: string }) =>
			reopenZone(code, zoneCode),
		onSuccess: (_, variables) => {
			queryClient.invalidateQueries({ queryKey: sheltersKeys.detail(variables.code) });
			queryClient.invalidateQueries({ queryKey: sheltersKeys.all });
			queryClient.invalidateQueries({ queryKey: auditLogKeys.all });
			const label = variables.zoneName?.trim() || variables.zoneCode;
			toast.success(`เปิดโซน ${label} ของศูนย์ ${variables.code} อีกครั้ง`);
		},
		onError: (err: Error) => {
			toast.error(err.message || 'ไม่สามารถเปิดโซนได้');
		}
	}));
};

/**
 * Wire CouchDB changes (event channel) to TanStack Query invalidations for the
 * shelter registry. Reactivity comes from replication (and local writes),
 * not from polling — covers cross-tab writes and remote-sync refreshes.
 *
 * Hook from the root layout alongside the people live query.
 */
export { SHELTER_REGISTRY_DB };

export function startSheltersLiveQuery(queryClient: QueryClient): SubscribeDataChangesHandle {
	return subscribeDataChanges(queryClient, SHELTER_REGISTRY_DB, (type) => {
		if (type === 'shelter') {
			return [sheltersKeys.list(), [...sheltersKeys.all, 'detail']];
		}
		return [];
	});
}

// ===== Storage points ("จัดการคลัง", #1186) =====

/** The shelter's points and the `_rev` writes must quote; always re-read, never served stale. */
export const useStoragePointsAdmin = (code: () => string) =>
	createQuery(() => ({
		queryKey: sheltersKeys.storagePoints(code()),
		queryFn: () => getStoragePoints(code()),
		enabled: !!code(),
		staleTime: 0
	}));

/**
 * Add (no `pointId`) or edit one storage point. `rev` is the `_rev` of the snapshot the user saw;
 * a 409 (someone saved the shelter meanwhile) re-reads the snapshot so the next try quotes a fresh one.
 */
export const useSaveStoragePoint = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({
			code,
			rev,
			pointId,
			point
		}: {
			code: string;
			rev: string;
			pointId?: string;
			point: StoragePointInput;
		}) =>
			pointId ? editStoragePoint(code, pointId, rev, point) : addStoragePoint(code, rev, point),
		onSuccess: (_, variables) => {
			queryClient.invalidateQueries({ queryKey: sheltersKeys.all });
			queryClient.invalidateQueries({ queryKey: auditLogKeys.all });
			toast.success(variables.pointId ? 'บันทึกจุดเก็บของสำเร็จ' : 'เพิ่มจุดเก็บของสำเร็จ');
		},
		onError: (err: Error, variables) => {
			queryClient.invalidateQueries({ queryKey: sheltersKeys.storagePoints(variables.code) });
			toast.error(err.message || 'บันทึกจุดเก็บของไม่สำเร็จ');
		}
	}));
};

export const useDeleteStoragePoint = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({ code, rev, pointId }: { code: string; rev: string; pointId: string }) =>
			deleteStoragePoint(code, pointId, rev),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: sheltersKeys.all });
			queryClient.invalidateQueries({ queryKey: auditLogKeys.all });
			toast.success('ลบจุดเก็บของสำเร็จ');
		},
		onError: (err: Error, variables) => {
			queryClient.invalidateQueries({ queryKey: sheltersKeys.storagePoints(variables.code) });
			toast.error(err.message || 'ลบจุดเก็บของไม่สำเร็จ');
		}
	}));
};
