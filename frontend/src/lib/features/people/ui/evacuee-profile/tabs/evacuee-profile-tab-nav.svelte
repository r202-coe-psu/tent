<script lang="ts">
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { EVACUEE_PROFILE_I18N } from '../../_constants/evacuee-profile.i18n';
	import ProfileTabNav from '../../profile-tabs/profile-tab-nav.svelte';
	import type { ProfileTab } from '../../profile-tabs/profile-tabs';
	import type { ProfileTabId } from './evacuee-profile-tabs';
	import {
		PROFILE_TAB_STYLE,
		type ProfileMenuMeta,
		profilePanelId,
		profileTabId
	} from './evacuee-profile-tab-style';

	let {
		tabs,
		active,
		mobileMenuOpen,
		menuMeta = {},
		onSelect
	}: {
		tabs: ProfileTabId[];
		active: ProfileTabId;
		mobileMenuOpen: boolean;
		menuMeta?: ProfileMenuMeta;
		onSelect: (id: ProfileTabId) => void;
	} = $props();

	const t = $derived(getTranslation(EVACUEE_PROFILE_I18N, langState.current).tabs);

	const profileTabs = $derived(
		tabs.map((id): ProfileTab<ProfileTabId> => ({
			id,
			domId: profileTabId(id),
			panelId: profilePanelId(id),
			label: t[id].label,
			short: t[id].short,
			menuSub: t[id].menuSub,
			...PROFILE_TAB_STYLE[id]
		}))
	);
</script>

<ProfileTabNav
	tabs={profileTabs}
	{active}
	{mobileMenuOpen}
	{menuMeta}
	navAria={t.navAria}
	menuAria={t.menuAria}
	{onSelect}
/>
