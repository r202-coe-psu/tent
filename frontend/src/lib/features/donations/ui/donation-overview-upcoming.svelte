<script lang="ts">
	import Calendar from '@lucide/svelte/icons/calendar';
	import type { OverviewSlip } from '../domain/donation-overview';
	import ListDialog from './donation-overview-list-dialog.svelte';
	import MoreButton from './donation-overview-more-button.svelte';
	import SlipButton from './donation-overview-slip-button.svelte';
	import SlipRow from './donation-overview-slip-row.svelte';
	import { placesLabel, slipsByWindow, type LineName } from './donation-overview-view';

	interface Props {
		slips: readonly OverviewSlip[];
		today: string;
		lineName: LineName;
		onOpen: (slip: OverviewSlip) => void;
	}

	let { slips, today, lineName, onOpen }: Props = $props();

	const TITLE = 'ช่วงเวลานัดส่งที่จะถึง';
	const WINDOWS_SHOWN = 3;

	const windows = $derived(slipsByWindow(slips, today));
	const dayCount = $derived(new Set(slips.map((slip) => slip.appointment.day)).size);
	/** Open on one window when its slips were asked for, else on the whole list. */
	let list = $state.raw<{ start?: OverviewSlip } | null>(null);
</script>

<section
	aria-labelledby="donation-upcoming"
	class={[
		'flex min-w-0 flex-[1_1_380px] flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-2xs',
		// A short list keeps its own height instead of leaving a gap below it.
		windows.length < WINDOWS_SHOWN && 'self-start'
	]}
>
	<h3 id="donation-upcoming" class="flex items-center gap-2 font-semibold text-slate-900">
		<Calendar class="size-4 shrink-0 text-primary" aria-hidden="true" />{TITLE}
	</h3>
	<p class="text-sm text-slate-500">ของที่ผู้บริจาคนัดมาส่งในแต่ละช่วง</p>
	{#if slips.length === 0}
		<p class="mt-4 rounded-lg bg-slate-50 px-3 py-6 text-center text-sm text-slate-500">
			ยังไม่มีนัดส่งที่จะถึง
		</p>
	{:else}
		<ul class="mt-2">
			{#each windows.slice(0, WINDOWS_SHOWN) as window (window.key)}
				{@const [first] = window.slips}
				{@const count = window.slips.length}
				<li class="flex flex-col gap-2.5 border-t border-slate-100 py-3.5">
					<div class="flex items-start justify-between gap-4">
						<div class="min-w-0">
							<p class="font-semibold text-slate-900">
								{window.day} <span class="whitespace-nowrap">{window.time}</span>
								{#if count > 1}
									<span class="text-sm font-medium whitespace-nowrap text-slate-500">
										· {count} ใบ
									</span>
								{/if}
							</p>
							<p class="text-sm break-words text-slate-500">{placesLabel(window.slips)}</p>
						</div>
						{#if count > 1}
							<SlipButton
								label="ดูทั้ง {count} ใบ"
								about="{window.day} {window.time}"
								onclick={() => (list = { start: first })}
							/>
						{:else}
							<SlipButton about={first.ref} onclick={() => onOpen(first)} />
						{/if}
					</div>
					<SlipRow slip={first} {lineName} more={count - 1} />
				</li>
			{/each}
		</ul>
		{#if windows.length > WINDOWS_SHOWN}
			<div class="mt-auto border-t border-slate-100 pt-2">
				<MoreButton
					label="ดูทั้งหมด {slips.length} ใบ · {dayCount} วัน"
					onclick={() => (list = {})}
				/>
			</div>
		{/if}
	{/if}
</section>

{#if list}
	<ListDialog
		title={TITLE}
		{slips}
		start={list.start}
		{today}
		{lineName}
		{onOpen}
		onClose={() => (list = null)}
	/>
{/if}
