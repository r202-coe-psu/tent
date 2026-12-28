<script lang="ts">
	import type { Component } from 'svelte';
	import CalendarX from '@lucide/svelte/icons/calendar-x';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import Hourglass from '@lucide/svelte/icons/hourglass';
	import PackageX from '@lucide/svelte/icons/package-x';
	import TrendingDown from '@lucide/svelte/icons/trending-down';
	import type { SectionState } from '../application/overview.svelte';
	import {
		STOCK_CARD_KEYS,
		type StockCardKey,
		type StockGroup,
		type StockGroupKey
	} from '../domain/stock-status';
	import SectionBody from './section-body.svelte';
	import { STOCK_CARD_TEXT, STOCK_GROUP_LABELS } from './stock-labels';
	import { CARD_BUTTON, SECTION_TITLE } from './styles';

	let {
		group,
		state,
		thresholdsIncomplete,
		onshow
	}: {
		group: StockGroupKey;
		state: SectionState<Record<StockGroupKey, StockGroup>>;
		/** The people count failed to load, so "running low" may miss items. */
		thresholdsIncomplete: boolean;
		onshow: (card: StockCardKey) => void;
	} = $props();

	const NEUTRAL = 'border-slate-200/80 bg-white';
	/** `frame` colours the card once it holds an item; an empty card stays neutral. */
	const LOOK: Record<StockCardKey, { icon: Component; color: string; frame: string }> = {
		empty: { icon: PackageX, color: 'text-red-700', frame: 'border-red-200 bg-red-50' },
		low: { icon: TrendingDown, color: 'text-amber-700', frame: 'border-amber-200 bg-red-50' },
		expired: { icon: CalendarX, color: 'text-red-700', frame: 'border-red-200 bg-white' },
		expiring: { icon: Hourglass, color: 'text-amber-700', frame: 'border-orange-200 bg-white' },
		normal: { icon: CircleCheck, color: 'text-emerald-700', frame: NEUTRAL }
	};
</script>

<section>
	<h2 class={SECTION_TITLE}>{STOCK_GROUP_LABELS[group]}</h2>
	<SectionBody {state}>
		{#snippet children(groups)}
			{#if thresholdsIncomplete}
				<p class="mt-1 text-sm text-amber-800">
					โหลดจำนวนผู้พักพิงไม่สำเร็จ การ์ด "ใกล้หมด" อาจไม่ครบ
				</p>
			{/if}
			{#if groups[group].brokenNames.length > 0}
				<p role="alert" class="mt-1 text-sm text-amber-800">
					ประวัติคลังของ {groups[group].brokenNames.join(', ')} ไม่สอดคล้องกัน จึงบอกวันหมดอายุไม่ได้
					กรุณาแจ้งผู้ดูแลระบบ
				</p>
			{/if}
			<div class="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
				{#each STOCK_CARD_KEYS as key (key)}
					{@const count = groups[group].cards[key].length}
					{@const look = LOOK[key]}
					<button
						type="button"
						disabled={count === 0}
						onclick={() => onshow(key)}
						class="flex min-h-28 flex-col items-start gap-1 rounded-xl border p-4 shadow-2xs enabled:hover:shadow-sm {count >
						0
							? look.frame
							: NEUTRAL} {CARD_BUTTON}"
					>
						<span class="flex items-center gap-1.5 text-sm font-semibold text-slate-700">
							<look.icon
								class="h-4 w-4 shrink-0 {count > 0 ? look.color : 'text-slate-400'}"
								aria-hidden="true"
							/>
							{STOCK_CARD_TEXT[key].label}
						</span>
						<span class="flex flex-wrap items-baseline gap-x-1.5">
							<span
								class="text-2xl font-bold tabular-nums {count > 0 ? look.color : 'text-slate-500'}"
							>
								{count.toLocaleString('th-TH')}
							</span>
							<span class="text-sm text-slate-600">รายการ</span>
						</span>
						<span class="text-xs text-slate-600">{STOCK_CARD_TEXT[key].rule}</span>
					</button>
				{/each}
			</div>
		{/snippet}
	</SectionBody>
</section>
