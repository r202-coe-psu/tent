import type { UlidReservation } from '$lib/db/ulid-reservation';
import {
	createInfiniteQuery,
	createMutation,
	createQuery,
	keepPreviousData,
	useQueryClient,
	type QueryClient
} from '@tanstack/svelte-query';
import {
	subscribeDataChanges,
	type SubscribeDataChangesHandle
} from '$lib/db/subscribe-data-changes';
import { getShelterDb, getShelterCode } from '$lib/db/shelter';
import type { AuthorContext } from '$lib/db/model';
import { auditLogKeys } from '$lib/features/audit-log';
import type { PaginatedResult } from '$lib/db/repository';
import { peopleRepository } from '../data/people.remote';
import { DEFAULT_EVACUEE_SORT, type EvacueeSort } from '../domain/evacuee-sort';
import { getEvacueeNamesByIds, uniqueEvacueeIds } from '../data/evacuee-names.remote';
import type {
	EvacueeFilters,
	EvacueePatch,
	HouseholdFilters,
	HouseholdPatch,
	HouseholdSearchLabels,
	MedicalPatch
} from '../data/people.repository';
import type {
	Evacuee,
	EvacueeInput,
	Household,
	HouseholdInput,
	Medical,
	MedicalInput,
	MovementAction,
	ScreeningInput,
	StayStatus
} from '../domain/people';
import type {
	FamilyReportInPayload,
	RegistrationConsent,
	UnifiedRegistrationChannel,
	UnifiedRegistrationInput
} from '../domain/unified-registration';
import { canCancelHold } from '$lib/auth/roles';
import { withStationLogWarning } from './station-log';
import { authStore } from '$lib/stores/auth.svelte';
import { extractScanLookupToken, toCouchEvacueeId } from '../domain/scan-lookup';
import type { EvacueeSearchCursor } from '../domain/evacuee-search';
import { getNextEvacueeSearchPageParam, isEvacueeSearchEnabled } from './evacuee-server-search';

// Every key includes the active shelter code so switching the back-office
// shelter selector (shelterStore.selectedShelterCode) invalidates and
// refetches these queries against the newly selected shelter's database.
export const peopleKeys = {
	all: ['people'] as const,
	evacuees: () => [...peopleKeys.all, 'evacuees', getShelterCode()] as const,
	evacuee: (id: string) => [...peopleKeys.all, 'evacuee', getShelterCode(), id] as const,
	evacueesPaginated: (
		page: number,
		pageSize: number,
		search = '',
		filtersKey = '',
		sort: EvacueeSort = DEFAULT_EVACUEE_SORT
	) =>
		[
			...peopleKeys.all,
			'evacuees',
			getShelterCode(),
			{ page, pageSize, search, filtersKey, sort }
		] as const,
	evacueesSearch: (query: string) =>
		[...peopleKeys.all, 'evacuees', getShelterCode(), 'search', query] as const,
	evacueeServerSearch: (query: string) =>
		[...peopleKeys.all, 'evacuees', getShelterCode(), 'server-search', query.trim()] as const,
	/** Nested under `evacuees()` so evacuee mutations also refresh the looked-up names. */
	evacueeNames: (ids: readonly string[], shelterCode: string = getShelterCode()) =>
		[...peopleKeys.all, 'evacuees', shelterCode, 'names', ids] as const,
	/** Nested under `evacuees()` so evacuee mutations also refresh who names this person. */
	evacueesNamingAsEmergencyContact: (evacueeId: string, phone: string) =>
		[...peopleKeys.evacuees(), 'naming-as-emergency-contact', evacueeId, phone] as const,
	households: () => [...peopleKeys.all, 'households', getShelterCode()] as const,
	/** Nested under `households()` so whatever refreshes the list also refreshes an open family. */
	household: (id: string) => [...peopleKeys.households(), 'detail', id] as const,
	householdsPaginated: (
		page: number,
		pageSize: number,
		search = '',
		labelsKey = '',
		filtersKey = ''
	) =>
		[
			...peopleKeys.all,
			'households',
			getShelterCode(),
			{ page, pageSize, search, labelsKey, filtersKey }
		] as const,
	medicals: () => [...peopleKeys.all, 'medicals', getShelterCode()] as const,
	medicalByEvacuee: (evacueeId: string) =>
		[...peopleKeys.medicals(), 'by-evacuee', evacueeId] as const,
	movements: () => [...peopleKeys.all, 'movements', getShelterCode()] as const,
	movementsByEvacuee: (evacueeId: string) =>
		[...peopleKeys.movements(), 'by-evacuee', evacueeId] as const,
	screenings: () => [...peopleKeys.all, 'screenings', getShelterCode()] as const,
	screeningsByEvacuee: (evacueeId: string) =>
		[...peopleKeys.screenings(), 'by-evacuee', evacueeId] as const,
	// Nested under households() (not household(id)) so invalidating the household
	// list — which every household-mutating mutation already does — also
	// invalidates this member listing (TanStack Query prefix-matches by default).
	householdMembers: (householdId: string) =>
		[...peopleKeys.households(), 'members', householdId] as const,
	/** The `evacuee_qr.prints[]` log of one evacuee (#1301: drives the stale QR card warning). */
	evacueeQrPrints: (evacueeId: string) =>
		[...peopleKeys.all, 'evacuee-qr-prints', getShelterCode(), evacueeId] as const,
	pendingScreening: (shelterCode = getShelterCode()) =>
		[...peopleKeys.all, 'pending-screening', shelterCode] as const
};

