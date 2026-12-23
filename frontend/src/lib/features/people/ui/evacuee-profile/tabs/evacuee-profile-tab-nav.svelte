<script lang="ts">
	import { onMount } from 'svelte';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import FolderTabs from '$lib/components/folder-tabs.svelte';
	import { TAB_TONE_CLASS, type FolderTab } from '$lib/components/folder-tabs';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { EVACUEE_PROFILE_I18N } from '../../_constants/evacuee-profile.i18n';
	import type { ProfileTabId } from './evacuee-profile-tabs';
	import {
		PROFILE_CHIP_TONE,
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
		/** At <=640px the nav is a settings-style menu, shown only while no section is open. */
		mobileMenuOpen: boolean;
		menuMeta?: ProfileMenuMeta;
		onSelect: (id: ProfileTabId) => void;
	} = $props();

	const t = $derived(getTranslation(EVACUEE_PROFILE_I18N, langState.current).tabs);

	const folderTabs = $derived(
		tabs.map((id): FolderTab<ProfileTabId> => {
			const { icon, tone } = PROFILE_TAB_STYLE[id];
			return {
				id,
				domId: profileTabId(id),
				// Only the active panel is mounted.
				panelId: id === active ? profilePanelId(id) : undefined,
				label: t[id].label,
				short: t[id].short,
				icon,
				tone
			};
		})
	);

	// Same pinning as the shelter settings tab bar: once the marker right before the bar has
	// scrolled above it, the tabs turn into whole cards so they do not look joined to the content
	// passing underneath.
	let marker = $state<HTMLElement | null>(null);
	let bar = $state<HTMLElement | null>(null);
	let stuck = $state(false);
	function measureStuck() {
		if (!marker || !bar) return;
		stuck = marker.getBoundingClientRect().top < bar.getBoundingClientRect().top - 1;
	}
	// The page may already be scrolled when the bar appears, with no scroll event to follow.
	onMount(measureStuck);
</script>

<svelte:window onscroll={measureStuck} onresize={measureStuck} />

<!-- Routes outside the back-office shell set `--profile-sticky-top` to their own chrome height. -->
<div bind:this={marker} class="min-[641px]:-mt-2" aria-hidden="true"></div>
<div
	bind:this={bar}
	data-testid="profile-tab-bar"
	class={[
		'sticky top-[var(--profile-sticky-top,var(--bo-sticky-top))] z-10 hidden min-w-0 bg-[#F8FAFC] pt-2 transition-shadow min-[641px]:block',
		stuck && '-mb-2 border-b border-slate-200 pb-2 shadow-sm'
	]}
>
	<FolderTabs tabs={folderTabs} {active} ariaLabel={t.navAria} detached={stuck} {onSelect} />
</div>

<!-- <=640px: design MobileMenu — one bordered group, 56px rows, solid colour tiles, chevrons -->
{#if mobileMenuOpen}
	<nav aria-label={t.menuAria} class="min-w-0 min-[641px]:hidden">
		<ul class="m-0 list-none overflow-hidden rounded-xl border border-[#E2E8F0] bg-white p-0">
			{#each tabs as id, index (id)}
				{@const style = PROFILE_TAB_STYLE[id]}
				{@const meta = menuMeta[id]}
				<li class={index === 0 ? '' : 'border-t border-[#E2E8F0]'}>
					<button
						type="button"
						data-profile-menu-item={id}
						onclick={() => onSelect(id)}
						class="box-border flex min-h-14 w-full cursor-pointer items-center gap-3 border-0 bg-white px-3.5 py-2 text-left text-[#0F172A] hover:bg-[#F8FAFC] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset active:bg-[#F8FAFC]"
					>
						<span
							data-menu-tile
							class="flex size-8 shrink-0 items-center justify-center rounded-lg {TAB_TONE_CLASS[
								style.tone
							].solid}"
						>
							<style.icon class="size-[18px]" />
						</span>
						<span class="flex min-w-0 flex-1 flex-col">
							<span class="text-base font-semibold text-[#0F172A]">{t[id].label}</span>
							<span class="text-sm text-[#64748B]">{meta?.sub ?? t[id].menuSub}</span>
						</span>
						{#if meta?.badge}
							<span
								data-menu-badge
								class={[
									'inline-flex shrink-0 items-center gap-1 rounded-full px-2 text-xs leading-5 font-medium whitespace-nowrap',
									PROFILE_CHIP_TONE[meta.badge.tone]
								]}>{meta.badge.label}</span
							>
						{/if}
						<ChevronRight data-menu-chevron class="size-[18px] shrink-0 text-[#94A3B8]" />
					</button>
				</li>
			{/each}
		</ul>
	</nav>
{/if}
