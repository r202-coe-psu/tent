<script lang="ts">
	import type { Component, Snippet } from 'svelte';
	import Pencil from '@lucide/svelte/icons/pencil';
	import { TAB_TONE_CLASS } from '$lib/components/folder-tabs';
	import type { ProfileTabId } from './tabs/evacuee-profile-tabs';
	import { PROFILE_TAB_STYLE } from './tabs/evacuee-profile-tab-style';

	let {
		title,
		icon: Icon,
		tab,
		editAria,
		onOpenEdit,
		children
	}: {
		title: string;
		icon: Component<{ class?: string }>;
		/** Tab whose colour tokens tint the icon tile. */
		tab: ProfileTabId;
		/** Pencil is rendered only when both are given (read-only cards omit them). */
		editAria?: string;
		onOpenEdit?: () => void;
		children: Snippet;
	} = $props();

	const tone = $derived(TAB_TONE_CLASS[PROFILE_TAB_STYLE[tab].tone]);
</script>

<!-- Design .card: white, 1px #E2E8F0, radius 12, padding 20, gap 16, soft shadow -->
<section
	class="flex min-w-0 flex-col gap-4 rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-[0_1px_1px_rgba(15,23,42,0.04)] max-[640px]:gap-3 max-[640px]:p-4"
>
	<div class="flex items-center justify-between gap-3">
		<div class="flex min-w-0 items-center gap-2.5">
			<span class="flex size-9 shrink-0 items-center justify-center rounded-[10px] {tone.soft}">
				<Icon class="size-[18px]" />
			</span>
			<h3 class="m-0 min-w-0 text-[17px] font-bold break-words text-[#0F172A]">{title}</h3>
		</div>
		{#if editAria && onOpenEdit}
			<button
				type="button"
				aria-label={editAria}
				title={editAria}
				aria-haspopup="dialog"
				onclick={onOpenEdit}
				class="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-[10px] text-[#475569] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F172A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7]"
			>
				<Pencil class="size-[18px]" />
			</button>
		{/if}
	</div>
	{@render children()}
</section>
