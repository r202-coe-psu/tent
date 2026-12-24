/**
 * Staff Unassigned Registration feature — search + claim Mongo queue (CR-113).
 * Cross-feature / route code imports ONLY from here.
 */

export type {
	ClaimedPetSummary,
	PetSummarySource,
	OpenMemberHit,
	OpenMemberStatus,
	OpenPetHit,
	PersonIdHit,
	UnassignedRegistrationSearchHit,
	UnassignedRegistrationSearchResponse,
	UnassignedSearchCopy
} from './domain/search';

export type {
	ClaimedMemberOut,
	ClaimedPetOut,
	UnassignedRegistrationClaimRequest,
	UnassignedRegistrationClaimResponse
} from './domain/claim';

export type { PetCapCheck, UnassignedRegistrationReview } from './domain/review';
export {
	countPetGroups,
	petsForReportIn,
	petsOverCapAfterClaim,
	petsOverCapForConfirm,
	typedPetsFor,
	unassignedHouseholdToUnifiedInput,
	unassignedMemberToUnifiedMember,
	unassignedPhotoUrl,
	unassignedRegistrationReviewSchema
} from './domain/review';

export {
	CLAIM_DIALOG_DESCRIPTION,
	CLAIM_FLOW_STATUS_GUIDANCE,
	UNASSIGNED_QUEUE_BADGE_LABEL,
	UNASSIGNED_QUEUE_BADGE_SHORT,
	unassignedSearchCopyByLanguage,
	claimedPetSummaries,
	formatClaimCreatedAt,
	formatOpenMemberCardType,
	formatOpenMemberDemographicsLine,
	formatOpenMemberGender,
	formatOpenMemberIdentityLine,
	formatOpenMemberName,
	formatOpenMemberVulnerableGroup,
	formatOpenPetLabel,
	isOnlineRequiredError,
	petsLeftBehind,
	totalOpenPetCount
} from './domain/search';
export {
	pickReportInEvacueeId,
	toggleMemberSelection,
	togglePetSelection,
	unassignedRegistrationClaimResponseSchema
} from './domain/claim';

export type { UnassignedRegistrationRepository } from './data/unassigned-registration.repository';
export {
	searchUnassignedRegistrations,
	UnassignedRegistrationApiError,
	unassignedRegistrationRemote
} from './data/unassigned-registration.remote';

export {
	unassignedRegistrationKeys,
	useClaimUnassignedRegistration,
	useUnassignedRegistrationReview,
	useUnassignedRegistrationSearch
} from './application/queries';

export { default as ClaimDialog } from './ui/claim-dialog.svelte';
export { default as UnassignedQueueSearchPanel } from './ui/unassigned-queue-search-panel.svelte';
export { default as UnassignedQueueBadge } from './ui/unassigned-queue-badge.svelte';
