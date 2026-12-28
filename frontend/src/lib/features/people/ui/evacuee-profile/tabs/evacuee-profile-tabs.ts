/** Tab ids of the evacuee profile, in display order. The URL `?tab=` value is one of these. */
export const PROFILE_TAB_IDS = [
	'general',
	'health',
	'family',
	'food',
	'incidents',
	'consent'
] as const;

export type ProfileTabId = (typeof PROFILE_TAB_IDS)[number];

export const DEFAULT_PROFILE_TAB: ProfileTabId = 'general';

export {
	serializeTabParam as serializeProfileTab,
	TAB_QUERY_PARAM as PROFILE_TAB_QUERY_PARAM
} from '../../profile-tabs/profile-tabs';

export interface ProfileTabVisibility {
	/** `canAccessIncidents(roles)` — the incidents tab is hidden entirely without it. */
	canSeeIncidents: boolean;
}

export function visibleProfileTabs({ canSeeIncidents }: ProfileTabVisibility): ProfileTabId[] {
	return PROFILE_TAB_IDS.filter((id) => id !== 'incidents' || canSeeIncidents);
}

/** True when `raw` names a tab this viewer can see (unknown or hidden values are not tabs). */
export function isVisibleProfileTab(
	raw: string | null | undefined,
	visibility: ProfileTabVisibility
): raw is ProfileTabId {
	return (visibleProfileTabs(visibility) as readonly string[]).includes(raw ?? '');
}

/** Resolve the `?tab=` value, falling back to the default tab when missing, unknown or hidden. */
export function parseProfileTab(
	raw: string | null | undefined,
	visibility: ProfileTabVisibility
): ProfileTabId {
	return isVisibleProfileTab(raw, visibility) ? raw : DEFAULT_PROFILE_TAB;
}
