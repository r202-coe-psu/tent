<script lang="ts">
	import type { Snippet } from 'svelte';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import { TAB_TONE_CLASS } from '$lib/components/folder-tabs';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { EVACUEE_PROFILE_I18N } from '../../_constants/evacuee-profile.i18n';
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
		/** At <=640px the panel is hidden while the section menu is showing. */
		mobileMenuOpen: boolean;
		/** Right-aligned hint in the header card (e.g. last edited). */
		meta?: string;
		onBackToMenu: () => void;
		children: Snippet;
	} = $props();

	const t = $derived(getTranslation(EVACUEE_PROFILE_I18N, langState.current).tabs);
</script>

<div
	role="tabpanel"
	id={profilePanelId(tab)}
	aria-labelledby={profileTabId(tab)}
	class="mt-3 flex min-w-0 flex-col gap-3 rounded-2xl p-3 min-[641px]:mt-0 min-[641px]:gap-5 min-[641px]:rounded-t-none min-[641px]:rounded-b-2xl min-[641px]:p-5 {TAB_TONE_CLASS[
		PROFILE_TAB_STYLE[tab].tone
	].panel} {mobileMenuOpen ? 'max-[641px]:hidden' : ''}"
>
	<button
		type="button"
		onclick={onBackToMenu}
		class="inline-flex min-h-11 cursor-pointer items-center gap-1 self-start rounded-md pr-3 text-sm font-semibold text-slate-700 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none min-[641px]:hidden"
	>
		<ChevronLeft class="size-4" />
		{t.backToMenu}
	</button>
	<header
		class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E2E8F0] bg-white px-4 py-4 min-[641px]:px-5"
	>
		<div class="min-w-0 flex-[1_1_20rem]">
			<h2 class="text-xl font-bold break-words text-[#0F172A]">{t[tab].title}</h2>
			<p class="mt-0.5 text-sm break-words text-[#64748B]">{t[tab].desc}</p>
		</div>
		{#if meta}
			<span class="text-sm text-[#64748B] tabular-nums">{meta}</span>
		{/if}
	</header>
	{@render children()}
</div>
