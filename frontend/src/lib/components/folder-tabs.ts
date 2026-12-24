import type { Component } from 'svelte';

export type TabTone = 'sky' | 'rose' | 'teal' | 'amber' | 'violet' | 'slate';

interface TabToneClasses {
	/** Icon tile of the active tab. */
	solid: string;
	/** Icon tile of an idle tab. */
	soft: string;
	panel: string;
	tab: string;
	/** Bottom edge of the active tab where it meets the panel. */
	tabJoined: string;
	tabDetached: string;
	/** Same edge for a phone-width row, whose tabs wrap into whole cards. */
	tabWrapped: string;
}

// Colours live in app.css (`--tab-*`). Class names are written out in full because
// Tailwind only generates the ones it can find in the source.
export const TAB_TONE_CLASS: Record<TabTone, TabToneClasses> = {
	sky: {
		solid: 'bg-tab-sky text-white',
		soft: 'bg-tab-sky-soft text-tab-sky',
		panel: 'border border-tab-sky-border bg-tab-sky-tint',
		tab: 'border-x-tab-sky-border border-t-tab-sky bg-tab-sky-tint',
		tabJoined: 'border-b-tab-sky-tint',
		tabDetached: 'border-b-tab-sky-border',
		tabWrapped: '@max-[400px]:border-b-tab-sky-border'
	},
	rose: {
		solid: 'bg-tab-rose text-white',
		soft: 'bg-tab-rose-soft text-tab-rose',
		panel: 'border border-tab-rose-border bg-tab-rose-tint',
		tab: 'border-x-tab-rose-border border-t-tab-rose bg-tab-rose-tint',
		tabJoined: 'border-b-tab-rose-tint',
		tabDetached: 'border-b-tab-rose-border',
		tabWrapped: '@max-[400px]:border-b-tab-rose-border'
	},
	teal: {
		solid: 'bg-tab-teal text-white',
		soft: 'bg-tab-teal-soft text-tab-teal',
		panel: 'border border-tab-teal-border bg-tab-teal-tint',
		tab: 'border-x-tab-teal-border border-t-tab-teal bg-tab-teal-tint',
		tabJoined: 'border-b-tab-teal-tint',
		tabDetached: 'border-b-tab-teal-border',
		tabWrapped: '@max-[400px]:border-b-tab-teal-border'
	},
	amber: {
		solid: 'bg-tab-amber text-white',
		soft: 'bg-tab-amber-soft text-tab-amber',
		panel: 'border border-tab-amber-border bg-tab-amber-tint',
		tab: 'border-x-tab-amber-border border-t-tab-amber bg-tab-amber-tint',
		tabJoined: 'border-b-tab-amber-tint',
		tabDetached: 'border-b-tab-amber-border',
		tabWrapped: '@max-[400px]:border-b-tab-amber-border'
	},
	violet: {
		solid: 'bg-tab-violet text-white',
		soft: 'bg-tab-violet-soft text-tab-violet',
		panel: 'border border-tab-violet-border bg-tab-violet-tint',
		tab: 'border-x-tab-violet-border border-t-tab-violet bg-tab-violet-tint',
		tabJoined: 'border-b-tab-violet-tint',
		tabDetached: 'border-b-tab-violet-border',
		tabWrapped: '@max-[400px]:border-b-tab-violet-border'
	},
	slate: {
		solid: 'bg-tab-slate text-white',
		soft: 'bg-tab-slate-soft text-tab-slate',
		panel: 'border border-tab-slate-border bg-tab-slate-tint',
		tab: 'border-x-tab-slate-border border-t-tab-slate bg-tab-slate-tint',
		tabJoined: 'border-b-tab-slate-tint',
		tabDetached: 'border-b-tab-slate-border',
		tabWrapped: '@max-[400px]:border-b-tab-slate-border'
	}
};

export interface FolderTab<Id extends string = string> {
	id: Id;
	/** DOM id of the tab button; the panel points back at it with `aria-labelledby`. */
	domId: string;
	/** DOM id of the panel. Leave out while that panel is not mounted. */
	panelId?: string;
	label: string;
	/** Used in place of `label` when the tab row is narrow. */
	short: string;
	icon: Component<{ class?: string }>;
	tone: TabTone;
	/** Records behind the tab, shown after the name; leave out while unknown. */
	count?: number;
	/** Marker in the tab's corner; `label` is read out after the tab name. */
	status?: { kind: 'dirty' | 'invalid'; label: string };
}

/**
 * Folder-tab colours: the active tab merges into the panel, an idle one is a white card.
 * `detached` closes the bottom edge, for a pinned row that no longer touches its panel.
 */
export function folderTabClass(tone: TabTone, selected: boolean, detached = false): string {
	const shape = detached ? 'rounded-xl' : 'rounded-t-xl';
	if (!selected) {
		return `${shape} border border-slate-200 bg-white font-medium text-slate-600 @max-[400px]:border-b-slate-200${detached ? '' : ' border-b-0'}`;
	}
	const { tab, tabJoined, tabDetached, tabWrapped } = TAB_TONE_CLASS[tone];
	const edge = detached ? tabDetached : `-mb-px ${tabJoined}`;
	return `${shape} border border-t-[3px] font-bold text-slate-900 ${tab} ${edge} ${tabWrapped}`;
}
