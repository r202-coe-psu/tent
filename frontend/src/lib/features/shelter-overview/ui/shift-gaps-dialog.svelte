<script lang="ts">
	import { resolve } from '$app/paths';
	import type { VolunteerCard } from '../domain/shift-staffing';
	import OverviewDialog from './overview-dialog.svelte';
	import StatusBadge from './status-badge.svelte';
	import { TEXT_LINK } from './styles';

	let { gaps, onclose }: { gaps: VolunteerCard['gaps']; onclose: () => void } = $props();
</script>

<OverviewDialog
	title="กะที่ขาดคน"
	description="กะที่เริ่มวันนี้และอาสาสมัครยังไม่ครบ"
	href="/back-office/volunteers"
	linkLabel="ไปหน้าอาสาสมัคร"
	{onclose}
>
	{#if gaps.length === 0}
		<p class="py-3 text-sm text-slate-600">คนครบทุกกะแล้ว</p>
	{/if}
	<ul class="divide-y divide-slate-200">
		{#each gaps as gap (gap.key)}
			<li class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-1 py-2.5">
				<div class="min-w-0">
					<p class="text-sm font-semibold break-words text-slate-900">{gap.jobTitle}</p>
					<p class="text-sm text-slate-600 tabular-nums">
						{gap.startTime}–{gap.endTime} · มีคน {gap.have} / {gap.quota}
					</p>
				</div>
				<div class="flex items-center gap-3">
					{#if gap.ended}<StatusBadge tone="muted" label="จบแล้ว" />{/if}
					<StatusBadge tone="warning" label="ขาด {gap.short} คน" />
					{#if !gap.ended}
						<a
							href={resolve(
								`/back-office/volunteers/jobs/${encodeURIComponent(gap.jobId)}/assign?shift=${encodeURIComponent(gap.shiftId)}`
							)}
							class={TEXT_LINK}>จัดคนเข้ากะ</a
						>
					{/if}
				</div>
			</li>
		{/each}
	</ul>
</OverviewDialog>
