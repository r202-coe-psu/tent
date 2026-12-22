import type {
	AdmissionPolicy,
	AreaType,
	CommonAreas,
	Contact,
	Facilities,
	KeyPersonnel,
	Location,
	LuggagePolicy,
	OperationStatus,
	ParkingPolicy,
	ProjectLevel,
	Risk,
	ShelterFeatureFlags,
	SiteKind,
	Utilities,
	Zone,
	FoodDistributionPoint,
	ParkingPoint
} from '../domain/schema';

/**
 * Read model for shelter list/detail — mirrors the back-office BFF GET shape.
 * Canonical definition; `shelters.api.ts` re-exports this type rather than
 * duplicating it, so a schema bump only needs to update this file + `masterToSummary()`.
 */
export interface ShelterBasic {
	code: string;
	name: string;
	site_kind: SiteKind;
	operation_status: OperationStatus;
	/** CR-252: run in another system; operational pickers hide these. */
	is_external: boolean;
	province: string | null;
	capacity: number;
	/** `feature_flags.accepts_referrals` — undefined/true = accepting (CR-251). */
	accepts_referrals?: boolean;
}

export interface ShelterSummary {
	/** CouchDB revision of the master doc; the edit form sends it back as a save precondition. */
	_rev?: string;
	code: string;
	name: string;
	site_kind: SiteKind;
	db: string;
	/** CR-277: set only on the SA's read-only view of a soft-deleted shelter (`include_deleted=1`). */
	deleted_at?: string | null;
	deleted_by?: string | null;
	operation_status: OperationStatus;
	is_external: boolean;
	external_url: string | null;
	name_short: string | null;
	operating_org: string | null;
	delivery_note: string | null;
	capacity: number;
	shelter_type: string | null;
	floor_count: number | null;
	project_level: ProjectLevel | null;
	location: Location;
	contact: Contact;
	municipality_zone: string | null;
	community: string | null;
	address_no: string | null;
	village_no: string | null;
	subdistrict: string | null;
	district: string | null;
	province: string | null;
	postal_code: string | null;
	key_personnel: KeyPersonnel | null;
	area_m2: number | null;
	area_type: AreaType | string | null;
	facilities: Facilities;
	common_areas: CommonAreas;
	utilities: Utilities;
	risk: Risk;
	zones: Zone[];
	food_distribution_points: FoodDistributionPoint[];
	parking_points: ParkingPoint[];
	admission_policy: AdmissionPolicy;
	luggage_policy: LuggagePolicy;
	parking_policy: ParkingPolicy;
	feature_flags: ShelterFeatureFlags;
	created_at: string;
	updated_at: string;
	created_by?: string | null;
	updated_by?: string | null;
	created_by_name?: string | null;
	updated_by_name?: string | null;
}

export interface SheltersRepository {
	listShelters(): Promise<ShelterSummary[]>;
	searchShelters(): Promise<ShelterBasic[]>;
	getShelter(code: string): Promise<ShelterSummary>;
	/**
	 * Codes of soft-deleted shelters and tombstones (CR-277 FR-4), so the active shelter switcher
	 * can drop them from the user's role codes instead of falling back to one.
	 */
	listDeletedShelterCodes(): Promise<string[]>;
	/**
	 * Display name of every shelter code in the registry — live, soft-deleted and hard-delete
	 * tombstones alike (CR-277 FR-15, D-4), so screens that still quote an old code (transfers,
	 * referrals) can name it. Display only: never a source for a list or picker (FR-4).
	 */
	listShelterNamesByCode(): Promise<Record<string, string>>;
}
