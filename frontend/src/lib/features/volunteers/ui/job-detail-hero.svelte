<script lang="ts">
	/**
	 * Job detail hero (01-tab-job-board.md §01.5 "สรุปงาน + Quota Bar").
	 *
	 * Plain page header (no card), like the other back-office pages: status/urgent badges,
	 * title, then the head count of today's
	 * shifts (or the next shift day's), one shift at a time (#1520). APPROVED
	 * volunteers only, like the job board card, so an offer nobody has accepted
	 * yet is not read as staffing.
	 */
	import Flame from '@lucide/svelte/icons/flame';
	import ChartColumn from '@lucide/svelte/icons/chart-column';
	import Users from '@lucide/svelte/icons/users';
	import { jobShiftAttention, jobShiftCapacities } from '../domain/capacity';
	import { todayDateString } from '../application/queries';
	import { createMinuteClock } from './minute-clock.svelte';
	import { formatThaiShortDate } from '$lib/utils/date';
	import type { Job, JobStatus } from '../domain/job.schema';
	import type { ShiftAssignment } from '../domain/shift-assignment.schema';

	let {
		job,
		applicantCount,
		assignments
	}: {
		job: Job;
		applicantCount: number;
		assignments?: readonly ShiftAssignment[];
	} = $props();

	/** Written out in full because Tailwind scans source text. */
	const STATUS_DISPLAY: Record<JobStatus, { label: string; class: string }> = {
		draft: { label: 'ร่าง', class: 'bg-muted text-muted-foreground ring-border' },
		open: { label: 'เปิดรับสมัคร', class: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
		paused: { label: 'พักรับสมัคร', class: 'bg-amber-50 text-amber-700 ring-amber-200' },
		full: { label: 'เต็มโควตา', class: 'bg-violet-50 text-violet-700 ring-violet-200' },
		closed: { label: 'ปิดงาน', class: 'bg-muted text-muted-foreground ring-border' },
		cancelled: { label: 'ยกเลิก', class: 'bg-rose-50 text-rose-700 ring-rose-200' }
	};

	const statusDisplay = $derived(STATUS_DISPLAY[job.status]);
	/**
	 * Per shift, not summed (#1520): a total over every shift counts a volunteer once per shift
	 * and reads as people, so the hero shows the shifts of today — or of the next shift day — each
	 * with its own head count, plus how many shifts have met their target.
	 */
	const { now } = createMinuteClock();
	const today = $derived(todayDateString(now));
	const attention = $derived.by(() => {
		const capacities = jobShiftCapacities(job, assignments);
		return jobShiftAttention(
			job.shifts.map((shift, i) => ({
				id: shift.id,
				date: shift.date,
				end_date: shift.end_date,
				start_time: shift.start_time,
				end_time: shift.end_time,
				quota: shift.quota,
				confirmed: capacities[i]?.confirmed ?? 0
			})),
			job.shifts.length,
			today
		);
	});
	const focus = $derived.by(() => {
		const todays = attention.rows.filter((r) => r.timing === 'today');
		if (todays.length > 0) return { title: 'กำลังคนกะวันนี้', rows: todays };
		const next = attention.rows.find((r) => r.timing === 'upcoming');
		if (next) {
			return {
				title: `กำลังคนกะถัดไป · ${formatThaiShortDate(next.date)}`,
				rows: attention.rows.filter((r) => r.timing === 'upcoming' && r.date === next.date)
			};
		}
		return { title: 'ทุกกะผ่านไปแล้ว', rows: [] };
	});
	const barWidth = (confirmed: number, target: number) =>
		target > 0 ? (Math.min(Math.max(confirmed, 0), target) / target) * 100 : 0;
</script>

<section class="space-y-4">
	<div>
		<h1 class="text-title font-bold tracking-tight break-words text-foreground sm:text-title-lg">
			{job.title}
		</h1>
		<div class="mt-2 flex flex-wrap items-center gap-2">
			{#if job.is_urgent}
				<span
					class="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-1 text-overline font-bold text-rose-700 ring-1 ring-rose-200"
				>
					<Flame class="h-3 w-3" />
					ด่วนพิเศษ
				</span>
			{/if}
			<span
				class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-overline font-bold ring-1 {statusDisplay.class}"
			>
				<span class="h-1.5 w-1.5 rounded-full bg-current"></span>
				{statusDisplay.label}
			</span>
			<span class="inline-flex items-center gap-1.5 text-caption text-muted-foreground">
				<ChartColumn class="h-3.5 w-3.5" />
				{job.shifts.length} กะ
			</span>
			<span class="inline-flex items-center gap-1.5 text-caption text-muted-foreground">
				<Users class="h-3.5 w-3.5" />
				ผู้สมัคร {applicantCount} คน
			</span>
		</div>
	</div>

	<div class="rounded-2xl border border-border bg-card p-4 shadow-xs">
		<div class="flex flex-wrap items-baseline justify-between gap-2">
			<h2 class="text-body font-bold text-foreground">{focus.title}</h2>
			<p class="text-caption text-muted-foreground tabular-nums" data-testid="hero-shifts-met">
				ครบเป้า {attention.counts.met} จาก {attention.total} กะ
			</p>
		</div>

		{#if focus.rows.length > 0}
			<ul class="mt-3 space-y-2" data-testid="hero-focus-shifts">
				{#each focus.rows as row (row.id)}
					<li class="rounded-xl border border-border bg-muted/50 px-3 py-2.5">
						<div class="flex items-baseline justify-between gap-2 text-caption">
							<span class="tabular-nums">{row.start_time}–{row.end_time} น.</span>
							<span class="font-bold tabular-nums">
								{row.confirmed} / {row.target}
								<span class="font-medium text-muted-foreground">คน</span>
								{#if row.missing > 0}
									<span class="ml-1 font-medium text-amber-700">ขาด {row.missing}</span>
								{/if}
							</span>
						</div>
						<div class="mt-2 flex h-3 w-full overflow-hidden rounded-full bg-slate-200">
							<div
								class="h-full rounded-full {row.missing > 0 ? 'bg-amber-500' : 'bg-emerald-600'}"
								style:width="{barWidth(row.confirmed, row.target)}%"
							></div>
						</div>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="mt-2 text-caption text-muted-foreground">
				ไม่มีกะวันนี้หรือกะที่จะถึง ดูย้อนหลังได้ที่แท็บกะ
			</p>
		{/if}
	</div>
</section>
