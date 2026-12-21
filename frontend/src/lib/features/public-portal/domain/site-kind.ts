import { formatMasterLabel } from '$lib/features/master-data';
import type { MasterLabelOption } from './master-labels';

/** One `master_data:site_kind` item as served by `/api/public/v1/config/site-kinds`. */
export type SiteKindOption = MasterLabelOption & { status?: string };

// Mirrors the shelters domain constants; importing that barrel here breaks tests that mock it.
export const DEFAULT_SITE_KIND = 'evacuation_center';
export const HOST_HOUSE_SITE_KIND = 'host_house';
const TEST_CENTER_SITE_KIND = 'test_center';

/**
 * Labels for the seeded codes, used only while the site-kinds list has not
 * loaded (or the BFF degraded to an empty list). A master item always wins.
 */
const SEEDED_SITE_KINDS: Record<string, SiteKindOption> = {
	[DEFAULT_SITE_KIND]: {
		code: DEFAULT_SITE_KIND,
		label_th: 'ศูนย์พักพิง',
		label_en: 'Evacuation Center'
	},
	[HOST_HOUSE_SITE_KIND]: {
		code: HOST_HOUSE_SITE_KIND,
		label_th: 'บ้านพี่เลี้ยง',
		label_en: 'Host House'
	},
	[TEST_CENTER_SITE_KIND]: {
		code: TEST_CENTER_SITE_KIND,
		label_th: 'ศูนย์ทดสอบ',
		label_en: 'Test Center'
	}
};

/** A shelter without a stored `site_kind` reads as an evacuation center (CR-198 FR-6). */
export function normalizeSiteKind(code: string | null | undefined): string {
	return code?.trim() || DEFAULT_SITE_KIND;
}

/** Display label by language; a code with no label anywhere is shown as the code (CR-198 FR-16). */
export function siteKindLabel(
	code: string | null | undefined,
	kinds: readonly SiteKindOption[] | null | undefined,
	lang: string = 'th'
): string {
	const resolved = normalizeSiteKind(code);
	const item = kinds?.find((k) => k.code === resolved) ?? SEEDED_SITE_KINDS[resolved];
	return item ? formatMasterLabel(item, lang) : resolved;
}

/** Items a citizen can filter by — `inactive` kinds still label existing shelters but are not offered. */
export function activeSiteKinds(
	kinds: readonly SiteKindOption[] | null | undefined
): SiteKindOption[] {
	return (kinds ?? []).filter((k) => k.status !== 'inactive');
}

/** Only `host_house` has its own pin; every other code uses the shelter pin (CR-198 FR-17). */
export function isHostHouseKind(code: string | null | undefined): boolean {
	return normalizeSiteKind(code) === HOST_HOUSE_SITE_KIND;
}

/**
 * The one active non-host kind the shelter pin stands for, or `null` when it stands for several
 * (the legend then reads "other kinds" instead of naming just one of them).
 */
export function shelterPinKind(kinds: readonly SiteKindOption[] | null | undefined): string | null {
	const others = activeSiteKinds(kinds).filter((k) => !isHostHouseKind(k.code));
	if (others.length === 0) return DEFAULT_SITE_KIND;
	return others.length === 1 ? others[0].code : null;
}

export function countBySiteKind(
	shelters: readonly { site_kind?: string | null }[]
): Record<string, number> {
	const counts: Record<string, number> = {};
	for (const s of shelters) {
		const code = normalizeSiteKind(s.site_kind);
		counts[code] = (counts[code] ?? 0) + 1;
	}
	return counts;
}

/**
 * Stat-tile rows for `/shelters` (CR-198 D-3): master order, every active kind
 * (even at 0, so the page keeps its fixed tiles), then inactive or unknown codes
 * only when shelters actually use them. Never a host house tile: the page does not list
 * host houses (#1419, CR-261 FR-2), and an external one is counted under its external group.
 */
export function siteKindTiles(
	counts: Readonly<Record<string, number>>,
	kinds: readonly SiteKindOption[] | null | undefined
): { code: string; count: number }[] {
	const tiles: { code: string; count: number }[] = [];
	const listed = new Set<string>();
	for (const k of kinds ?? []) {
		listed.add(k.code);
		if (isHostHouseKind(k.code)) continue;
		const count = counts[k.code] ?? 0;
		if (k.status !== 'inactive' || count > 0) tiles.push({ code: k.code, count });
	}
	for (const [code, count] of Object.entries(counts)) {
		if (!listed.has(code) && !isHostHouseKind(code) && count > 0) tiles.push({ code, count });
	}
	return tiles;
}

/**
 * Shelter-group pick on the `/shelters` filter panel. The default is the centres run in this
 * system only, so the URL records the other two picks: "all" = `show_external=on`, "external
 * only" = `show_external=on&hide_evacuation=on` (CR-261 decision sync 2026-11-24). `external` is
 * exactly `is_external === true`; the other never includes external shelters. An old link with
 * `hide_external=on` reads as the default. There is no switch for host houses: the public search
 * never shows a plain one (#1419), so a stale `hide_host_house` is ignored.
 */
export const SHOW_EXTERNAL_PARAM = 'show_external';
export const HIDE_EVACUATION_PARAM = 'hide_evacuation';

export type ShelterGroupChoice = 'evacuation' | 'all' | 'external';
export const DEFAULT_SHELTER_GROUP_CHOICE: ShelterGroupChoice = 'evacuation';

type FlagValue = string | number | boolean | null | undefined;
const isOn = (value: FlagValue) => value === true || value === 'on' || value === 'true';

/** The group pick from the URL flags (or the page's `filters` echo of them). */
export function shelterGroupChoice(flags: {
	show_external?: FlagValue;
	hide_evacuation?: FlagValue;
}): ShelterGroupChoice {
	if (!isOn(flags.show_external)) return 'evacuation';
	return isOn(flags.hide_evacuation) ? 'external' : 'all';
}

/** The URL flags for a pick; the default pick has none. */
export function shelterGroupParams(choice: ShelterGroupChoice): Record<string, 'on'> {
	if (choice === 'all') return { [SHOW_EXTERNAL_PARAM]: 'on' };
	if (choice === 'external') return { [SHOW_EXTERNAL_PARAM]: 'on', [HIDE_EVACUATION_PARAM]: 'on' };
	return {};
}

export type ShelterGroup = 'evacuation' | 'external' | 'host_house';

export function shelterGroup(s: {
	is_external?: boolean | null;
	site_kind?: string | null;
}): ShelterGroup {
	if (s.is_external) return 'external';
	return isHostHouseKind(s.site_kind) ? 'host_house' : 'evacuation';
}

/** The groups the API is asked to leave out for the pick in the URL. */
export function hiddenShelterGroups(params: URLSearchParams): ShelterGroup[] {
	const choice = shelterGroupChoice({
		show_external: params.get(SHOW_EXTERNAL_PARAM),
		hide_evacuation: params.get(HIDE_EVACUATION_PARAM)
	});
	if (choice === 'evacuation') return ['external'];
	if (choice === 'external') return ['evacuation'];
	return [];
}
