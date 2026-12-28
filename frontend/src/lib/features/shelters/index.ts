// Domain (public)
export { SHELTER_VIEW_MANIFEST } from './domain/view-manifest';
export {
	operationStatusSchema,
	siteKindSchema,
	DEFAULT_SITE_KIND,
	HOST_HOUSE_SITE_KIND,
	validateSiteKindChange,
	resolveOperationStatus,
	isShelterBookable,
	isShelterCancelled,
	isShelterDeleted,
	isShelterTombstone,
	isExternalShelter,
	withoutExternalShelters,
	UNKNOWN_STATUS_LABEL,
	externalUrlSchema,
	externalInvariantIssues,
	isShelterPublicVisible,
	isShelterAcceptingReferrals,
	zoneTypeSchema,
	ZONE_TYPE_LABELS,
	zoneStatusSchema,
	powerSourceSchema,
	waterSourceSchema,
	communicationChannelSchema,
	subStorageTypeSchema,
	locationSchema,
	contactSchema,
	foodDistributionPointSchema,
	parkingPointSchema,
	effectiveParkingVehicles,
	facilitiesSchema,
	subStorageItemSchema,
	commonAreasSchema,
	utilitiesSchema,
	utilitiesBaseSchema,
	riskSchema,
	zoneSchema,
	areaTypeSchema,
	projectLevelSchema,
	keyPersonContactSchema,
	keyPersonnelSchema,
	petCategorySchema,
	smallGeneralConditionSchema,
	largeDogConditionSchema,
	livestockConditionSchema,
	petCategoryEntrySchema,
	petPolicySchema,
	admissionPolicySchema,
	luggageRuleSchema,
	luggagePolicySchema,
	vehicleTypeSchema,
	parkingRuleSchema,
	supportedVehicleSchema,
	parkingPolicySchema,
	shelterSchema,
	createShelterSchema,
	updateShelterSchema,
	migrateShelterV2ToCurrent,
	EMPTY_ADMISSION_POLICY,
	EMPTY_LUGGAGE_POLICY,
	EMPTY_PARKING_POLICY,
	DEFAULT_SHELTER_FEATURE_FLAGS,
	shelterFeatureFlagsSchema,
	type ShelterFeatureFlags,
	type OperationStatus,
	type SiteKind,
	type ZoneType,
	type ZoneStatus,
	type PowerSource,
	type WaterSource,
	type CommunicationChannel,
	type SubStorageType,
	type Location,
	type Contact,
	type FoodDistributionPoint,
	type ParkingPoint,
	type Facilities,
	type SubStorageItem,
	type CommonAreas,
	type Utilities,
	type Risk,
	type Zone,
	type AreaType,
	type ProjectLevel,
	type KeyPersonContact,
	type KeyPersonnel,
	type PetCategory,
	type SmallGeneralCondition,
	type LargeDogCondition,
	type LivestockCondition,
	type PetCondition,
	type PetCategoryEntry,
	type PetPolicy,
	type AdmissionPolicy,
	type LuggageRule,
	type LuggagePolicy,
	type VehicleType,
	type ParkingRule,
	type SupportedVehicle,
	type ParkingPolicy,
	type Shelter,
	type CreateShelterInput,
	type UpdateShelterInput,
	type ShelterMasterV2,
	type ShelterMaster
} from './domain/schema';
export { filterShelterList, type ShelterListFilter } from './domain/shelter-list-filter';
export {
	filterDeletedShelters,
	isHardDeleteConfirmed,
	operationStatusLabel,
	shelterCodeLabel,
	type DeletedShelterFilter,
	type ShelterTombstone
} from './domain/shelter-delete';

export {
	luggageRuleLabels,
	parkingRuleLabels,
	petCategoryLabels,
	petConditionLabels,
	petCategoryConditions,
	petCategoryOrder,
	policyLabelsByLanguage,
	type PolicyLabelSet
} from './domain/policy-labels';

export {
	patchFeatureFlags,
	applyAllowPets,
	applyAllowAssets,
	applyAllowVehicles,
	applyPetPolicy,
	applyLuggageLimitation,
	applyParkingAvailability,
	type PolicySyncSlice
} from './domain/feature-flag-policy-sync';

export {
	SUB_STORAGE_TYPE_LABELS,
	listDonationPoints,
	listStoragePoints,
	sortSubStorageTypes,
	subStorageTypeLabels
} from './domain/storage-points';

