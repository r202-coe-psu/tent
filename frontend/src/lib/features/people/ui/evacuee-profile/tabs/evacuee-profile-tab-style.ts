import type { Component } from 'svelte';
import Heart from '@lucide/svelte/icons/heart';
import NotebookPen from '@lucide/svelte/icons/notebook-pen';
import ShieldCheck from '@lucide/svelte/icons/shield-check';
import User from '@lucide/svelte/icons/user';
import Users from '@lucide/svelte/icons/users';
import Utensils from '@lucide/svelte/icons/utensils';
import type { ProfileTabId } from './evacuee-profile-tabs';

export interface ProfileTabStyle {
	icon: Component<{ class?: string }>;
	/** Accent colour (icon tile of the active tab, top border, idle icon). */
	c: string;
	/** Panel + active tab fill. */
	tint: string;
	/** Panel + active tab border. */
	bd: string;
	/** Idle icon tile fill. */
	soft: string;
}

// Design tokens from the Tabs5 hand-off (#1646).
export const PROFILE_TAB_STYLE: Record<ProfileTabId, ProfileTabStyle> = {
	general: { icon: User, c: '#0369A1', tint: '#F0F9FF', bd: '#BAE6FD', soft: '#E0F2FE' },
	health: { icon: Heart, c: '#BE123C', tint: '#FFF1F2', bd: '#FECDD3', soft: '#FFE4E6' },
	family: { icon: Users, c: '#0F766E', tint: '#F0FDFA', bd: '#99F6E4', soft: '#CCFBF1' },
	food: { icon: Utensils, c: '#B45309', tint: '#FFFBEB', bd: '#FDE68A', soft: '#FEF3C7' },
	incidents: { icon: NotebookPen, c: '#6D28D9', tint: '#F5F3FF', bd: '#DDD6FE', soft: '#EDE9FE' },
	consent: { icon: ShieldCheck, c: '#334155', tint: '#F8FAFC', bd: '#CBD5E1', soft: '#F1F5F9' }
};

/** Folder-tab colours exactly as in the design (active merges into the panel, idle is a white card). */
export function profileTabButtonStyle(id: ProfileTabId, selected: boolean): string {
	const { c, tint, bd } = PROFILE_TAB_STYLE[id];
	return selected
		? `border:1px solid ${bd};border-top:3px solid ${c};border-bottom:1px solid ${tint};background:${tint};color:#0F172A;font-weight:700`
		: 'border:1px solid #E2E8F0;border-bottom:0;margin-bottom:0;background:#FFFFFF;color:#475569;font-weight:500';
}

export function profileTabIconStyle(id: ProfileTabId, selected: boolean): string {
	const { c, soft } = PROFILE_TAB_STYLE[id];
	return selected ? `background:${c};color:#FFFFFF` : `background:${soft};color:${c}`;
}

export function profilePanelStyle(id: ProfileTabId): string {
	const { tint, bd } = PROFILE_TAB_STYLE[id];
	return `background:${tint};border:1px solid ${bd}`;
}

/** Inline CSS custom properties a tab / panel / menu row reads its colours from. */
export function profileTabVars(id: ProfileTabId): string {
	const { c, tint, bd, soft } = PROFILE_TAB_STYLE[id];
	return `--tab-c:${c};--tab-tint:${tint};--tab-bd:${bd};--tab-soft:${soft}`;
}

export const profileTabId = (id: ProfileTabId) => `evacuee-profile-tab-${id}`;
export const profilePanelId = (id: ProfileTabId) => `evacuee-profile-panel-${id}`;
