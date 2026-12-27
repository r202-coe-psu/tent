<script lang="ts">
	import Users from '@lucide/svelte/icons/users';
	import type { AttendanceCounts, OverviewSlip } from '../domain/donation-overview';
	import ListDialog from './donation-overview-list-dialog.svelte';
	import MoreButton from './donation-overview-more-button.svelte';
	import SlipButton from './donation-overview-slip-button.svelte';
	import {
		appointmentLabel,
		attendanceShares,
		lineLabel,
		phoneLabel,
		type LineName
	} from './donation-overview-view';

	interface Props {
		counts: AttendanceCounts;
		/** The range in words, e.g. "7 วันที่ผ่านมา". */
		period: string;
		overdue: readonly OverviewSlip[];
		today: string;
		lineName: LineName;
		onOpen: (slip: OverviewSlip) => void;
	}

	let { counts, period, overdue, today, lineName, onOpen }: Props = $props();

	/** About as tall as the three windows of the card beside it. */
	const SHOWN = 6;
	const OVERDUE_TITLE = 'เลยกำหนดส่งแต่ยังไม่มา';
	let listOpen = $state(false);

	const shares = $derived(attendanceShares(counts));
	const parts = $derived([
		{
			key: 'came',
			label: 'มาส่งจริง',
			share: shares?.came ?? 0,
			color: 'bg-domain-donation-strong'
		},
		{ key: 'noShow', label: 'ไม่มาตามนัด', share: shares?.noShow ?? 0, color: 'bg-slate-400' },
		{ key: 'cancelled', label: 'ยกเลิก', share: shares?.cancelled ?? 0, color: 'bg-slate-300' }
	]);

	function title(slip: OverviewSlip): string {
		const [first, ...rest] = slip.items;
		if (!first) return 'ไม่มีรายการของ';
		const label = lineLabel(first, lineName);
		return rest.length > 0 ? `${label} และอีก ${rest.length} รายการ` : label;
	}
	const missedAt = ({ appointment }: OverviewSlip) =>
		`นัด${appointmentLabel(appointment, today).split('–')[0]}`;
</script>

<section
	aria-labelledby="donation-attendance"
	class={[
		'flex min-w-0 flex-[1_1_380px] flex-col gap-5 rounded-xl border border-slate-200 bg-white p-5 shadow-2xs',
		// A short list keeps its own height instead of leaving a gap below it.
		overdue.length < SHOWN && 'self-start'
	]}
>
	<div>
		<h3 id="donation-attendance" class="flex items-center gap-2 font-semibold text-slate-900">
			<Users class="size-4 shrink-0 text-primary" aria-hidden="true" />อัตราส่วนการมาส่งของบริจาค
		</h3>
		<p class="text-sm text-slate-500">ใบที่ถึงกำหนดแล้ว {period}</p>
		{#if shares}
			<div class="mt-3.5 flex h-2 gap-0.5" aria-hidden="true">
				{#each parts.filter((part) => part.share > 0) as part (part.key)}
					<div class="rounded-full {part.color}" style="flex: {part.share} 1 0"></div>
				{/each}
			</div>
			<ul class="mt-2.5 flex flex-wrap gap-x-5 gap-y-2 text-sm">
				{#each parts as part (part.key)}
					<li class="inline-flex items-center gap-1.5">
						<span class="size-2.5 rounded-[3px] {part.color}" aria-hidden="true"></span>
						{part.label}
						{part.share}%
					</li>
				{/each}
			</ul>
		{:else}
			<p class="mt-3.5 text-sm text-slate-500">ยังไม่มีใบที่ถึงกำหนดในช่วงนี้</p>
		{/if}
	</div>
	<div class="flex flex-1 flex-col border-t border-slate-100 pt-4">
		<h4 class="font-semibold text-slate-900">{OVERDUE_TITLE}</h4>
		{#if overdue.length === 0}
			<p class="mt-2 text-sm text-slate-500">ไม่มีใบที่เลยกำหนด</p>
		{:else}
			<ul class="mt-1">
				{#each overdue.slice(0, SHOWN) as slip (slip.id)}
					<li
						data-slip={slip.id}
						class="flex flex-wrap items-center gap-3 border-t border-slate-100 py-2.5"
					>
						<div class="min-w-0 flex-[1_1_200px] break-words">
							<p class="text-sm font-semibold text-slate-900">{title(slip)}</p>
							<p class="text-[13px] text-slate-700">
								{slip.donorName || 'ไม่ระบุชื่อ'} · ทะเบียน {slip.vehiclePlate ?? '—'} ·
								<span class="whitespace-nowrap">โทร {phoneLabel(slip.donorPhone)}</span>
							</p>
							<p class="text-xs text-slate-500">{missedAt(slip)}</p>
						</div>
						<SlipButton about={slip.ref} onclick={() => onOpen(slip)} />
					</li>
				{/each}
			</ul>
			{#if overdue.length > SHOWN}
				<div class="mt-auto border-t border-slate-100 pt-2">
					<MoreButton label="ดูทั้งหมด {overdue.length} ใบ" onclick={() => (listOpen = true)} />
				</div>
			{/if}
		{/if}
	</div>
</section>

{#if listOpen}
	<ListDialog
		title={OVERDUE_TITLE}
		slips={overdue}
		{today}
		{lineName}
		{onOpen}
		onClose={() => (listOpen = false)}
	/>
{/if}
