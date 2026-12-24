<script lang="ts">
	/**
	 * One white card of a volunteer profile topic (#1743): tinted icon tile, title and an optional
	 * action, the same shape as the evacuee profile's cards.
	 */
	import type { Component, Snippet } from 'svelte';
	import { PROFILE_TAB_STYLE } from '$lib/features/people';

	let {
		title,
		icon: Icon,
		tone,
		action,
		children
	}: {
		title: string;
		icon: Component<{ class?: string }>;
		/** Which evacuee topic colour the tile takes. */
		tone: keyof typeof PROFILE_TAB_STYLE;
		action?: Snippet;
		children: Snippet;
	} = $props();

	const colors = $derived(PROFILE_TAB_STYLE[tone]);
</script>

<section
	class="min-w-0 rounded-xl border border-[#E2E8F0] bg-white p-4 min-[641px]:rounded-2xl min-[641px]:p-5"
>
	<div class="mb-3 flex items-center justify-between gap-2">
		<div class="flex min-w-0 items-center gap-2.5">
			<span
				class="flex size-9 shrink-0 items-center justify-center rounded-[10px]"
				style="background:{colors.soft};color:{colors.c}"
				aria-hidden="true"
			>
				<Icon class="size-[18px]" />
			</span>
			<h3 class="text-lg font-bold break-words text-[#0F172A]">{title}</h3>
		</div>
		{#if action}{@render action()}{/if}
	</div>
	{@render children()}
</section>
