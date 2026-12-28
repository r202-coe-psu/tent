export { default as PublicShelterCard } from './ui/public-shelter-card.svelte';
export { default as ShelterParking } from './ui/shelter-parking.svelte';
export { default as PublicShelterStatPill } from './ui/public-shelter-stat-pill.svelte';
export { default as ShelterFilterPanel } from './ui/shelter-filter-panel.svelte';
export { default as ActiveFilterChips } from './ui/active-filter-chips.svelte';
export { default as ShelterListEmpty } from './ui/shelter-list-empty.svelte';
export { default as MapFilterOverlay } from './ui/map-filter-overlay.svelte';
export {
	DEFAULT_RADIUS_KM,
	RADIUS_PRESETS_KM,
	activeFilterChips,
	activeFilterCount,
	emptyListReason,
	isDefaultRadius,
	isRadiusActive,
	nextRadiusKm,
	paramsWithoutAllFilters,
	paramsWithoutFilter,
	paramsWithoutPosition,
	paramsWithRadius,
	showMapFilterOverlay,
	type ActiveFilterChip,
	type ActiveFilterLabels,
	type ActiveFilterValues,
	type EmptyListReason
} from './domain/active-filters';
export { default as ExternalShelterChip } from './ui/external-shelter-chip.svelte';
export { default as ShelterMap } from './ui/shelter-map.svelte';
export { default as DonationNeedsMap } from './ui/donation-needs-map.svelte';
export { default as DropOffShelterMap } from './ui/drop-off-shelter-map.svelte';
export { default as DonationPinBadge } from './ui/donation-pin-badge.svelte';
export { DONATION_URGENCY_STYLE } from './ui/donation-urgency';
export {
	buildDonationMap,
	DONATION_URGENCY_RANK,
	donationNeedUrgency,
	donationShelterUrgency,
	type DonationMap,
	type DonationMapNeed,
	type DonationNeedUrgency,
	type DonationMapPoint,
	type DonationMapShelter,
	type DonationNeedsEntry
} from './domain/donation-map';
export { default as PublicHeroMetrics } from './ui/public-hero-metrics.svelte';
export { default as PublicPageShell } from './ui/public-page-shell.svelte';
export { default as FamilySearchModal } from './ui/family-search-modal.svelte';
export { default as PublicDonationCard } from '../../components/public-donation-card.svelte';
export { default as PublicVolunteerCard } from '../../components/public-volunteer-card.svelte';
export type { PublicDonationCardData } from '../../components/public-donation-card.svelte';
export type { PublicVolunteerCardData } from '../../components/public-volunteer-card.svelte';

export type {
	FamilySearchResponse,
	FamilySearchResult,
	ListPublicSheltersParams,
	PublicGeoPoint,
	PublicParkingPoint,
	PublicShelterCardModel,
	PublicShelterDetail,
	PublicShelterItem,
	PublicShelterListResponse,
	PublicShelterSummary,
	PublicSiteKind
} from './domain/types';
export {
	isShelterClosed,
	safeExternalUrl,
	searchResultKey,
	toPublicShelterCard,
	toUiShelterStatus
} from './domain/mappers';
export {
	takesAllParkingTypes,
	toParkingMapPoints,
	wantedParkingTypes,
	type ParkingMapPoint
} from './domain/parking';
export { resolveMasterLabel, shelterTypeLabel, toLabelMap } from './domain/master-labels';
export {
	DEFAULT_PUBLIC_AREA,
	distanceKm,
	orderShelters,
	type SearchOrigin
} from './domain/shelter-order';
export {
	DEFAULT_SITE_KIND,
	activeSiteKinds,
	countBySiteKind,
	isHostHouseKind,
	shelterGroup,
	hiddenShelterGroups,
	shelterGroupChoice,
	type ShelterGroupChoice,
	siteKindLabel,
	siteKindTiles,
	type SiteKindOption
} from './domain/site-kind';
export {
	isInShelterStatus,
	publicStayStatusLabel,
	publicStayStatusTone,
	PUBLIC_STAY_STATUS_LABELS,
	PUBLIC_STAY_STATUSES,
	type PublicStayStatus,
	type StayStatusTone
} from './domain/stay-status';
export { default as StayStatusChip } from './ui/stay-status-chip.svelte';
export { default as ShelterClosedBadge } from './ui/shelter-closed-badge.svelte';
export {
	FAMILY_SEARCH_MAX_LENGTH,
	normalizeFamilySearchQuery,
	validateFamilySearchQuery,
	type FamilySearchInputIssue
} from './domain/search-input';
export {
	SEARCH_NAME_MAX,
	SEARCH_PURPOSES,
	SEARCH_PURPOSE_NOTE_MAX,
	parseSearchConsent,
	type SearchConsent,
	type SearchConsentField,
	type SearchPurpose
} from './domain/search-consent';
export {
	clearConfirmedSearchConsent,
	getConfirmedSearchConsent,
	storeConfirmedSearchConsent
} from './application/search-consent-session';
export { default as SearchConsentDialog } from './ui/search-consent-dialog.svelte';
export type { PublicApiErrorKind } from './domain/search-error';
export {
	familySearch,
	PublicApiError,
	getPublicShelter,
	listPublicShelters,
	fetchShelterSummary,
	fetchShelterTypes,
	fetchSiteKinds,
	type ShelterTypeOption
} from './data/public-api';
export {
	publicPortalKeys,
	useFamilySearchMutation,
	usePublicShelter,
	usePublicShelters,
	useShelterTypeLabels,
	useShelterTypeLabelMap,
	useSiteKinds,
	useVulnerableGroupLabels,
	useVulnerableGroupLabelMap
} from './application/queries';
export type { MasterLabelOption } from './domain/master-labels';
export {
	publicZoneOccupancy,
	type PublicZoneOccupancy,
	type PublicZoneOccupancyLevel
} from './domain/zone-occupancy';

export {
	publicConfigBodySchema,
	publicConfigSchema,
	type PublicConfigBody,
	type FaqItem
} from './domain/config';
export { DEFAULT_PUBLIC_PORTAL_CONFIG } from './domain/config.fixture';
export {
	FOOTER_LOGO_IMAGE_MAX_BYTES,
	FOOTER_LOGO_PRIMARY_FULL_MESSAGE,
	FOOTER_LOGO_PRIMARY_MAX,
	FOOTER_LOGO_TIERS,
	FOOTER_LOGO_TIER_LABEL,
	FOOTER_LOGO_TOO_LARGE_MESSAGE,
	validateFooterLogoFile,
	appendFooterLogo,
	canBePrimary,
	homeFooterLogos,
	matchesFooterLogoQuery,
	footerLogoAttachmentName,
	footerLogoImageUrl,
	footerLogoInputSchema,
	footerLogoSchema,
	moveFooterLogo,
	parseFooterLogos,
	publishedFooterLogos,
	removeFooterLogo,
	replaceFooterLogo,
	sortFooterLogos,
	type FooterLogo,
	type FooterLogoDirection,
	type FooterLogoInput,
	type FooterLogoTier,
	type FooterLogoRecord,
	type PublicFooterLogo
} from './domain/footer-logo';
export { default as PublicPortalConfigForm } from './ui/public-portal-config-form.svelte';
export { default as FooterLogosSection } from './ui/footer-logos-section.svelte';
export {
	requestUserPosition,
	canRequestGeolocation,
	geolocationBlockReason,
	GeolocationUnavailableError,
	type GeoPosition,
	type GeoUnavailableReason
} from './data/geolocation';