export const usePendingScreeningEvacuees = (shelterCode?: () => string) =>
	createQuery(() => {
		const code = shelterCode ? shelterCode() : getShelterCode();
		return {
			queryKey: peopleKeys.pendingScreening(code),
			queryFn: () => peopleRepository(code).getPendingScreeningEvacuees(code)
		};
	});

export const useEvacuees = (enabled?: () => boolean) =>
	createQuery(() => ({
		queryKey: peopleKeys.evacuees(),
		queryFn: () => peopleRepository().listEvacuees(),
		enabled: enabled ? enabled() : true
	}));

/**
 * Names (only `_id` + name fields) of the given `evacuee:` ids in one shelter, read by id — never
 * the whole roster. The key is the sorted unique id list + shelter code; the query is disabled for
 * an empty list, and the previous names stay visible while a changed id list loads.
 */
export const useEvacueeNames = (ids: () => string[], shelterCode: () => string | undefined) =>
	createQuery(() => {
		const wanted = uniqueEvacueeIds(ids());
		const code = shelterCode();
		return {
			queryKey: peopleKeys.evacueeNames(wanted, code),
			queryFn: () => getEvacueeNamesByIds(wanted, code),
			enabled: wanted.length > 0,
			placeholderData: keepPreviousData
		};
	});

export const useEvacueesPaginated = (
	page: () => number,
	pageSize: () => number,
	search?: () => string,
	filters?: () => EvacueeFilters,
	sort?: () => EvacueeSort
) =>
	createQuery(() => ({
		queryKey: peopleKeys.evacueesPaginated(
			page(),
			pageSize(),
			search?.() ?? '',
			filters ? JSON.stringify(filters()) : '',
			sort?.() ?? DEFAULT_EVACUEE_SORT
		),
		queryFn: () =>
			peopleRepository().listEvacueesPaginated(
				page(),
				pageSize(),
				search?.(),
				filters?.(),
				sort?.() ?? DEFAULT_EVACUEE_SORT
			) as Promise<PaginatedResult<Evacuee>>
	}));

export const useSearchEvacuees = (query: () => string, enabled: () => boolean) =>
	createQuery(() => ({
		queryKey: peopleKeys.evacueesSearch(query()),
		queryFn: () => peopleRepository().searchEvacuees(query()),
		enabled: enabled()
	}));

/** Server-side (Mango) evacuee search paged by bookmark; a blank query makes no request. */
export const useEvacueeServerSearch = (query: () => string, pageSize?: () => number) =>
	createInfiniteQuery(() => ({
		queryKey: peopleKeys.evacueeServerSearch(query()),
		initialPageParam: null as EvacueeSearchCursor | null,
		queryFn: ({ pageParam }: { pageParam: EvacueeSearchCursor | null }) =>
			peopleRepository().searchEvacueesPage(query(), { cursor: pageParam, pageSize: pageSize?.() }),
		getNextPageParam: getNextEvacueeSearchPageParam,
		enabled: isEvacueeSearchEnabled(query())
	}));

