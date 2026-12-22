<script lang="ts">
	import type { Component, Snippet } from 'svelte';
	import Pencil from '@lucide/svelte/icons/pencil';
	import { TAB_TONE_CLASS, type TabTone } from '$lib/components/folder-tabs';

	let {
		title,
		subtitle = '',
		icon: Icon,
		tone,
		editAria,
		onOpenEdit,
		action,
		children
	}: {
		title: string;
		subtitle?: string;
		icon: Component<{ class?: string }>;
		tone: TabTone;
		/** Pencil is rendered only when both are given (read-only cards omit them). */
		editAria?: string;
		onOpenEdit?: () => void;
		/** Labelled button in place of the pencil. */
		action?: Snippet;
		children: Snippet;
	} = $props();
</script>

<!-- Design .card: white, 1px #E2E8F0, radius 12, padding 20, gap 16, soft shadow -->
<section
	class="flex min-w-0 flex-col gap-4 rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-[0_1px_1px_rgba(15,23,42,0.04)] max-[640px]:gap-3 max-[640px]:p-4"
>
	<!-- A labelled button drops below the title when both do not fit on one line. -->
	<div class={['flex items-center justify-between gap-3', action && 'flex-wrap']}>
		<div class={['flex min-w-0 items-center gap-2.5', action && 'max-w-full shrink-0']}>
			<span
				class="flex size-9 shrink-0 items-center justify-center rounded-[10px] {TAB_TONE_CLASS[tone]
					.soft}"
			>
				<Icon class="size-[18px]" />
			</span>
			{#if subtitle}
				<div class="min-w-0">
					<h3 class="m-0 text-[17px] font-bold break-words text-[#0F172A]">{title}</h3>
					<span class="text-[13px] text-[#64748B] tabular-nums">{subtitle}</span>
				</div>
			{:else}
				<h3 class="m-0 min-w-0 text-[17px] font-bold break-words text-[#0F172A]">{title}</h3>
			{/if}
		</div>
		{#if action}
			{@render action()}
		{:else if editAria && onOpenEdit}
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
