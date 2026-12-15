<script lang="ts">
	import type { Component } from 'svelte';
	import CalendarX from '@lucide/svelte/icons/calendar-x';
	import PackageX from '@lucide/svelte/icons/package-x';
	import TrendingDown from '@lucide/svelte/icons/trending-down';
	import Hourglass from '@lucide/svelte/icons/hourglass';
	import Info from '@lucide/svelte/icons/info';
	import * as Tooltip from '$lib/components/ui/tooltip/index.js';
	import { EXPIRING_SOON_DAYS } from '../../domain/stock-summary';
	import type { AttentionCounts, StockStatusFilter } from './stock-view';

	type CardKey = keyof AttentionCounts;

	let {
		counts,
		selected,
		onselect
	}: {
		counts: AttentionCounts;
		selected: StockStatusFilter | 'all';
		/** Clicking the selected card again passes 'all' (clears the filter). */
		onselect: (status: StockStatusFilter | 'all') => void;
	} = $props();

	type CardDef = {
		key: CardKey;
		label: string;
		hint: string;
		/** How the count is worked out, shown in the ⓘ tooltip. */
		formula: string;
		tone: 'critical' | 'warning';
		icon: Component;
	};

	/** Read left to right: quantity ("already happened" → "about to happen"), then expiry. */
	const CARDS: CardDef[] = [
		{
			key: 'empty',
			label: 'ของหมด',
			hint: 'ไม่มีของเหลือ',
			formula: 'นับรายการที่คงเหลือในคลัง ≤ 0',
			tone: 'critical',
			icon: PackageX
		},
		{
			key: 'low',
			label: 'เหลือน้อย',
			hint: 'ต่ำกว่าเกณฑ์สั่งเพิ่ม',
			formula:
				'นับรายการที่คงเหลือ ≤ เกณฑ์สั่งเพิ่ม · เกณฑ์ = ผู้พักพิง × อัตราใช้ต่อคน × วันสำรอง (ถ้าไม่ตั้งอัตรา ใช้เกณฑ์คงที่ที่ตั้งไว้)',
			tone: 'warning',
			icon: TrendingDown
		},
		{
			key: 'expired',
			label: 'หมดอายุแล้ว',
			hint: 'ต้องคัดออก / เขียนทิ้ง',
			formula: 'นับรายการที่มีล็อตยังมีของ และวันหมดอายุเลยวันนี้ไปแล้ว',
			tone: 'critical',
			icon: CalendarX
		},
		{
			key: 'expiring',
			label: 'ใกล้หมดอายุ',
			hint: `ภายใน ${EXPIRING_SOON_DAYS} วัน`,
			formula: `นับรายการที่ล็อตแรกสุดจะหมดอายุภายใน ${EXPIRING_SOON_DAYS} วันนับจากวันนี้`,
			tone: 'warning',
			icon: Hourglass
		}
	];

	const NUMBER_CLASS = { critical: 'text-red-700', warning: 'text-amber-700' };
	const ICON_CLASS = { critical: 'text-red-600', warning: 'text-amber-600' };
</script>

<section
	aria-label="สรุปสิ่งที่ต้องจัดการ"
	class="grid grid-cols-2 gap-2.5 md:grid-cols-4 xl:gap-3"
>
	{#each CARDS as card (card.key)}
		{@const isSelected = selected === card.key}
		<div class="relative">
			<button
				type="button"
				aria-pressed={isSelected}
				onclick={() => onselect(isSelected ? 'all' : card.key)}
				class="flex h-full min-h-[72px] w-full flex-col items-start justify-center gap-0.5 rounded-xl px-3.5 py-2.5 text-left transition-colors focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 focus-visible:outline-none xl:min-h-28 xl:gap-1 xl:px-4 xl:py-3.5 {isSelected
					? 'border-2 border-[#0284C7] bg-sky-50'
					: 'border border-slate-200/80 bg-white shadow-2xs hover:border-slate-300'}"
			>
				<!-- Right padding leaves room for the ⓘ button, which sits over the card. -->
				<span class="flex w-full items-center gap-1.5 pr-7">
					<card.icon class="h-4 w-4 shrink-0 {ICON_CLASS[card.tone]}" aria-hidden="true" />
					<span class="text-sm font-semibold text-slate-700">{card.label}</span>
				</span>
				<span class="text-2xl font-bold tabular-nums xl:text-3xl {NUMBER_CLASS[card.tone]}">
					{counts[card.key]}
				</span>
				<span class="hidden text-xs text-slate-500 xl:block">{card.hint}</span>
			</button>
			<!-- A sibling of the card button, not inside it: a button may not nest another. -->
			<Tooltip.Provider delayDuration={150}>
				<Tooltip.Root>
					<Tooltip.Trigger
						type="button"
						aria-label="วิธีคำนวณ {card.label}"
						class="absolute top-1.5 right-1.5 flex h-8 w-8 items-center justify-center rounded-full text-slate-400 hover:text-slate-700 focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:outline-none"
					>
						<Info class="h-3.5 w-3.5" aria-hidden="true" />
					</Tooltip.Trigger>
					<Tooltip.Content class="max-w-64 text-xs leading-relaxed">{card.formula}</Tooltip.Content>
				</Tooltip.Root>
			</Tooltip.Provider>
		</div>
	{/each}
</section>
