import type { UlidReservation } from '$lib/db/ulid-reservation';
import type { AuthorContext } from '$lib/db/model';
import type { PaginatedResult } from '$lib/db/repository';
import type {
	CheckoutDestination,
	Evacuee,
	EvacueeInput,
	Household,
	HouseholdZoneMovePlan,
	HouseholdInput,
	HouseholdStatus,
	Screening,
	ScreeningInput,
	Medical,
	MedicalInput,
	Movement,
	MovementAction,
	StayStatus
} from '../domain/people';
import type { EvacueeSearchCursor, EvacueeSearchPage } from '../domain/evacuee-search';
import type { StationNumber } from '../domain/station-log';
import type { EvacueeSort } from '../domain/evacuee-sort';
import type {
	FamilyReportInPayload,
	RegistrationConsent,
	UnifiedRegistrationChannel,
	UnifiedRegistrationInput
} from '../domain/unified-registration';

/**
 * Options for the repository methods that also append `station_log` docs (CR-192).
 * The log write is best-effort: it never fails the station action, and the caller learns
 * about a failure only through `onStationLogError`.
 */
export type StationLogWriteOptions = {
	/** Called when the station_log write failed although the station action itself succeeded. */
	onStationLogError?: (error: unknown) => void;
	/**
	 * Station 1 forms only (report-in, walk-in): when the form was opened. Its presence turns on
	 * writing a `start` (occurred_at = this time) plus a `complete` for every saved member.
	 */
	startedAt?: string;
};

export type HouseholdSearchLabels = {
	municipalityZone: Record<string, string>;
	community: Record<string, string>;
};

export type EvacueeFilters = {
	/** Vulnerable-group code (`evacuee.vulnerable_groups`); legacy filter key name. */
	specialNeed?: string;
	zone?: string;
	status?: StayStatus;
};

export type HouseholdFilters = {
	status?: HouseholdStatus;
};

export type EvacueePatch = Partial<
	Pick<
		Evacuee,
		| 'first_name'
		| 'last_name'
		| 'nickname'
		| 'birth_year'
		| 'age'
		| 'gender'
		| 'phone'
		| 'person_id'
		| 'country'
		| 'religion'
		| 'religion_other'
		| 'photo'
		| 'special_needs'
		| 'vulnerable_groups'
		| 'disability_other_detail'
		| 'emergency_contact'
		| 'household_id'
		| 'current_stay'
	>
>;

export type HouseholdPatch = Partial<
	Pick<
		Household,
		| 'head_evacuee_id'
		| 'address_no'
		| 'village_no'
		| 'subdistrict'
		| 'district'
		| 'province'
		| 'postal_code'
		| 'housing_type'
		| 'residence_landmark'
		| 'municipality_zone'
		| 'community'
		| 'vehicles'
		| 'assets'
		| 'pets'
	>
>;

export type MedicalPatch = Partial<
	Pick<Medical, 'blood_group' | 'conditions' | 'medications' | 'allergies' | 'track' | 'notes'>
>;

export type HouseholdZoneMoveResult = {
	moved: Evacuee[];
	skipped: HouseholdZoneMovePlan['skipped'];
	failed: { evacuee: Evacuee; error: unknown }[];
};

/**
 * Persistence contract for the `people` feature. The application layer depends
 * on this interface — never on CouchDB directly — so the store can be swapped
 * (in-memory in tests) without touching queries or UI.
 *
 * Writes go to the active central CouchDB endpoint. The ULID minted by the factory is the
 * idempotency key. Conflict resolution beyond append-only retry is a central
 * repair job (data-model.md §5) — do not merge here.
 */
