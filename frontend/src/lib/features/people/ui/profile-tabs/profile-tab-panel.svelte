<script lang="ts">
	import type { Snippet } from 'svelte';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import { TAB_TONE_CLASS, type TabTone } from '$lib/components/folder-tabs';

	let {
		panelId,
		tabId,
		tone,
		title,
		desc,
		backLabel,
		mobileMenuOpen,
		meta = '',
		action,
		onBackToMenu,
		children
	}: {
		panelId: string;
		/** DOM id of the tab button that names this panel. */
		tabId: string;
		tone: TabTone;
		title: string;
		desc: string;
		backLabel: string;
		/** At <=640px the panel is hidden while the section menu is showing. */
		mobileMenuOpen: boolean;
		/** Right-aligned hint in the header card (e.g. last edited). */
		meta?: string;
		/** Button at the end of the header card, for a panel edited as a whole. */
		action?: Snippet;
		onBackToMenu: () => void;
		children: Snippet;
	} = $props();
</script>

<div
	role="tabpanel"
	id={panelId}
	tabindex="-1"
	aria-labelledby={tabId}
	class="mt-3 flex min-w-0 flex-col gap-3 rounded-2xl p-3 outline-none min-[641px]:mt-0 min-[641px]:gap-5 min-[641px]:rounded-t-none min-[641px]:rounded-b-2xl min-[641px]:p-5 {TAB_TONE_CLASS[
		tone
	].panel} {mobileMenuOpen ? 'max-[641px]:hidden' : ''}"
>
	<button
		type="button"
		onclick={onBackToMenu}
		class="inline-flex min-h-11 cursor-pointer items-center gap-1 self-start rounded-md pr-3 text-sm font-semibold text-slate-700 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none min-[641px]:hidden"
	>
		<ChevronLeft class="size-4" />
		{backLabel}
	</button>
	<header
		class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E2E8F0] bg-white px-4 py-4 min-[641px]:px-5"
	>
		<div class="min-w-0 flex-[1_1_20rem]">
			<h2 class="text-xl font-bold break-words text-[#0F172A]">{title}</h2>
			<p class="mt-0.5 text-sm break-words text-[#64748B]">{desc}</p>
		</div>
		{#if meta}
			<span class="text-sm text-[#64748B] tabular-nums">{meta}</span>
		{/if}
		{@render action?.()}
	</header>
	{@render children()}
</div>