export const useEvacuee = (id: () => string, enabled: () => boolean = () => true) =>
	createQuery(() => ({
		queryKey: peopleKeys.evacuee(id()),
		queryFn: () => peopleRepository().getEvacuee(id()),
		enabled: enabled() && !!id()
	}));

/**
 * Evacuees whose emergency contact carries this evacuee's phone ("who named this person"),
 * excluding the evacuee itself. Idle while the evacuee has no phone.
 */
export const useEvacueesNamingAsEmergencyContact = (
	evacuee: () => Pick<Evacuee, '_id' | 'phone'> | null | undefined
) =>
	createQuery(() => {
		const current = evacuee();
		const phone = current?.phone?.trim() ?? '';
		return {
			queryKey: peopleKeys.evacueesNamingAsEmergencyContact(current?._id ?? '', phone),
			queryFn: () => peopleRepository().listByEmergencyContactPhone(phone),
			select: (rows: Evacuee[]) => rows.filter((e) => e._id !== current?._id),
			enabled: !!current && phone !== ''
		};
	});

export const useCreateEvacuee = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({ input, ctx }: { input: EvacueeInput; ctx: AuthorContext }) =>
			peopleRepository().createEvacuee(input, ctx),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: auditLogKeys.all });
			queryClient.invalidateQueries({ queryKey: peopleKeys.evacuees() });
		}
	}));
};

/** Station 1 Report-in: promote `pre_registered` → `arriving` (no screening / zone). */
export const usePromoteReportIn = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({ evacueeId }: { evacueeId: string }) =>
			peopleRepository().promoteReportIn(evacueeId),
		onSuccess: (evacuee) => {
			queryClient.invalidateQueries({ queryKey: auditLogKeys.all });
			queryClient.invalidateQueries({ queryKey: peopleKeys.evacuees() });
			queryClient.invalidateQueries({ queryKey: peopleKeys.evacuee(evacuee._id) });
			queryClient.invalidateQueries({ queryKey: peopleKeys.households() });
		}
	}));
};

export const useCreateEvacueeWithScreening = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({
			input,
			screening,
			ctx
		}: {
			input: EvacueeInput;
			screening: Omit<ScreeningInput, 'evacuee_id'> & { evacuee_id?: string };
			ctx: AuthorContext;
		}) => peopleRepository().createEvacueeWithScreening(input, screening, ctx),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: auditLogKeys.all });
			queryClient.invalidateQueries({ queryKey: peopleKeys.evacuees() });
			queryClient.invalidateQueries({ queryKey: peopleKeys.screenings() });
			queryClient.invalidateQueries({ queryKey: peopleKeys.medicals() });
		}
	}));
};

export const useUpdateEvacuee = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: (evacuee: Evacuee) => peopleRepository().updateEvacuee(evacuee),
		onSuccess: (evacuee) => {
			queryClient.invalidateQueries({ queryKey: auditLogKeys.all });
			queryClient.invalidateQueries({ queryKey: peopleKeys.evacuees() });
			queryClient.invalidateQueries({ queryKey: peopleKeys.evacuee(evacuee._id) });
			queryClient.invalidateQueries({ queryKey: peopleKeys.households() });
		}
	}));
};

export const usePatchEvacuee = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({ id, patch }: { id: string; patch: EvacueePatch }) =>
			peopleRepository().patchEvacuee(id, patch),
		onSuccess: (evacuee) => {
			queryClient.invalidateQueries({ queryKey: auditLogKeys.all });
			queryClient.invalidateQueries({ queryKey: peopleKeys.evacuees() });
			queryClient.invalidateQueries({ queryKey: peopleKeys.evacuee(evacuee._id) });
			queryClient.invalidateQueries({ queryKey: peopleKeys.households() });
		}
	}));
};

export const useSetSearchVisibility = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({
			evacueeId,
			visible,
			ctx
		}: {
			evacueeId: string;
			visible: boolean;
			ctx: AuthorContext;
		}) => peopleRepository().setSearchVisibility(evacueeId, visible, ctx),
		onSettled: (_saved, _err, { evacueeId }) => {
			queryClient.invalidateQueries({ queryKey: auditLogKeys.all });
			queryClient.invalidateQueries({ queryKey: peopleKeys.evacuees() });
			queryClient.invalidateQueries({ queryKey: peopleKeys.evacuee(evacueeId) });
		}
	}));
};

