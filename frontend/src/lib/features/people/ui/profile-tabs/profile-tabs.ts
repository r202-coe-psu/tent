import type { FolderTab } from '$lib/components/folder-tabs';

/** One section of a tabbed profile page (evacuee, household). */
export interface ProfileTab<Id extends string> extends Omit<FolderTab<Id>, 'panelId' | 'status'> {
	panelId: string;
	/** Second line of the tab's row in the <=640px menu. */
	menuSub: string;
}

/** Design `.chip` colour pairs (border / fill / text), shared by every profile card. */
export const CHIP_TONE_CLASS = {
	amber: 'border border-amber-200 bg-amber-50 text-amber-900',
	rose: 'border border-rose-200 bg-rose-50 text-rose-900',
	sky: 'border border-sky-200 bg-sky-50 text-sky-700',
	teal: 'border border-teal-200 bg-teal-50 text-teal-900',
	green: 'border border-emerald-200 bg-emerald-50 text-emerald-900',
	fuchsia: 'border border-fuchsia-200 bg-fuchsia-50 text-fuchsia-900',
	slate: 'border border-slate-200 bg-slate-100 text-slate-600',
	red: 'border border-red-300 bg-red-50 text-red-700'
} as const;

/** Design `.chip`: inline pill, 12px / 600, padding 3px 10px. */
export const CHIP_CLASS =
	'inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-[3px] text-xs font-semibold break-words';

export type ChipTone = keyof typeof CHIP_TONE_CLASS;

/** Data-driven extras of one mobile menu row (design MobileMenu): a sub-line and a badge chip. */
export type TabMenuMeta<Id extends string> = Partial<
	Record<Id, { sub?: string; badge?: { label: string; tone: ChipTone } }>
>;

export const TAB_QUERY_PARAM = 'tab';

/**
 * Query string for `search` with the `tab` param set (or removed when `tab` is null); other params
 * are kept. Empty string when nothing is left, otherwise starts with `?`.
 */
export function serializeTabParam(search: string | URLSearchParams, tab: string | null): string {
	const params = new URLSearchParams(search);
	params.delete(TAB_QUERY_PARAM);
	if (tab !== null) params.set(TAB_QUERY_PARAM, tab);
	const query = params.toString();
	return query ? `?${query}` : '';
}
