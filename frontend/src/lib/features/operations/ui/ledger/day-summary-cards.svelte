<script lang="ts">
	import type { Component } from 'svelte';
	import ArrowDownToLine from '@lucide/svelte/icons/arrow-down-to-line';
	import ArrowUpFromLine from '@lucide/svelte/icons/arrow-up-from-line';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import Truck from '@lucide/svelte/icons/truck';
	import ShoppingCart from '@lucide/svelte/icons/shopping-cart';
	import { Skeleton } from '$lib/components/ui/skeleton/index.js';
	import LedgerLoading from './ledger-loading.svelte';
	import type { DaySummaryCard, LedgerGroup } from './ledger-view';

	let {
		cards,
		label,
		loading = false
	}: { cards: DaySummaryCard[]; label: string; loading?: boolean } = $props();

	const TONE: Record<LedgerGroup, { number: string; icon: string; Icon: Component }> = {
		in: { number: 'text-emerald-800', icon: 'text-emerald-600', Icon: ArrowDownToLine },
		out: { number: 'text-orange-800', icon: 'text-orange-600', Icon: ArrowUpFromLine },
		adjust: { number: 'text-blue-800', icon: 'text-blue-600', Icon: SlidersHorizontal },
		transfer: { number: 'text-violet-800', icon: 'text-violet-600', Icon: Truck },
		self_purchased: { number: 'text-sky-800', icon: 'text-sky-600', Icon: ShoppingCart }
	};
</script>

<section
	aria-label={label}
	aria-busy={loading}
	class="grid grid-cols-2 gap-2.5 md:grid-cols-5 xl:gap-3"
>
	{#each cards as card (card.group)}
		{@const tone = TONE[card.group]}
		<div
			class="flex min-h-[72px] flex-col justify-center gap-0.5 rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5 shadow-2xs xl:min-h-28 xl:gap-1 xl:px-4 xl:py-3.5"
		>
			<span class="flex items-center justify-between gap-2">
				<span class="text-sm font-semibold text-slate-700">{card.label}</span>
				<tone.Icon class="h-4 w-4 shrink-0 {tone.icon}" aria-hidden="true" />
			</span>
			{#if loading}
				<Skeleton class="h-8 w-14 xl:h-9" />
				<Skeleton class="hidden h-4 w-28 xl:block" />
			{:else}
				<span class="text-2xl font-bold tabular-nums xl:text-3xl {tone.number}">
					{card.count ?? '—'}
				</span>
				<span class="hidden text-xs text-slate-500 xl:block">{card.hint}</span>
			{/if}
		</div>
	{/each}
	{#if loading}
		<div class="col-span-full"><LedgerLoading /></div>
	{/if}
</section>