export interface PeopleRepository {
	/** Mint an evacuee from form input + author context and persist it. */
	createEvacuee(input: EvacueeInput, ctx: AuthorContext): Promise<Evacuee>;
	/** Every evacuee in this shelter database. */
	listEvacuees(): Promise<Evacuee[]>;
	/** Members linked to one household, resolved through the household_id Mango index. */
	listHouseholdMembers(householdId: string): Promise<Evacuee[]>;
	/**
	 * Evacuees whose `emergency_contact.phone` equals `phone` (Mango selector on the
	 * `evacuee-type-emergency-phone-idx` index). The phone is normalised first; blank → `[]`.
	 * Includes the evacuee that owns the phone, so callers exclude themselves.
	 */
	listByEmergencyContactPhone(phone: string): Promise<Evacuee[]>;
	/**
	 * Paginated list of evacuees — optional `search` filters before paging. `sort` defaults to
	 * newest-registered first (#1061).
	 */
	listEvacueesPaginated(
		page: number,
		pageSize: number,
		search?: string,
		filters?: EvacueeFilters,
		sort?: EvacueeSort
	): Promise<PaginatedResult<Evacuee>>;
	/** One evacuee by `_id`, or `null` when absent. */
	getEvacuee(id: string): Promise<Evacuee | null>;
	/** Persist an edited evacuee (LWW: bumps `updated_at`). */
	updateEvacuee(evacuee: Evacuee): Promise<Evacuee>;
	/** Merge section-owned evacuee fields into the latest persisted revision. */
	patchEvacuee(id: string, patch: EvacueePatch): Promise<Evacuee>;
	/**
	 * Show or hide a person in the relative search at the person's request (T-40). Writes the
	 * evacuee and its `privacy_change` audit entry in one request and throws when either fails.
	 * It re-reads the evacuee first, so a `_rev` conflict only happens in the short gap before
	 * `_bulk_docs`. Resolves to `null` when the visibility already matches.
	 */
	setSearchVisibility(
		evacueeId: string,
		visible: boolean,
		ctx: AuthorContext
	): Promise<Evacuee | null>;
	/** Mint a household from form input + author context and persist it. */
	createHousehold(input: HouseholdInput, ctx: AuthorContext): Promise<Household>;
	/** Every household in this shelter database. */
	listHouseholds(): Promise<Household[]>;
	/** Paginated list of households — optional `search` / `filters` before paging. */
	listHouseholdsPaginated(
		page: number,
		pageSize: number,
		search?: string,
		labels?: HouseholdSearchLabels,
		filters?: HouseholdFilters
	): Promise<PaginatedResult<Household>>;
	/**
	 * All household `_id`s matching the same search/filter criteria as
	 * {@link listHouseholdsPaginated} (no paging) — used for select-all-matching.
	 */
	listMatchingHouseholdIds(
		search?: string,
		labels?: HouseholdSearchLabels,
		filters?: HouseholdFilters
	): Promise<string[]>;
	/**
	 * All evacuee `_id`s matching the same search/filter criteria as
	 * {@link listEvacueesPaginated} (no paging) — used for select-all-matching.
	 */
	listMatchingEvacueeIds(search?: string, filters?: EvacueeFilters): Promise<string[]>;
	/**
	 * The subset of `ids` whose evacuee may still be hold-cancelled (D-HOLD-CANCEL). Lets a bulk
	 * cancel skip rows it already knows will be rejected, including rows selected on another page.
	 */
	listCancellableEvacueeIds(ids: readonly string[]): Promise<string[]>;
	/** The subset of `ids` whose household may still be hold-cancelled (D-HOLD-CANCEL). */
	listCancellableHouseholdIds(ids: readonly string[]): Promise<string[]>;
	/** One household by `_id`, or `null` when absent. */
	getHousehold(id: string): Promise<Household | null>;
	/** The family itself, or the one it ended up in when it has been merged (CR-112 A1-7). */
	getOpenHousehold(id: string): Promise<Household | null>;
	/** Persist an edited household (LWW: bumps `updated_at`). */
	updateHousehold(household: Household): Promise<Household>;
	/** Merge section-owned household fields into the latest persisted revision. */
	patchHousehold(id: string, patch: HouseholdPatch): Promise<Household>;

	/** Search evacuees by name, phone, or national ID. */
	searchEvacuees(query: string): Promise<Evacuee[]>;
	/**
	 * Run several searches against a single evacuee scan — the walk-in
	 * duplicate check across every member card. Keyed by the trimmed query.
	 */
	searchEvacueesMany(queries: readonly string[]): Promise<Map<string, Evacuee[]>>;
	/**
	 * Server-side (Mango) staff search, paged by CouchDB bookmark — never loads the shelter.
	 * Pass the previous page's `nextCursor` to continue; `nextCursor: null` means exhausted.
	 */
	searchEvacueesPage(
		query: string,
		opts?: { cursor?: EvacueeSearchCursor | null; pageSize?: number }
	): Promise<EvacueeSearchPage>;