export const useCheckInEvacuee = () => {
	const qc = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({ evacuee, ctx, zone }: { evacuee: Evacuee; ctx: AuthorContext; zone: string }) =>
			withStationLogWarning((stationLog) =>
				peopleRepository().checkInEvacuee(evacuee, ctx, zone, stationLog)
			),
		// onSettled: the evacuee doc may be saved even when the household refresh then 409s
		onSettled: (_updated, _err, { evacuee }) => {
			qc.invalidateQueries({ queryKey: auditLogKeys.all });
			qc.invalidateQueries({ queryKey: [...peopleKeys.all, 'evacuees'] });
			qc.invalidateQueries({ queryKey: peopleKeys.evacuee(evacuee._id) });
			qc.invalidateQueries({ queryKey: peopleKeys.households() });
			qc.invalidateQueries({ queryKey: peopleKeys.movements() });
		}
	}));
};

export const useCheckOutEvacuee = () => {
	const qc = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({
			evacuee,
			ctx,
			reason,
			notes
		}: {
			evacuee: Evacuee;
			ctx: AuthorContext;
			reason?: string;
			notes?: string;
		}) => peopleRepository().checkOutEvacuee(evacuee, ctx, { reason, notes }),
		onSuccess: (updated) => {
			qc.invalidateQueries({ queryKey: auditLogKeys.all });
			qc.invalidateQueries({ queryKey: [...peopleKeys.all, 'evacuees'] });
			qc.invalidateQueries({ queryKey: peopleKeys.evacuee(updated._id) });
			qc.invalidateQueries({ queryKey: peopleKeys.movements() });
			qc.invalidateQueries({ queryKey: peopleKeys.households() });
		}
	}));
};

export const useConfirmRoom = () => {
	const qc = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({ evacuee, ctx }: { evacuee: Evacuee; ctx: AuthorContext }) =>
			peopleRepository().confirmRoom(evacuee, ctx),
		onSettled: (_updated, _err, { evacuee }) => {
			qc.invalidateQueries({ queryKey: auditLogKeys.all });
			qc.invalidateQueries({ queryKey: [...peopleKeys.all, 'evacuees'] });
			qc.invalidateQueries({ queryKey: peopleKeys.evacuee(evacuee._id) });
			qc.invalidateQueries({ queryKey: peopleKeys.movements() });
			qc.invalidateQueries({ queryKey: peopleKeys.households() });
		}
	}));
};

export const useConfirmRoomForHousehold = () => {
	const qc = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({
			householdId,
			evacuees,
			ctx
		}: {
			householdId: string;
			evacuees: readonly Evacuee[];
			ctx: AuthorContext;
		}) => peopleRepository().confirmRoomForHousehold(householdId, evacuees, ctx),
		onSettled: (_confirmed, _err, { householdId, evacuees }) => {
			qc.invalidateQueries({ queryKey: auditLogKeys.all });
			qc.invalidateQueries({ queryKey: [...peopleKeys.all, 'evacuees'] });
			for (const member of evacuees) {
				if (member.household_id === householdId) {
					qc.invalidateQueries({ queryKey: peopleKeys.evacuee(member._id) });
				}
			}
			qc.invalidateQueries({ queryKey: peopleKeys.movements() });
			qc.invalidateQueries({ queryKey: peopleKeys.households() });
		}
	}));
};

export const useChangeEvacueeZone = () => {
	const qc = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({ evacuee, ctx, zone }: { evacuee: Evacuee; ctx: AuthorContext; zone: string }) =>
			peopleRepository().changeEvacueeZone(evacuee, ctx, zone),
		onSettled: (_updated, _err, { evacuee }) => {
			qc.invalidateQueries({ queryKey: auditLogKeys.all });
			qc.invalidateQueries({ queryKey: [...peopleKeys.all, 'evacuees'] });
			qc.invalidateQueries({ queryKey: peopleKeys.evacuee(evacuee._id) });
			qc.invalidateQueries({ queryKey: peopleKeys.movements() });
			qc.invalidateQueries({ queryKey: peopleKeys.households() });
		}
	}));
};

