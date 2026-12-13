<script lang="ts">
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { EVACUEE_PROFILE_I18N } from '../../_constants/evacuee-profile.i18n';
	import type { ProfileTabId } from './evacuee-profile-tabs';
	import {
		PROFILE_CHIP_TONE,
		PROFILE_TAB_STYLE,
		type ProfileMenuMeta,
		profilePanelId,
		profileTabButtonStyle,
		profileTabIconStyle,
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

	function onTabKeydown(event: KeyboardEvent, index: number) {
		const last = tabs.length - 1;
		const next =
			event.key === 'ArrowRight'
				? (index + 1) % tabs.length
				: event.key === 'ArrowLeft'
					? (index - 1 + tabs.length) % tabs.length
					: event.key === 'Home'
						? 0
						: event.key === 'End'
							? last
							: null;
		if (next === null) return;
		event.preventDefault();
		const id = tabs[next]!;
		onSelect(id);
		document.getElementById(profileTabId(id))?.focus();
	}
</script>

<!-- >=641px: folder tabs, N equal columns; the panel below is attached to the active tab.
     Compact / stacked sizes follow the parent @container (the profile's content width). -->
<div
	role="tablist"
	aria-label={t.navAria}
	style="grid-template-columns: repeat({tabs.length}, minmax(0, 1fr))"
	class="hidden min-w-0 items-stretch gap-2 min-[641px]:grid min-[641px]:@max-[1280px]:gap-1"
>
	{#each tabs as id, index (id)}
		{@const style = PROFILE_TAB_STYLE[id]}
		{@const selected = id === active}
		<button
			type="button"
			role="tab"
			id={profileTabId(id)}
			aria-label={t[id].label}
			aria-selected={selected}
			aria-controls={selected ? profilePanelId(id) : undefined}
			tabindex={selected ? 0 : -1}
			style={profileTabButtonStyle(id, selected)}
			onclick={() => onSelect(id)}
			onkeydown={(event) => onTabKeydown(event, index)}
			class="relative z-[1] -mb-px flex min-h-16 min-w-0 cursor-pointer items-center gap-3 overflow-hidden rounded-t-xl border px-3.5 py-2.5 text-left text-base focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none min-[641px]:@max-[1280px]:min-h-14 min-[641px]:@max-[1280px]:gap-2 min-[641px]:@max-[1280px]:px-2.5 min-[641px]:@max-[1280px]:py-2 min-[641px]:@max-[1280px]:text-sm min-[641px]:@max-[1280px]:whitespace-nowrap min-[641px]:@max-[860px]:flex-col min-[641px]:@max-[860px]:justify-center min-[641px]:@max-[860px]:gap-1 min-[641px]:@max-[860px]:px-1 min-[641px]:@max-[860px]:text-center min-[641px]:@max-[860px]:text-xs"
		>
			<span
				style={profileTabIconStyle(id, selected)}
				class="flex size-10 shrink-0 items-center justify-center rounded-[10px] min-[641px]:@max-[1280px]:size-[30px] min-[641px]:@max-[1280px]:rounded-lg"
			>
				<style.icon class="size-5 min-[641px]:@max-[1280px]:size-4" />
			</span>
			<span
				class="min-w-0 flex-1 truncate py-0.5 leading-normal min-[641px]:@max-[860px]:max-w-full min-[641px]:@max-[860px]:flex-none"
			>
				<span class="tl-full min-[641px]:@max-[1280px]:hidden">{t[id].label}</span>
				<span class="tl-short hidden min-[641px]:@max-[1280px]:inline">{t[id].short}</span>
			</span>
		</button>
	{/each}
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
							style="background:{style.c}"
							class="flex size-8 shrink-0 items-center justify-center rounded-lg text-white"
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
								class="inline-flex shrink-0 items-center gap-1 rounded-full px-2 text-xs leading-5 font-medium whitespace-nowrap"
								style={PROFILE_CHIP_TONE[meta.badge.tone]}>{meta.badge.label}</span
							>
						{/if}
						<ChevronRight data-menu-chevron class="size-[18px] shrink-0 text-[#94A3B8]" />
					</button>
				</li>
			{/each}
		</ul>
	</nav>
{/if}