	/** Mint a screening from input + author context and persist it. */
	createScreening(input: ScreeningInput, ctx: AuthorContext): Promise<Screening>;
	/**
	 * Create evacuee (+ optional medical) then screening as one save unit.
	 * On screening failure, deletes medicals and the evacuee created in this call
	 * so the wizard does not leave orphan `pre_registered` people.
	 */
	createEvacueeWithScreening(
		input: EvacueeInput,
		screening: Omit<ScreeningInput, 'evacuee_id'> & { evacuee_id?: string },
		ctx: AuthorContext
	): Promise<{ evacuee: Evacuee; screening: Screening }>;
	/**
	 * Record a medical screening evaluation and optionally check in the evacuee to a zone.
	 * When checkIn is true and zone is provided, triggers check-in movement (arriving -> active).
	 */
	recordMedicalScreening(
		input: {
			screening: ScreeningInput;
			zone?: string | null;
			checkIn?: boolean;
			medical?: MedicalInput;
			/** When set, patches the evacuee alongside the screening record (Station 2 VG confirm). */
			vulnerable_groups?: string[];
			/** When set, patches the evacuee alongside the screening record (Station 2 additional needs). */
			special_needs?: string[];
		},
		ctx: AuthorContext,
		/** CR-192: also appends the Station 2 `complete` (and Station 3 when checking in). */
		stationLog?: StationLogWriteOptions
	): Promise<{ screening: Screening; evacuee?: Evacuee; medical?: Medical }>;
	/**
	 * Compensate a failed registration unit: remove medicals for the evacuee,
	 * then the evacuee. Screening/movement are append-only and are not deleted.
	 */
	compensateFailedEvacueeRegistration(evacueeId: string): Promise<void>;
	/**
	 * Remove a household created in a failed registration submit when it still
	 * has no members (arriving / pre_registered only).
	 */
	compensateFailedHouseholdCreate(householdId: string): Promise<void>;
	/** Mint a medical record from input + author context and persist it. */
	createMedical(input: MedicalInput, ctx: AuthorContext): Promise<Medical>;
	/** Every medical record in this shelter database. */
	listMedicals(): Promise<Medical[]>;
	/** Persist an edited medical record (LWW: bumps `updated_at`). */
	updateMedical(medical: Medical): Promise<Medical>;
	/** Merge section-owned medical fields into the latest persisted revision. */
	patchMedical(id: string, patch: MedicalPatch): Promise<Medical>;
	/** Remove a medical record, used to compensate a failed multi-document health save. */
	deleteMedical(id: string): Promise<void>;
	/** This evacuee's medical record via the evacuee_id Mango index, or `null` when absent. */
	getMedicalByEvacuee(evacueeId: string): Promise<Medical | null>;
	/**
	 * Backfill Import (#1399): persist the already-built historical `movement` docs and the
	 * evacuees' resulting `current_stay`, then re-derive the household status. Unlike
	 * `checkInEvacuee` / `checkOutEvacuee` the movements keep their own `occurred_at` — the real
	 * arrival/departure time — and no transition guard runs (the stay is reconstructed, not driven).
	 */
	applyBackfilledStays(
		householdId: string,
		entries: { evacuee: Evacuee; movements: Movement[] }[],
		/** Set only when the derived household status ends up `checked_out` with no destination yet. */
		checkoutDestination?: CheckoutDestination | null
	): Promise<void>;
	/** Every movement record in this shelter database. */
	listMovements(): Promise<Movement[]>;
	/** This evacuee's movement history, resolved through the evacuee_id Mango index. */
	listMovementsByEvacuee(evacueeId: string): Promise<Movement[]>;
	/** Every screening record in this shelter database. */
	listScreenings(): Promise<Screening[]>;
	/** This evacuee's screening records, resolved through the evacuee_id Mango index. */
	listScreeningsByEvacuee(evacueeId: string): Promise<Screening[]>;
	/** Evacuees awaiting medical screening in the shelter (arriving or pre_registered without screening doc). */
	getPendingScreeningEvacuees(shelterCode?: string): Promise<Evacuee[]>;

