<script lang="ts">
	/**
	 * Folder tabs of the volunteer profile on a wide screen (>=641px), styled like the evacuee
	 * profile: equal columns, the active tab merges into the tinted panel below it. The row stays
	 * pinned under the back-office header while the page scrolls; pinned, the tabs turn into whole
	 * cards so they do not look joined to the content passing underneath. On a phone the page
	 * shows the topic list instead, so this stays hidden there.
	 */
	import { onMount, type Component } from 'svelte';
	import {
		PROFILE_TAB_STYLE,
		profileTabButtonStyle,
		profileTabIconStyle
	} from '$lib/features/people';
	import type { ProfileSectionKey } from '../domain/volunteer-profile-summary';

	type ProfileTabStyleKey = keyof typeof PROFILE_TAB_STYLE;

	let {
		tabs,
		active,
		onSelect
	}: {
		tabs: {
			key: ProfileSectionKey;
			label: string;
			short: string;
			/** Records behind the tab; absent while unknown, so a tab never shows a made-up zero. */
			count?: number;
			icon: Component<{ class?: string }>;
			style: ProfileTabStyleKey;
		}[];
		active: ProfileSectionKey;
		onSelect: (key: ProfileSectionKey) => void;
	} = $props();

	const idOf = (key: ProfileSectionKey) => `volunteer-profile-tab-${key}`;
	const panelOf = (key: ProfileSectionKey) => `volunteer-profile-panel-${key}`;

	// Pinned once the marker right before the row has scrolled above it.
	let marker = $state<HTMLElement | null>(null);
	let bar = $state<HTMLElement | null>(null);
	let stuck = $state(false);
	function measureStuck() {
		if (!marker || !bar) return;
		stuck = marker.getBoundingClientRect().top < bar.getBoundingClientRect().top - 1;
	}
	// The page may already be scrolled when the row appears, with no scroll event to follow.
	onMount(measureStuck);

	/** The bottom edge a pinned tab closes itself with. */
	function detachedStyle(style: ProfileTabStyleKey, selected: boolean): string {
		if (!stuck) return '';
		const edge = selected ? PROFILE_TAB_STYLE[style].bd : '#E2E8F0';
		return `;border-bottom:1px solid ${edge};margin-bottom:0`;
	}

	function onKeydown(event: KeyboardEvent, index: number) {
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
		const key = tabs[next]!.key;
		onSelect(key);
		document.getElementById(idOf(key))?.focus();
	}
</script>

<svelte:window onscroll={measureStuck} onresize={measureStuck} />

<div bind:this={marker} class="min-[641px]:-mt-2" aria-hidden="true"></div>
<div
	bind:this={bar}
	data-testid="volunteer-profile-tab-bar"
	class={[
		'sticky top-[var(--bo-sticky-top)] z-10 hidden min-w-0 bg-[#F8FAFC] pt-2 transition-shadow min-[641px]:block',
		stuck && '-mb-2 border-b border-slate-200 pb-2 shadow-sm'
	]}
>
	<div
		role="tablist"
		aria-label="หัวข้อโปรไฟล์อาสาสมัคร"
		style="grid-template-columns: repeat({tabs.length}, minmax(0, 1fr))"
		class="grid min-w-0 items-stretch gap-2 min-[641px]:@max-[1200px]:gap-1"
	>
		{#each tabs as tab, index (tab.key)}
			{@const selected = tab.key === active}
			<button
				type="button"
				role="tab"
				id={idOf(tab.key)}
				aria-label={tab.label}
				aria-selected={selected}
				aria-controls={selected ? panelOf(tab.key) : undefined}
				tabindex={selected ? 0 : -1}
				style="{profileTabButtonStyle(tab.style, selected)}{detachedStyle(tab.style, selected)}"
				onclick={() => onSelect(tab.key)}
				onkeydown={(event) => onKeydown(event, index)}
				class="{stuck
					? 'rounded-xl'
					: 'rounded-t-xl'} relative z-[1] -mb-px flex min-h-16 min-w-0 cursor-pointer items-center gap-2.5 overflow-hidden border px-3 py-2.5 text-left text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none min-[641px]:@max-[1200px]:min-h-14 min-[641px]:@max-[1200px]:gap-2 min-[641px]:@max-[1200px]:px-2.5 min-[641px]:@max-[1200px]:py-2 min-[641px]:@max-[1200px]:whitespace-nowrap min-[641px]:@max-[860px]:flex-col min-[641px]:@max-[860px]:justify-center min-[641px]:@max-[860px]:gap-1 min-[641px]:@max-[860px]:px-1 min-[641px]:@max-[860px]:text-center min-[641px]:@max-[860px]:text-xs"
			>
				<span
					style={profileTabIconStyle(tab.style, selected)}
					class="flex size-9 shrink-0 items-center justify-center rounded-[10px] min-[641px]:@max-[1200px]:size-[30px] min-[641px]:@max-[1200px]:rounded-lg"
				>
					<tab.icon class="size-5 min-[641px]:@max-[1200px]:size-4" />
				</span>
				<span
					class="min-w-0 flex-1 truncate py-0.5 leading-normal min-[641px]:@max-[860px]:max-w-full min-[641px]:@max-[860px]:flex-none"
				>
					<span class="min-[641px]:@max-[1200px]:hidden">{tab.label}</span>
					<span class="hidden min-[641px]:@max-[1200px]:inline">{tab.short}</span>
				</span>
				{#if tab.count !== undefined}
					<span
						data-tab-count
						class="min-w-6 shrink-0 rounded-full border border-[#E2E8F0] bg-white px-2 py-px text-center text-xs font-bold text-[#475569] tabular-nums min-[641px]:@max-[860px]:hidden"
					>
						{tab.count}
					</span>
				{/if}
			</button>
		{/each}
	</div>
</div>
