<script lang="ts">
	import type { Snippet } from 'svelte';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { EVACUEE_PROFILE_I18N } from '../../_constants/evacuee-profile.i18n';
	import ProfileTabPanel from '../../profile-tabs/profile-tab-panel.svelte';
	import type { ProfileTabId } from './evacuee-profile-tabs';
	import { PROFILE_TAB_STYLE, profilePanelId, profileTabId } from './evacuee-profile-tab-style';

	let {
		tab,
		mobileMenuOpen,
		meta = '',
		onBackToMenu,
		children
	}: {
		tab: ProfileTabId;
		mobileMenuOpen: boolean;
		meta?: string;
		onBackToMenu: () => void;
		children: Snippet;
	} = $props();

	const t = $derived(getTranslation(EVACUEE_PROFILE_I18N, langState.current).tabs);
</script>

<ProfileTabPanel
	panelId={profilePanelId(tab)}
	tabId={profileTabId(tab)}
	tone={PROFILE_TAB_STYLE[tab].tone}
	title={t[tab].title}
	desc={t[tab].desc}
	backLabel={t.backToMenu}
	{mobileMenuOpen}
	{meta}
	{onBackToMenu}
	{children}
/>
