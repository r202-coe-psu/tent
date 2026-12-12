<script lang="ts">
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { EVACUEE_PROFILE_I18N } from '../../_constants/evacuee-profile.i18n';
	import type { ProfileTabId } from './evacuee-profile-tabs';
	import {
		PROFILE_TAB_STYLE,
		profilePanelId,
		profileTabButtonStyle,
		profileTabIconStyle,
		profileTabId,
		profileTabVars
	} from './evacuee-profile-tab-style';

	let {
		tabs,
		active,
		mobileMenuOpen,
		onSelect
	}: {
		tabs: ProfileTabId[];
		active: ProfileTabId;
		/** At <=640px the nav is a settings-style menu, shown only while no section is open. */
		mobileMenuOpen: boolean;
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

<!-- >=641px: folder tabs, N equal columns; the panel below is attached to the active tab -->
<div
	role="tablist"
	aria-label={t.navAria}
	style="grid-template-columns: repeat({tabs.length}, minmax(0, 1fr))"
	class="hidden min-w-0 items-stretch gap-2 min-[641px]:grid min-[641px]:max-[1180px]:gap-1"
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
			aria-controls={profilePanelId(id)}
			tabindex={selected ? 0 : -1}
			style={profileTabButtonStyle(id, selected)}
			onclick={() => onSelect(id)}
			onkeydown={(event) => onTabKeydown(event, index)}
			class="relative z-[1] -mb-px flex min-h-16 min-w-0 cursor-pointer items-center gap-3 rounded-t-xl border px-3.5 py-2.5 text-left text-[15px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7] min-[641px]:max-[1180px]:min-h-14 min-[641px]:max-[1180px]:gap-2 min-[641px]:max-[1180px]:px-2.5 min-[641px]:max-[1180px]:py-2 min-[641px]:max-[1180px]:text-sm min-[641px]:max-[1180px]:whitespace-nowrap min-[641px]:max-[900px]:flex-col min-[641px]:max-[900px]:justify-center min-[641px]:max-[900px]:gap-1 min-[641px]:max-[900px]:px-1 min-[641px]:max-[900px]:text-center min-[641px]:max-[900px]:text-[13px]"
		>
			<span
				style={profileTabIconStyle(id, selected)}
				class="flex size-10 shrink-0 items-center justify-center rounded-[10px] min-[641px]:max-[1180px]:size-[30px] min-[641px]:max-[1180px]:rounded-lg"
			>
				<style.icon class="size-5 min-[641px]:max-[1180px]:size-4" />
			</span>
			<span class="min-w-0 flex-1 leading-[1.3]">
				<span class="tl-full min-[641px]:max-[1180px]:hidden">{t[id].label}</span>
				<span class="tl-short hidden min-[641px]:max-[1180px]:inline">{t[id].short}</span>
			</span>
		</button>
	{/each}
</div>

<!-- <=640px: settings-style menu list; tapping a row opens that section -->
{#if mobileMenuOpen}
	<nav aria-label={t.menuAria} class="min-w-0 min-[641px]:hidden">
		<ul class="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
			{#each tabs as id (id)}
				{@const style = PROFILE_TAB_STYLE[id]}
				<li>
					<button
						type="button"
						data-profile-menu-item={id}
						style={profileTabVars(id)}
						onclick={() => onSelect(id)}
						class="flex min-h-16 w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#0284C7]"
					>
						<span
							class="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-[var(--tab-soft)] text-[var(--tab-c)]"
						>
							<style.icon class="size-5" />
						</span>
						<span class="min-w-0 flex-1">
							<span class="block text-sm font-bold text-foreground">{t[id].label}</span>
							<span class="mt-0.5 block text-xs break-words text-muted-foreground"
								>{t[id].desc}</span
							>
						</span>
						<ChevronRight class="size-4 shrink-0 text-muted-foreground" />
					</button>
				</li>
			{/each}
		</ul>
	</nav>
{/if}
