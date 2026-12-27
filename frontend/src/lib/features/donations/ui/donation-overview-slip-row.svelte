<script lang="ts">
	import type { OverviewSlip } from '../domain/donation-overview';
	import SlipButton from './donation-overview-slip-button.svelte';
	import { lineLabel, phoneLabel, type LineName } from './donation-overview-view';

	interface Props {
		slip: OverviewSlip;
		lineName: LineName;
		/** How many more slips the same window has, where only the first is shown. */
		more?: number;
		/** Left out where the window above already carries the place and the button. */
		onOpen?: (slip: OverviewSlip) => void;
	}

	let { slip, lineName, more = 0, onOpen }: Props = $props();
</script>

<div
	data-slip={slip.id}
	class="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2.5 rounded-lg bg-slate-50 px-3 py-2.5"
>
	<div class={['flex min-w-0 flex-wrap gap-x-5 gap-y-2.5', !onOpen && 'col-span-2']}>
		<div class="min-w-0 flex-[1_1_200px]">
			<p class="text-sm font-semibold break-words text-slate-900">
				{slip.donorName || 'ไม่ระบุชื่อ'}
			</p>
			{#if slip.channel !== 'm6'}
				<p class="flex flex-wrap gap-x-3.5 gap-y-0.5 text-[13px] text-slate-600">
					<span>โทร {phoneLabel(slip.donorPhone)}</span>
					<span>ทะเบียน {slip.vehiclePlate ?? '—'}</span>
				</p>
			{/if}
			{#if onOpen}
				<p class="text-[13px] break-words text-slate-600">{slip.points.join(' และ ')}</p>
			{/if}
		</div>
		<div class="min-w-0 flex-[1_1_200px]">
			<p class="text-xs font-semibold text-slate-500">ของที่จะมาส่ง</p>
			<p class="text-sm leading-relaxed break-words text-slate-700">
				{slip.items.map((line) => lineLabel(line, lineName)).join(' · ')}
			</p>
		</div>
	</div>
	{#if onOpen}
		<SlipButton about={slip.ref} onclick={() => onOpen(slip)} />
	{/if}
	{#if more > 0}
		<p class="col-span-2 text-[13px] font-medium text-slate-500">และอีก {more} ใบในช่วงนี้</p>
	{/if}
</div>
