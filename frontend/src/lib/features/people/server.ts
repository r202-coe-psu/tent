/**
 * Server-safe entry point for the people feature.
 *
 * The feature barrel (`$lib/features/people`) re-exports Svelte UI components
 * and `peopleRepository()` (which reaches into `authStore` for the caller's
 * shelter scope). Importing that barrel from a `+server.ts` drags both into the
 * server's SSR module graph — the same failure documented in
 * `$lib/features/public-portal/server.ts`, and `authStore` has no meaning on an
 * anonymous request anyway.
 *
 * Server code that only needs the pure domain (Zod schemas + doc factories)
 * must import from here. Everything exported below is I/O-free.
 */
export {
	createEvacuee,
	createHousehold,
	evacueeInputSchema,
	householdInputSchema,
	housingTypeSchema,
	isBlankEmergencyContact,
	migrateVulnerableGroupCodes,
	admissionSupportsVulnerableGroup,
	isActiveHouseholdStatus,
	isBookedStayStatus,
	ACTIVE_HOUSEHOLD_STATUSES,
	refineMemberRules,
	memberExtrasFor,
	dormFieldsFor,
	isBirthYearBEValid,
	MAX_AGE_YEARS,
	PETS_MAX_COUNT,
	totalPetCount,
	SHELTER_CLOSE_CHECKOUT_STATUSES,
	SHELTER_CLOSE_CANCEL_STATUSES,
	SHELTER_CLOSE_AFFECTED_STATUSES,
	SHELTER_CLOSED_REASON,
	isShelterCloseAffectedStatus,
	isShelterCloseCancelStatus,
	isShelterCloseCheckoutStatus,
	buildShelterCloseCheckout,
	buildShelterCloseCancel,
	buildShelterCloseCancelAudit,
	deriveShelterCloseHousehold,
	stayStatusSchema
} from './domain/people';

export {
	hasMinimumResidence,
	matchesResidenceAddress,
	normThaiAddressText,
	suggestHouseholdsByResidence,
	isJoinableHouseholdStatus,
	type ResidenceFields,
	type ResidenceMatchCandidate
} from './domain/registration-shell';

export {
	planFamilyRegistration,
	parseUnifiedRegistration,
	unifiedRegistrationInputSchema,
	unifiedHouseholdInputSchema,
	unifiedMemberInputSchema,
	PRIMARY_CONTACT_LABEL
} from './domain/unified-registration';

export {
	STATION_LOG_STALE_WINDOW_MS,
	STATION_CHANNEL_COMBOS,
	bangkokDateOf,
	createStationLog,
	resolveKioskStartedAt,
	summarizeStationTimes,
	rankStationActors,
	compareStationActorRank,
	type StationActorRow,
	type StationLog,
	type StationLogEvent,
	type StationNumber,
	type StationTimeRow
} from './domain/station-log';

export {
	emptySearchNormalizeCounts,
	normalizeEvacueeSearchFields,
	planEvacueeSearchNormalize,
	type SearchNormalizeCandidate,
	type SearchNormalizeCounts,
	type SearchNormalizeField
} from './domain/evacuee-search-normalize';

export { registeredViaSchema } from '$lib/db/model';

export type {
	Evacuee,
	EvacueeInput,
	Household,
	HouseholdInput,
	Movement,
	StayStatus
} from './domain/people';
export type {
	FamilyRegistrationPlan,
	FamilyRegistrationMode,
	UnifiedRegistrationInput,
	UnifiedRegistrationParsed,
	UnifiedMemberInput,
	UnifiedHouseholdInput,
	UnifiedRegistrationChannel
} from './domain/unified-registration';
