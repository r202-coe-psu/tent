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

export const PROFILE_TAB_QUERY_PARAM = 'tab';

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

/**
 * Query string for `search` with the `tab` param set (or removed when `tab` is null); other params
 * are kept. Empty string when nothing is left, otherwise starts with `?`.
 */
export function serializeProfileTab(
	search: string | URLSearchParams,
	tab: ProfileTabId | null
): string {
	const params = new URLSearchParams(search);
	params.delete(PROFILE_TAB_QUERY_PARAM);
	if (tab !== null) params.set(PROFILE_TAB_QUERY_PARAM, tab);
	const query = params.toString();
	return query ? `?${query}` : '';
}
