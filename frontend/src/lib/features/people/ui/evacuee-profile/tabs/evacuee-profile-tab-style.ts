import type { Component } from 'svelte';
import Heart from '@lucide/svelte/icons/heart';
import NotebookPen from '@lucide/svelte/icons/notebook-pen';
import ShieldCheck from '@lucide/svelte/icons/shield-check';
import User from '@lucide/svelte/icons/user';
import Users from '@lucide/svelte/icons/users';
import Utensils from '@lucide/svelte/icons/utensils';
import type { TabTone } from '$lib/components/folder-tabs';
import type { TabMenuMeta } from '../../profile-tabs/profile-tabs';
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

export {
	CHIP_CLASS as PROFILE_CHIP_CLASS,
	CHIP_TONE_CLASS as PROFILE_CHIP_TONE
} from '../../profile-tabs/profile-tabs';

export type ProfileMenuMeta = TabMenuMeta<ProfileTabId>;
