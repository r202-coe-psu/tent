<script lang="ts">
	import Gauge from '@lucide/svelte/icons/gauge';
	import type { StatusGroup } from '../domain/donation-overview';
	import { STATUS_GROUP_LABELS } from './donation-overview-view';

	interface Props {
		counts: Record<StatusGroup, number>;
		/** The range in words, e.g. "7 วันที่ผ่านมา". */
		period: string;
	}

	let { counts, period }: Props = $props();

	const GROUPS = Object.keys(STATUS_GROUP_LABELS) as StatusGroup[];
	const total = $derived(GROUPS.reduce((sum, group) => sum + counts[group], 0));
	const longest = $derived(Math.max(1, ...GROUPS.map((group) => counts[group])));
</script>

<section
	aria-labelledby="donation-statuses"
	class="min-w-0 flex-[5_1_380px] rounded-xl border border-slate-200 bg-white p-5 shadow-2xs"
>
	<h3 id="donation-statuses" class="flex items-center gap-2 font-semibold text-slate-900">
		<Gauge class="size-4 shrink-0 text-primary" aria-hidden="true" />ใบบริจาคตามสถานะ
	</h3>
	<p class="text-sm text-slate-500">{period} · ทั้งหมด {total} ใบ</p>
	{#if total === 0}
		<p class="mt-4 rounded-lg bg-slate-50 px-3 py-6 text-center text-sm text-slate-500">
			ไม่มีใบบริจาคในช่วงนี้
		</p>
	{:else}
		<ul class="mt-4 flex flex-col gap-3">
			{#each GROUPS as group (group)}
				<li class="flex items-center gap-3">
					<span class="w-36 shrink-0 text-sm font-medium text-slate-700">
						{STATUS_GROUP_LABELS[group]}
					</span>
					<span class="h-3 flex-auto overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
						<span
							class="block h-full rounded-full bg-domain-donation-strong"
							style="width: {(counts[group] / longest) * 100}%"
						></span>
					</span>
					<span class="w-10 shrink-0 text-right font-bold text-slate-900">{counts[group]}</span>
				</li>
			{/each}
		</ul>
	{/if}
</section>