	/**
	 * Record a check-in movement and apply it to the evacuee's `current_stay`.
	 * Writes the append-only `movement` doc first, then the updated evacuee —
	 * this is the only path that flips occupancy to `active` (T-06).
	 */
	checkInEvacuee(
		evacuee: Evacuee,
		ctx: AuthorContext,
		zone: string,
		/** CR-192: appends the Station 3 `complete` when the evacuee was `arriving` (zoning). */
		stationLog?: StationLogWriteOptions
	): Promise<Evacuee>;
	/**
	 * CR-192 FR-STL-13: append a staff Station 2/3 `start` when the evacuee opens the screening /
	 * zoning page. Idempotent — skipped when a `start` with no later `complete` younger than the
	 * stale window already exists. Resolves `true` when a doc was written, `false` when skipped.
	 * Rejects when the write (or the lookup) fails; callers treat that as best-effort.
	 */
	recordStationStart(
		evacueeId: string,
		station: StationNumber,
		ctx: AuthorContext
	): Promise<boolean>;
	/**
	 * Record a check-out movement and apply it to the evacuee's `current_stay`.
	 * Writes the append-only `movement` doc first, then the updated evacuee —
	 * this is the only path that flips occupancy to `checked_out` (T-06).
	 */
	checkOutEvacuee(
		evacuee: Evacuee,
		ctx: AuthorContext,
		opts?: { reason?: string; notes?: string }
	): Promise<Evacuee>;
	confirmRoom(evacuee: Evacuee, ctx: AuthorContext): Promise<Evacuee>;
	confirmRoomForHousehold(
		householdId: string,
		evacuees: readonly Evacuee[],
		ctx: AuthorContext
	): Promise<Evacuee[]>;
	/**
	 * Record a `zone_change` movement while staying `active` (CR-106 Station 3 rezone).
	 * Requires a non-empty destination zone.
	 */
	changeEvacueeZone(evacuee: Evacuee, ctx: AuthorContext, zone: string): Promise<Evacuee>;
	/**
	 * Rezone every member who can move, one `zone_change` movement each (CR-106 FR-16). One
	 * person failing does not stop the others; calling again moves only those still elsewhere.
	 */
	changeHouseholdZone(
		householdId: string,
		ctx: AuthorContext,
		zone: string
	): Promise<HouseholdZoneMoveResult>;
	/**
	 * Record any other movement action and apply it to the evacuee's `current_stay`.
	 * Writes the append-only `movement` doc first, then the updated evacuee — the
	 * source of truth for `current_stay` is always the movement stream (schema.md
	 * §1.1), never a direct patch. `check_in`/`check_out` go through their own
	 * dedicated methods above (they carry extra household side effects).
	 */
	recordMovement(
		evacuee: Evacuee,
		action: Exclude<MovementAction, 'check_in' | 'check_out' | 'confirm_room' | 'revert_status'>,
		ctx: AuthorContext,
		opts?: { reason?: string }
	): Promise<Evacuee>;
	/**
	 * Manual stay-status override to any other status via a `revert_status` movement (nonempty
	 * `reason` required; zone cleared for pre_registered / arriving / cancelled, `opts.zone`
	 * required for an in-shelter target when the stay has none). CR-262 A1.
	 */
	revertEvacueeStatus(
		evacuee: Evacuee,
		ctx: AuthorContext,
		toStatus: StayStatus,
		reason: string,
		opts?: { zone?: string | null }
	): Promise<Evacuee>;
	/**
	 * Cancel a pre-registered household: set household → `cancelled` and cascade
	 * member stays that are still `pre_registered` → `cancelled` (CR-070).
	 * Persists an actor-attributed audit entry.
	 */
	cancelPreRegistration(householdId: string, ctx: AuthorContext): Promise<void>;
	/**
	 * Cancel a single evacuee's pre-registration stay → `cancelled`.
	 * If the linked household is still `pre_registered` and no members remain
	 * with stay `pre_registered`, cancel the household too.
	 */
	cancelEvacueePreRegistration(evacueeId: string, ctx: AuthorContext): Promise<void>;
	/**
	 * Station 1 Report-in: promote `pre_registered` → `arriving` with zone null.
	 * Does not create a screening document and does not assign a zone.
	 */
	promoteReportIn(evacueeId: string): Promise<Evacuee>;
	/**
	 * Unified multi-person registration (#249): persist 1 Household + N Evacuees.
	 * Member[0] becomes `head_evacuee_id`. Best-effort compensation on failure.
	 */
	createFamilyRegistration(
		input: UnifiedRegistrationInput,
		ctx: AuthorContext,
		channel?: UnifiedRegistrationChannel,
		/** Reuse across retries of the same input so a resubmit cannot mint a second family. */
		ids?: UlidReservation,
		consent?: RegistrationConsent | null,
		/** CR-192: with `startedAt`, appends Station 1 `start` + `complete` per created member. */
		stationLog?: StationLogWriteOptions
	): Promise<{
		household: Household;
		members: Evacuee[];
	}>;
	/**
	 * Station 1 Report-in for a family (#249 unified flow):
	 * Updates existing household, updates existing members, creates any new members,
	 * and promotes members selected for report-in from `pre_registered` → `arriving`.
	 */
	submitFamilyReportIn(
		payload: FamilyReportInPayload,
		/** CR-192: with `startedAt`, appends Station 1 `start` + `complete` per reported-in member. */
		stationLog?: StationLogWriteOptions
	): Promise<{
		household: Household;
		members: Evacuee[];
	}>;
	/**
	 * Merge source household into target household:
	 * moves all source members to target, merges pets/vehicles, and marks source as 'merged'.
	 */
	mergeHouseholds(
		sourceHouseholdId: string,
		targetHouseholdId: string,
		ctx: AuthorContext
	): Promise<{
		targetHousehold: Household;
		mergedMembers: Evacuee[];
	}>;
}
