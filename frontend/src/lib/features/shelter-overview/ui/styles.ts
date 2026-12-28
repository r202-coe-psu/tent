/** Class strings the overview sections share (Civic Light). */
export const FOCUS =
	'focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 focus-visible:outline-none';

/** A card without its border colour, which follows the card's status ({@link TONE_BORDER}). */
export const TONED_CARD = 'rounded-xl border bg-white p-4 shadow-2xs sm:p-5';
export const CARD = `${TONED_CARD} border-slate-200/80`;
export const SECTION_TITLE = 'text-lg font-semibold text-[#0A2647]';
export const CARD_TITLE = 'text-sm font-semibold text-slate-700';
export const TEXT_LINK = `inline-flex min-h-11 items-center gap-1 rounded-md text-sm font-medium text-[#124481] hover:underline ${FOCUS}`;
export const CARD_BUTTON = `text-left transition-colors ${FOCUS}`;
export const BAR_BUTTON = `flex min-w-0 flex-1 flex-col items-center gap-1.5 rounded-md pb-2 text-center transition-colors ${FOCUS}`;
export const DETAIL_BUTTON = `ml-auto inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-[#124481] transition-colors hover:bg-slate-50 ${FOCUS}`;

export type Tone = 'ok' | 'info' | 'warning' | 'critical' | 'muted';

export const TONE_BADGE: Record<Tone, string> = {
	ok: 'border-emerald-200 bg-emerald-50 text-emerald-800',
	info: 'border-sky-200 bg-sky-50 text-sky-800',
	warning: 'border-amber-200 bg-amber-50 text-amber-800',
	critical: 'border-red-200 bg-red-50 text-red-800',
	muted: 'border-slate-200 bg-slate-50 text-slate-600'
};
/** Only a status that needs a look colours the border; a normal card stays neutral. */
export const TONE_BORDER: Record<Tone, string> = {
	ok: 'border-slate-200/80',
	info: 'border-slate-200/80',
	warning: 'border-amber-200',
	critical: 'border-red-200',
	muted: 'border-slate-200/80'
};
export const TONE_FILL: Record<Tone, string> = {
	ok: 'bg-emerald-600',
	info: 'bg-sky-600',
	warning: 'bg-amber-500',
	critical: 'bg-red-600',
	muted: 'bg-slate-400'
};

/** One line of a card's hint: what is counted, or what is left out. */
export interface HintRow {
	term: string;
	detail: string;
}
