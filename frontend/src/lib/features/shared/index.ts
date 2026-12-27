export type { AuditEntry } from './domain/audit';

export {
	AUDIT_EXCLUDED_FIELDS,
	AUDIT_MASKED_FIELDS,
	AUDIT_SCHEMA_V,
	auditActionSchema,
	buildAuditEntry,
	computeAuditChanges,
	isAuditEntry,
	type AuditAction,
	type AuditChange,
	type BuildAuditEntryInput,
	type UnscopedAuditEntry
} from './domain/audit';

export {
	APP_CONFIG_DEFAULTS,
	APP_CONFIG_DOC_ID,
	BANNER_MESSAGE_MAX,
	BANNER_VARIANTS,
	appConfigSchema,
	bannerMessageSchema,
	bannerPatchSchema,
	bannerVariantSchema,
	isAppConfig,
	isBannerVisible,
	readAppConfig,
	toSystemBanner,
	type AppConfig,
	type AppConfigPatchKey,
	type BannerVariant,
	type SystemBanner
} from './domain/app-config';

export {
	DEFAULT_KIOSK_SCREEN_TYPE,
	KIOSK_DEVICE_SCREEN_TYPES,
	KIOSK_SCREENS,
	KIOSK_SCREEN_TYPES,
	kioskDeviceScreenTypeSchema,
	kioskScreenTypeSchema,
	screenTypeOf,
	type KioskDeviceScreenType,
	type KioskScreenType
} from './domain/kiosk-screen';

export {
	IN_SHELTER_STATUSES,
	countInShelter,
	inShelterFromStatusCounts,
	isInShelterStayStatus,
	type InShelterStatus
} from './domain/in-shelter';
export { HOLD_STAY_STATUSES, holdFromStatusCounts, staffAvailablePlaces } from './domain/hold';
export {
	presenceOnDay,
	wasInShelterAllDay,
	type DayPresence,
	type PresenceInput,
	type PresenceMovement
} from './domain/in-shelter-day';
export { zoneOnDay, type ZoneMovement, type ZoneOnDayInput } from './domain/zone-on-day';

export { fetchAppConfig, updateAppConfig, type AppConfigResponse } from './data/app-config.api';
export { fetchSystemBanner } from './data/system-banner.api';
export { systemBannerKeys, useSystemBanner } from './application/system-banner-queries';
export { appConfigKeys, useAppConfig, useUpdateAppConfig } from './application/app-config-queries';
export { default as RecaptchaSettings } from './ui/recaptcha-settings.svelte';
export { default as ThaidSettings } from './ui/thaid-settings.svelte';
export { default as PasswordLoginSettings } from './ui/password-login-settings.svelte';
export { default as SystemBannerSettings } from './ui/system-banner-settings.svelte';
export { default as KioskScreenPicker } from './ui/kiosk-screen-picker.svelte';

export {
	countShelterPeople,
	totalShelterPeople,
	type ShelterOccupantView,
	type ShelterPeopleCounts,
	type StaffUserView,
	type VolunteerPresenceView
} from './domain/shelter-people';
