<script lang="ts" generics="Id extends string">
	import { tick } from 'svelte';
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import { TAB_TONE_CLASS, folderTabClass, type FolderTab } from './folder-tabs';

	let {
		tabs,
		active,
		ariaLabel,
		detached = false,
		onSelect
	}: {
		tabs: FolderTab<Id>[];
		active: Id;
		ariaLabel: string;
		/** Draw whole cards instead of folder tabs, for a pinned row away from its panel. */
		detached?: boolean;
		onSelect: (id: Id) => void;
	} = $props();

	async function onTabKeydown(event: KeyboardEvent, index: number) {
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
		const { id, domId } = tabs[next]!;
		onSelect(id);
		await tick();
		document.getElementById(domId)?.focus();
	}
</script>

<!-- Folder tabs, N equal columns; the panel below is attached to the active tab.
     Compact / stacked sizes follow the row's own width, not the viewport. A phone-width row
     wraps into whole cards, three to a line, so no name is cut off. -->
<div class="@container relative z-[1] min-w-0">
	<div
		role="tablist"
		aria-label={ariaLabel}
		style="--tab-cols: {tabs.length}; --tab-cols-narrow: {Math.min(tabs.length, 3)}"
		class="grid min-w-0 grid-cols-[repeat(var(--tab-cols),minmax(0,1fr))] items-stretch gap-2 @max-[1200px]:gap-1 @max-[400px]:mb-2 @max-[400px]:grid-cols-[repeat(var(--tab-cols-narrow),minmax(0,1fr))] @max-[400px]:gap-2"
	>
		{#each tabs as tab, index (tab.id)}
			{@const selected = tab.id === active}
			<button
				type="button"
				role="tab"
				id={tab.domId}
				aria-label={tab.status ? `${tab.label} ${tab.status.label}` : tab.label}
				aria-selected={selected}
				aria-controls={tab.panelId}
				tabindex={selected ? 0 : -1}
				onclick={() => onSelect(tab.id)}
				onkeydown={(event) => onTabKeydown(event, index)}
				class={[
					'relative flex min-h-16 min-w-0 cursor-pointer items-center gap-2.5 overflow-hidden px-3 py-2.5 text-left text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset',
					'@max-[1200px]:min-h-14 @max-[1200px]:gap-2 @max-[1200px]:px-2.5 @max-[1200px]:py-2 @max-[1200px]:whitespace-nowrap',
					'@max-[860px]:flex-col @max-[860px]:justify-center @max-[860px]:gap-1 @max-[860px]:px-1 @max-[860px]:text-center @max-[860px]:text-xs',
					'@max-[400px]:mb-0 @max-[400px]:rounded-xl @max-[400px]:border-b',
					folderTabClass(tab.tone, selected, detached)
				]}
			>
				<span
					class={[
						'flex size-9 shrink-0 items-center justify-center rounded-[10px] @max-[1200px]:size-[30px] @max-[1200px]:rounded-lg',
						TAB_TONE_CLASS[tab.tone][selected ? 'solid' : 'soft']
					]}
				>
					<tab.icon class="size-5 @max-[1200px]:size-4" />
				</span>
				<span class="max-w-full min-w-0 truncate py-0.5 leading-normal">
					<span class="tl-full @max-[1200px]:hidden">{tab.label}</span>
					<span class="tl-short hidden @max-[1200px]:inline">{tab.short}</span>
				</span>
				{#if tab.count !== undefined}
					<span
						data-tab-count
						class="ml-auto min-w-6 shrink-0 rounded-full border border-slate-200 bg-white px-2 py-px text-center text-xs font-bold text-slate-600 tabular-nums @max-[860px]:hidden"
					>
						{tab.count}
					</span>
				{/if}
				{#if tab.status}
					<!-- In the corner, so the label keeps its full width when it appears. -->
					<span class="absolute top-1.5 right-1.5" data-testid="tab-{tab.status.kind}-{tab.id}">
						{#if tab.status.kind === 'invalid'}
							<AlertCircle class="size-4 text-red-600" aria-hidden="true" />
						{:else}
							<span class="block size-2.5 rounded-full bg-amber-500" aria-hidden="true"></span>
						{/if}
					</span>
				{/if}
			</button>
		{/each}
	</div>
</div>