export const useChangeHouseholdZone = () => {
	const qc = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({
			householdId,
			ctx,
			zone
		}: {
			householdId: string;
			ctx: AuthorContext;
			zone: string;
		}) => peopleRepository().changeHouseholdZone(householdId, ctx, zone),
		// Settled, not success: a partly failed move has still moved some people.
		onSettled: () => {
			qc.invalidateQueries({ queryKey: auditLogKeys.all });
			qc.invalidateQueries({ queryKey: peopleKeys.evacuees() });
			qc.invalidateQueries({ queryKey: [...peopleKeys.all, 'evacuee'] });
			qc.invalidateQueries({ queryKey: peopleKeys.movements() });
			qc.invalidateQueries({ queryKey: peopleKeys.households() });
		}
	}));
};

export const useRecordMovement = () => {
	const qc = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({
			evacuee,
			action,
			ctx,
			reason
		}: {
			evacuee: Evacuee;
			action: Exclude<MovementAction, 'check_in' | 'check_out' | 'confirm_room' | 'revert_status'>;
			ctx: AuthorContext;
			reason?: string;
		}) =>
			peopleRepository().recordMovement(
				evacuee,
				action,
				ctx,
				reason !== undefined ? { reason } : undefined
			),
		onSuccess: (updated) => {
			qc.invalidateQueries({ queryKey: auditLogKeys.all });
			qc.invalidateQueries({ queryKey: [...peopleKeys.all, 'evacuees'] });
			qc.invalidateQueries({ queryKey: peopleKeys.evacuee(updated._id) });
			qc.invalidateQueries({ queryKey: peopleKeys.movements() });
			qc.invalidateQueries({ queryKey: peopleKeys.households() });
		}
	}));
};

export const useRevertEvacueeStatus = () => {
	const qc = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({
			evacuee,
			ctx,
			toStatus,
			reason,
			zone
		}: {
			evacuee: Evacuee;
			ctx: AuthorContext;
			toStatus: StayStatus;
			reason: string;
			/** Required when `toStatus` is in-shelter and the stay has no zone. */
			zone?: string | null;
		}) => peopleRepository().revertEvacueeStatus(evacuee, ctx, toStatus, reason, { zone }),
		onSuccess: (updated) => {
			qc.invalidateQueries({ queryKey: auditLogKeys.all });
			qc.invalidateQueries({ queryKey: [...peopleKeys.all, 'evacuees'] });
			qc.invalidateQueries({ queryKey: peopleKeys.evacuee(updated._id) });
			qc.invalidateQueries({ queryKey: peopleKeys.movements() });
			qc.invalidateQueries({ queryKey: peopleKeys.households() });
		}
	}));
};

/**
 * Couch-only one-shot lookup (shelter SoR). Prefer {@link lookupFederatedByScanCode}
 * for scanners that must also resolve unassigned ticket QR codes.
 * Always hits Couch (bypasses TanStack staleTime cache for scan misses).
 */
export async function lookupEvacueeByScanCode(
	queryClient: QueryClient,
	code: string
): Promise<Evacuee | null> {
	const token = extractScanLookupToken(code);
	if (!token) return null;

	const lookupId = toCouchEvacueeId(token);
	const repo = peopleRepository();

	try {
		const byId = await repo.getEvacuee(lookupId);
		if (byId) {
			queryClient.setQueryData(peopleKeys.evacuee(byId._id), byId);
			void queryClient.invalidateQueries({ queryKey: peopleKeys.evacuees() });
			return byId;
		}
	} catch {
		// Ignore direct ID fetch errors and fall through to search.
	}

	const matches = await repo.searchEvacuees(token);
	const hit = matches[0] ?? null;
	if (hit) {
		queryClient.setQueryData(peopleKeys.evacuee(hit._id), hit);
		void queryClient.invalidateQueries({ queryKey: peopleKeys.evacuees() });
	}
	return hit;
}

export {
	lookupFederatedByScanCode,
	lookupFederatedByScanCodeWithDeps,
	type FederatedScanHit,
	type FederatedScanCouchHit,
	type FederatedScanUnassignedHit,
	type FederatedScanRejectedHit,
	type FederatedScanLookupDeps
} from './federated-scan-lookup';

export const useHouseholds = () =>
	createQuery(() => ({
		queryKey: peopleKeys.households(),
		queryFn: () => peopleRepository().listHouseholds()
	}));

