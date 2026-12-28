<script lang="ts">
	import type { Component, Snippet } from 'svelte';
	import ProfileCard from '../profile-tabs/profile-card.svelte';
	import type { ProfileTabId } from './tabs/evacuee-profile-tabs';
	import { PROFILE_TAB_STYLE } from './tabs/evacuee-profile-tab-style';

	let {
		tab,
		...card
	}: {
		title: string;
		icon: Component<{ class?: string }>;
		/** Tab whose colour tokens tint the icon tile. */
		tab: ProfileTabId;
		editAria?: string;
		onOpenEdit?: () => void;
		children: Snippet;
	} = $props();
</script>

<ProfileCard tone={PROFILE_TAB_STYLE[tab].tone} {...card} />
