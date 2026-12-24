import type { Component } from 'svelte';
import Heart from '@lucide/svelte/icons/heart';
import NotebookPen from '@lucide/svelte/icons/notebook-pen';
import ShieldCheck from '@lucide/svelte/icons/shield-check';
import User from '@lucide/svelte/icons/user';
import Users from '@lucide/svelte/icons/users';
import Utensils from '@lucide/svelte/icons/utensils';
import type { TabTone } from '$lib/components/folder-tabs';
import type { ProfileTabId } from './evacuee-profile-tabs';

export interface ProfileTabStyle {
	icon: Component<{ class?: string }>;
	tone: TabTone;
}

export const PROFILE_TAB_STYLE: Record<ProfileTabId, ProfileTabStyle> = {
	general: { icon: User, tone: 'sky' },
	health: { icon: Heart, tone: 'rose' },
	family: { icon: Users, tone: 'teal' },
	food: { icon: Utensils, tone: 'amber' },
	incidents: { icon: NotebookPen, tone: 'violet' },
	consent: { icon: ShieldCheck, tone: 'slate' }
};

export const profileTabId = (id: ProfileTabId) => `evacuee-profile-tab-${id}`;
export const profilePanelId = (id: ProfileTabId) => `evacuee-profile-panel-${id}`;

/** Design `.chip` colour pairs (border / fill / text), shared by every profile card. */
export const PROFILE_CHIP_TONE = {
	amber: 'border border-amber-200 bg-amber-50 text-amber-900',
	rose: 'border border-rose-200 bg-rose-50 text-rose-900',
	sky: 'border border-sky-200 bg-sky-50 text-sky-700',
	teal: 'border border-teal-200 bg-teal-50 text-teal-900',
	green: 'border border-emerald-200 bg-emerald-50 text-emerald-900',
	slate: 'border border-slate-200 bg-slate-100 text-slate-600',
	red: 'border border-red-300 bg-red-50 text-red-700'
} as const;

/** Design `.chip`: inline pill, 12px / 600, padding 3px 10px. */
export const PROFILE_CHIP_CLASS =
	'inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-[3px] text-xs font-semibold break-words';

/** Data-driven extras of one mobile menu row (design MobileMenu): a sub-line and a badge chip. */
export type ProfileMenuMeta = Partial<
	Record<
		ProfileTabId,
		{ sub?: string; badge?: { label: string; tone: keyof typeof PROFILE_CHIP_TONE } }
	>
>;