export const useHousehold = (id: () => string, enabled: () => boolean = () => true) =>
	createQuery(() => ({
		queryKey: peopleKeys.household(id()),
		queryFn: () => peopleRepository().getHousehold(id()),
		enabled: enabled() && !!id()
	}));

/** Like `useHousehold`, but a merged family gives the one it ended up in. */
export const useOpenHousehold = (id: () => string, enabled: () => boolean = () => true) =>
	createQuery(() => ({
		queryKey: [...peopleKeys.household(id()), 'open'],
		queryFn: () => peopleRepository().getOpenHousehold(id()),
		enabled: enabled() && !!id()
	}));

export const useHouseholdsPaginated = (
	page: () => number,
	pageSize: () => number,
	search?: () => string,
	labels?: () => HouseholdSearchLabels,
	filters?: () => HouseholdFilters
) =>
	createQuery(() => ({
		queryKey: peopleKeys.householdsPaginated(
			page(),
			pageSize(),
			search?.() ?? '',
			labels ? JSON.stringify(labels()) : '',
			filters ? JSON.stringify(filters()) : ''
		),
		queryFn: () =>
			peopleRepository().listHouseholdsPaginated(
				page(),
				pageSize(),
				search?.(),
				labels?.(),
				filters?.()
			) as Promise<PaginatedResult<Household>>
	}));

export const listMatchingEvacueeIds = (search?: string, filters?: EvacueeFilters) =>
	peopleRepository().listMatchingEvacueeIds(search, filters);

export const listMatchingHouseholdIds = (
	search?: string,
	labels?: HouseholdSearchLabels,
	filters?: HouseholdFilters
) => peopleRepository().listMatchingHouseholdIds(search, labels, filters);

export const listCancellableEvacueeIds = (ids: readonly string[]) =>
	peopleRepository().listCancellableEvacueeIds(ids);

export const listCancellableHouseholdIds = (ids: readonly string[]) =>
	peopleRepository().listCancellableHouseholdIds(ids);

export const useCreateHousehold = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({ input, ctx }: { input: HouseholdInput; ctx: AuthorContext }) =>
			peopleRepository().createHousehold(input, ctx),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: peopleKeys.households() });
		}
	}));
};

/** Unified multi-person family registration (#249). */
export const useCreateFamilyRegistration = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({
			input,
			ctx,
			channel = 'onsite',
			ids,
			consent = null,
			stationStartedAt
		}: {
			input: UnifiedRegistrationInput;
			ctx: AuthorContext;
			channel?: UnifiedRegistrationChannel;
			ids?: UlidReservation;
			consent?: RegistrationConsent | null;
			/** Station 1 walk-in form-open time (ISO) — turns on the station_log start + complete. */
			stationStartedAt?: string;
		}) =>
			withStationLogWarning(
				(stationLog) =>
					peopleRepository().createFamilyRegistration(
						input,
						ctx,
						channel,
						ids,
						consent,
						stationLog
					),
				{ startedAt: stationStartedAt }
			),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: auditLogKeys.all });
			queryClient.invalidateQueries({ queryKey: peopleKeys.evacuees() });
			queryClient.invalidateQueries({ queryKey: peopleKeys.households() });
			queryClient.invalidateQueries({ queryKey: peopleKeys.medicals() });
		}
	}));
};

/** Station 1 Unified Report-in: update household & members, promote arriving (#249). */
export const useSubmitFamilyReportIn = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({
			stationStartedAt,
			...payload
		}: FamilyReportInPayload & {
			/** Station 1 report-in form-open time (ISO) — turns on the station_log start + complete. */
			stationStartedAt?: string;
		}) =>
			withStationLogWarning(
				(stationLog) => peopleRepository().submitFamilyReportIn(payload, stationLog),
				{ startedAt: stationStartedAt }
			),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: auditLogKeys.all });
			queryClient.invalidateQueries({ queryKey: peopleKeys.evacuees() });
			queryClient.invalidateQueries({ queryKey: peopleKeys.households() });
			queryClient.invalidateQueries({ queryKey: peopleKeys.medicals() });
		}
	}));
};