export {
	DEFAULT_ZONE_NAME,
	isOpenZone,
	sumOpenZoneCapacity,
	sumClosedZoneCapacity,
	hasDefaultZone,
	makeDefaultZone,
	withDefaultZone,
	canDeleteZone,
	zoneRuleIssues
} from './domain/zone-capacity';

export {
	sumZoneAreas,
	sumCommonAreas,
	areaAlignment,
	canSyncAreaFromZones,
	type ZoneAreaLike,
	type CommonAreasLike,
	type AreaAlignment
} from './domain/area-guide';

export {
	matchesShelterCloseConfirm,
	shelterCloseConfirmPhrase,
	type ShelterClosePreview,
	type ShelterCloseResult
} from './domain/shelter-close';

export {
	describeShelterCloseJobOutcome,
	isShelterCloseJobActive,
	type ShelterCloseJobView,
	type ShelterCloseActiveJob
} from './domain/shelter-close-job';

export {
	needsShelterCloseModal,
	selectableOperationStatuses,
	shelterCloseCountRows,
	describeShelterCloseResult,
	type ShelterCloseCountRow,
	type ShelterCloseOutcome
} from './domain/shelter-close-flow';

// Data layer (public)
export {
	createShelter,
	getShelter,
	listShelters,
	updateShelter,
	closeZone,
	reopenZone,
	getShelterClosePreview,
	getShelterCloseJob,
	closeShelter,
	type DeletedShelterSummary
} from './data/shelters.api';
export { sheltersRepository, SHELTER_REGISTRY_DB } from './data/shelters.remote';
export type { ShelterSummary, ShelterBasic } from './data/shelters.repository';
export { getAllLocations } from './data/thailand-location.api';

// Application (public)
export {
	sheltersKeys,
	startSheltersLiveQuery,
	useShelters,
	type ShelterListOptions,
	useSearchShelters,
	useShelter,
	useShelterActors,
	useProvinces,
	useDistricts,
	useSubdistricts,
	useCreateShelter,
	useUpdateShelter,
	useStoragePointsAdmin,
	useSaveStoragePoint,
	useDeleteStoragePoint,
	useCloseZone,
	useReopenZone,
	useShelterClosePreview,
	useShelterActiveCloseJob,
	useShelterCloseJob,
	announceShelterCloseJob,
	useCloseShelter,
	useDeletedShelters,
	useDeletedShelterCodes,
	useSoftDeleteShelter,
	usePrepareSoftDelete,
	useRestoreShelter,
	useHardDeleteShelter,
	useShelterHardDeletePreview,
	useShelterNamesByCode
} from './application/queries';

// UI (public — single page now handles create+edit via isEdit prop)
export { default as ShelterFormPage } from './ui/shelter-form-page.svelte';
export { default as ShelterCloseDialog } from './ui/shelter-close-dialog.svelte';
export { default as ShelterList } from './ui/shelter-list.svelte';
export { default as DeletedShelterList } from './ui/deleted-shelter-list.svelte';
export { default as ShelterSoftDeleteDialog } from './ui/shelter-soft-delete-dialog.svelte';
export { default as ShelterRestoreDialog } from './ui/shelter-restore-dialog.svelte';
export { default as ShelterHardDeleteDialog } from './ui/shelter-hard-delete-dialog.svelte';
export { default as BasicInfoSection } from './ui/basic-info-section.svelte';
export { default as ZonesSection } from './ui/zones-section.svelte';
export { default as SiteFacilitiesSection } from './ui/site-facilities-section.svelte';
export { default as AreaZoneGuideline } from './ui/area-zone-guideline.svelte';
export { default as FoodDistributionSection } from './ui/food-distribution-section.svelte';
export { default as StoragePointsSection } from './ui/storage-points-section.svelte';
export { default as StoragePointsManager } from './ui/storage-points-manager.svelte';
export { default as UtilitiesSection } from './ui/utilities-section.svelte';
export { default as RiskSection } from './ui/risk-section.svelte';
export { default as AdmissionPolicySection } from './ui/admission-policy-section.svelte';
export { default as LuggagePolicySection } from './ui/luggage-policy-section.svelte';
export { default as ParkingPointsSection } from './ui/parking-points-section.svelte';
export { default as ParkingPolicySection } from './ui/parking-policy-section.svelte';
