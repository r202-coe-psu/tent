<script lang="ts">
	import ChartColumn from '@lucide/svelte/icons/chart-column';
	import type { DailyReceived } from '../domain/donation-overview';
	import { CHANNEL_LABELS, chartTicks, dayAxisLabel } from './donation-overview-view';

	/** One entry per day of the range, oldest first. */
	let { days, today }: { days: readonly DailyReceived[]; today: string } = $props();

	const PLOT_PX = 160;
	/** The top tick sits below the edge of the plot, which leaves room for the number on a bar. */
	const TOP_TICK_PX = 150;
	/** Bottom to top of a bar. */
	const SERIES = [
		{ key: 'public', short: 'เว็บ', label: CHANNEL_LABELS.public, color: '#C2410C' },
		{ key: 'm6', short: 'M6', label: CHANNEL_LABELS.m6, color: '#2A78D6' },
		{ key: 'walkIn', short: 'หน้างาน', label: CHANNEL_LABELS.walk_in, color: '#1BAF7A' }
	] as const;

	const cols = $derived(
		days.map((day) => ({
			...day,
			total: day.public + day.m6 + day.walkIn,
			label: dayAxisLabel(day.day, today, days.length)
		}))
	);
	const isEmpty = $derived(cols.every((col) => col.total === 0));
	const ticks = $derived(chartTicks(Math.max(0, ...cols.map((col) => col.total))));
	const px = (n: number) => (n / ticks[ticks.length - 1]) * TOP_TICK_PX;

	let pointed = $state<string | null>(null);
	const active = $derived(cols.find((col) => col.day === pointed) ?? cols[cols.length - 1]);
	const activeName = $derived(
		cols.length <= 7 && active.day !== today ? `วัน${active.label}` : active.label
	);

	// A long range has no room for wide gaps or for a name under every bar.
	const gap = $derived(cols.length <= 10 ? 'gap-3' : cols.length <= 31 ? 'gap-1' : 'gap-0');
	const nameEvery = $derived(Math.ceil(cols.length / 7));
	const isNamed = (index: number) => (cols.length - 1 - index) % nameEvery === 0;
</script>

<section
	aria-labelledby="donation-daily"
	class="min-w-0 flex-[7_1_560px] rounded-xl border border-slate-200 bg-white p-5 shadow-2xs"
>
	<div class="flex flex-wrap items-baseline justify-between gap-2">
		<h3 id="donation-daily" class="flex items-center gap-2 font-semibold text-slate-900">
			<ChartColumn class="size-4 shrink-0 text-primary" aria-hidden="true" />รับจริงรายวัน
			แยกตามช่องทาง
		</h3>
		<ul class="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-600">
			{#each SERIES as series (series.key)}
				<li class="inline-flex items-center gap-1.5">
					<span
						class="size-2.5 rounded-[3px]"
						style="background-color: {series.color}"
						aria-hidden="true"
					></span>{series.label}
				</li>
			{/each}
		</ul>
	</div>
	{#if isEmpty}
		<p class="mt-4 rounded-lg bg-slate-50 px-3 py-16 text-center text-sm text-slate-500">
			ไม่มีการรับของในช่วงนี้
		</p>
	{:else}
		<p class="mt-3 min-h-6 text-sm text-slate-600" aria-live="polite">
			<b class="font-bold text-slate-900">{activeName}</b> ·
			<b class="font-bold text-slate-900">{active.total}</b> ใบ
			<span class="text-slate-500"
				>({SERIES.map((series) => `${series.short} ${active[series.key]}`).join(' · ')})</span
			>
		</p>
		<div
			role="group"
			aria-label="กราฟแท่งซ้อนจำนวนใบบริจาคที่รับจริงรายวัน {cols.length} วัน"
			class="mt-2 pt-2.5"
		>
			<div class="flex gap-2">
				<div class="relative w-8 shrink-0" style="height: {PLOT_PX}px" aria-hidden="true">
					{#each ticks as tick (tick)}
						<span
							class="absolute right-0 translate-y-1/2 text-xs text-slate-500"
							style="bottom: {px(tick)}px">{tick}</span
						>
					{/each}
				</div>
				<div class="relative min-w-0 flex-auto" style="height: {PLOT_PX}px">
					{#each ticks as tick (tick)}
						<div class="absolute inset-x-0 h-px bg-slate-200" style="bottom: {px(tick)}px"></div>
					{/each}
					<div class="absolute inset-0 flex items-end {gap}">
						{#each cols as col, index (col.day)}
							<button
								type="button"
								data-day={col.day}
								aria-label="{col.label} รวม {col.total} ใบ {SERIES.map(
									(series) => `${series.short} ${col[series.key]}`
								).join(' ')}"
								class="flex h-full min-w-0 flex-1 cursor-default flex-col items-center justify-end gap-1 rounded-sm transition-opacity focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:outline-none {col.day ===
								active.day
									? ''
									: 'opacity-55'}"
								onmouseenter={() => (pointed = col.day)}
								onmouseleave={() => (pointed = null)}
								onfocus={() => (pointed = col.day)}
								onblur={() => (pointed = null)}
							>
								{#if index === cols.length - 1}
									<span class="text-xs leading-none font-bold text-slate-900">{col.total}</span>
								{/if}
								<span
									class="flex w-full max-w-6 flex-col-reverse gap-0.5 overflow-hidden rounded-t"
								>
									{#each SERIES.filter((series) => col[series.key] > 0) as series (series.key)}
										<span
											class="block"
											style="height: {px(col[series.key])}px; background-color: {series.color}"
										></span>
									{/each}
								</span>
							</button>
						{/each}
					</div>
				</div>
			</div>
			<div class="mt-1.5 ml-10 flex {gap}" aria-hidden="true">
				{#each cols as col, index (col.day)}
					<div class="flex min-w-0 flex-1 justify-center text-xs whitespace-nowrap text-slate-500">
						{isNamed(index) ? col.label : ''}
					</div>
				{/each}
			</div>
		</div>
		<details class="mt-2">
			<summary
				class="flex min-h-11 cursor-pointer items-center rounded-sm text-sm font-semibold text-domain-donation-text focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:outline-none"
			>
				ดูเป็นตาราง
			</summary>
			<div class="max-h-96 overflow-y-auto">
				<table class="w-full table-fixed text-sm">
					<caption class="sr-only">ใบบริจาคที่รับจริงรายวัน แยกช่องทาง</caption>
					<thead class="text-xs text-slate-500">
						<tr>
							<th scope="col" class="py-1.5 text-left font-semibold">วัน</th>
							{#each SERIES as series (series.key)}
								<th scope="col" class="py-1.5 text-right font-semibold">{series.short}</th>
							{/each}
							<th scope="col" class="py-1.5 text-right font-semibold">รวม</th>
						</tr>
					</thead>
					<tbody>
						{#each cols as col (col.day)}
							<tr class="border-t border-slate-100">
								<th scope="row" class="py-1.5 text-left font-normal">{col.label}</th>
								{#each SERIES as series (series.key)}
									<td class="py-1.5 text-right">{col[series.key]}</td>
								{/each}
								<td class="py-1.5 text-right font-bold text-slate-900">{col.total}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</details>
	{/if}
</section>