export const useMergeHouseholds = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({
			sourceHouseholdId,
			targetHouseholdId,
			ctx
		}: {
			sourceHouseholdId: string;
			targetHouseholdId: string;
			ctx: AuthorContext;
		}) => peopleRepository().mergeHouseholds(sourceHouseholdId, targetHouseholdId, ctx),
		// Settled, not success: a merge that failed part way has still moved some people.
		onSettled: () => {
			queryClient.invalidateQueries({ queryKey: auditLogKeys.all });
			queryClient.invalidateQueries({ queryKey: peopleKeys.evacuees() });
			queryClient.invalidateQueries({ queryKey: [...peopleKeys.all, 'evacuee'] });
			queryClient.invalidateQueries({ queryKey: peopleKeys.households() });
		}
	}));
};

export const useUpdateHousehold = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: (household: Household) => peopleRepository().updateHousehold(household),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: auditLogKeys.all });
			queryClient.invalidateQueries({ queryKey: peopleKeys.households() });
		}
	}));
};

export const usePatchHousehold = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({ id, patch }: { id: string; patch: HouseholdPatch }) =>
			peopleRepository().patchHousehold(id, patch),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: auditLogKeys.all });
			queryClient.invalidateQueries({ queryKey: peopleKeys.households() });
		}
	}));
};

export const useCancelPreRegistration = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({ householdId, ctx }: { householdId: string; ctx: AuthorContext }) => {
			if (!canCancelHold(authStore.user?.roles ?? [])) {
				throw new Error('ไม่มีสิทธิ์ยกเลิกการลงทะเบียนล่วงหน้า');
			}
			return peopleRepository().cancelPreRegistration(householdId, ctx);
		},
		// Also after a failure: people are saved one by one, so some may have changed.
		onSettled: () => {
			queryClient.invalidateQueries({ queryKey: auditLogKeys.all });
			queryClient.invalidateQueries({ queryKey: peopleKeys.households() });
			queryClient.invalidateQueries({ queryKey: peopleKeys.evacuees() });
			queryClient.invalidateQueries({ queryKey: [...peopleKeys.all, 'evacuee'] });
		}
	}));
};

export const useCancelEvacueePreRegistration = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({ evacueeId, ctx }: { evacueeId: string; ctx: AuthorContext }) => {
			if (!canCancelHold(authStore.user?.roles ?? [])) {
				throw new Error('ไม่มีสิทธิ์ยกเลิกการลงทะเบียนล่วงหน้า');
			}
			return peopleRepository().cancelEvacueePreRegistration(evacueeId, ctx);
		},
		onSettled: (_data, _error, variables) => {
			queryClient.invalidateQueries({ queryKey: auditLogKeys.all });
			queryClient.invalidateQueries({ queryKey: peopleKeys.evacuees() });
			queryClient.invalidateQueries({ queryKey: peopleKeys.evacuee(variables.evacueeId) });
			queryClient.invalidateQueries({ queryKey: peopleKeys.households() });
		}
	}));
};

export const useCreateScreening = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({ input, ctx }: { input: ScreeningInput; ctx: AuthorContext }) =>
			peopleRepository().createScreening(input, ctx),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: peopleKeys.screenings() });
			queryClient.invalidateQueries({ queryKey: [...peopleKeys.all, 'pending-screening'] });
		}
	}));
};

export const useRecordMedicalScreening = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({
			input,
			ctx
		}: {
			input: {
				screening: ScreeningInput;
				zone?: string | null;
				checkIn?: boolean;
				medical?: MedicalInput;
				vulnerable_groups?: string[];
				special_needs?: string[];
			};
			ctx: AuthorContext;
		}) =>
			withStationLogWarning((stationLog) =>
				peopleRepository().recordMedicalScreening(input, ctx, stationLog)
			),
		onSuccess: (_data, variables) => {
			queryClient.invalidateQueries({ queryKey: auditLogKeys.all });
			queryClient.invalidateQueries({ queryKey: [...peopleKeys.all, 'pending-screening'] });
			queryClient.invalidateQueries({ queryKey: ['pendingScreening'] });
			queryClient.invalidateQueries({ queryKey: [...peopleKeys.all, 'evacuees'] });
			queryClient.invalidateQueries({ queryKey: ['evacuees'] });
			queryClient.invalidateQueries({
				queryKey: peopleKeys.evacuee(variables.input.screening.evacuee_id)
			});
			queryClient.invalidateQueries({ queryKey: ['dashboard', 'occupancy'] });
			queryClient.invalidateQueries({ queryKey: ['shelterOccupancy'] });
			queryClient.invalidateQueries({ queryKey: [...peopleKeys.all, 'screenings'] });
			queryClient.invalidateQueries({ queryKey: ['latest_screening'] });
			queryClient.invalidateQueries({ queryKey: peopleKeys.movements() });
			queryClient.invalidateQueries({ queryKey: peopleKeys.households() });
			queryClient.invalidateQueries({ queryKey: peopleKeys.medicals() });
		}
	}));
};

export const useCreateMedical = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({ input, ctx }: { input: MedicalInput; ctx: AuthorContext }) =>
			peopleRepository().createMedical(input, ctx),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: auditLogKeys.all });
			queryClient.invalidateQueries({ queryKey: peopleKeys.medicals() });
		}
	}));
};

export const useUpdateMedical = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: (medical: Medical) => peopleRepository().updateMedical(medical),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: auditLogKeys.all });
			queryClient.invalidateQueries({ queryKey: peopleKeys.medicals() });
		}
	}));
};

export const usePatchMedical = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({ id, patch }: { id: string; patch: MedicalPatch }) =>
			peopleRepository().patchMedical(id, patch),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: auditLogKeys.all });
			queryClient.invalidateQueries({ queryKey: peopleKeys.medicals() });
		}
	}));
};

export const useDeleteMedical = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: (id: string) => peopleRepository().deleteMedical(id),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: auditLogKeys.all });
			queryClient.invalidateQueries({ queryKey: peopleKeys.medicals() });
		}
	}));
};

export const useMedicals = () =>
	createQuery(() => ({
		queryKey: peopleKeys.medicals(),
		queryFn: () => peopleRepository().listMedicals()
	}));

export const useMedicalByEvacuee = (id: () => string, enabled: () => boolean = () => true) =>
	createQuery(() => ({
		queryKey: peopleKeys.medicalByEvacuee(id()),
		queryFn: () => peopleRepository().getMedicalByEvacuee(id()),
		enabled: enabled() && !!id()
	}));

export const useMovements = () =>
	createQuery(() => ({
		queryKey: peopleKeys.movements(),
		queryFn: () => peopleRepository().listMovements()
	}));

export const useMovementsByEvacuee = (id: () => string, enabled: () => boolean = () => true) =>
	createQuery(() => ({
		queryKey: peopleKeys.movementsByEvacuee(id()),
		queryFn: () => peopleRepository().listMovementsByEvacuee(id()),
		enabled: enabled() && !!id()
	}));

export const useScreenings = (enabled: () => boolean = () => true) =>
	createQuery(() => ({
		queryKey: peopleKeys.screenings(),
		queryFn: () => peopleRepository().listScreenings(),
		enabled: enabled()
	}));

export const useScreeningsByEvacuee = (id: () => string, enabled: () => boolean = () => true) =>
	createQuery(() => ({
		queryKey: peopleKeys.screeningsByEvacuee(id()),
		queryFn: () => peopleRepository().listScreeningsByEvacuee(id()),
		enabled: enabled() && !!id()
	}));

export const useHouseholdMembers = (
	householdId: () => string | undefined,
	enabled: () => boolean = () => true
) =>
	createQuery(() => ({
		queryKey: peopleKeys.householdMembers(householdId() ?? ''),
		queryFn: () => peopleRepository().listHouseholdMembers(householdId() ?? ''),
		enabled: enabled() && !!householdId()
	}));

export function startPeopleLiveQuery(queryClient: QueryClient): SubscribeDataChangesHandle {
	return subscribeDataChanges(queryClient, getShelterDb, (type) => {
		if (type === 'evacuee') {
			return [
				[...peopleKeys.all, 'evacuees'],
				[...peopleKeys.all, 'pending-screening']
			];
		}
		if (type === 'household') {
			return [[...peopleKeys.all, 'households']];
		}
		if (type === 'medical') {
			return [peopleKeys.medicals()];
		}
		if (type === 'movement') {
			return [peopleKeys.movements(), [...peopleKeys.all, 'pending-screening']];
		}
		if (type === 'screening') {
			return [peopleKeys.screenings(), [...peopleKeys.all, 'pending-screening']];
		}
		return [];
	});
}
