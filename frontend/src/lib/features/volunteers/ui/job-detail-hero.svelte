<script lang="ts">
	/**
	 * Job detail hero (01-tab-job-board.md §01.5 "สรุปงาน + Quota Bar").
	 *
	 * Dark `primary-dark` slab in the same visual language as
	 * `volunteer-hub-header.svelte`, per the approved mockup 2026-08-27:
	 * status/urgent badges, title + description, then the head count of today's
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

	/**
	 * On the dark slab the shadcn `Badge` variants (built for a light card) lose
	 * their contrast, so each status carries its own explicit pair. Written out
	 * in full because Tailwind scans source text.
	 */
	const STATUS_DISPLAY: Record<JobStatus, { label: string; class: string }> = {
		draft: { label: 'ร่าง', class: 'bg-white/10 text-white/80 ring-white/15' },
		open: {
			label: 'เปิดรับสมัคร',
			class: 'bg-emerald-400/15 text-emerald-300 ring-emerald-400/30'
		},
		paused: { label: 'พักรับสมัคร', class: 'bg-amber-400/15 text-amber-300 ring-amber-400/30' },
		full: { label: 'เต็มโควตา', class: 'bg-violet-400/15 text-violet-300 ring-violet-400/30' },
		closed: { label: 'ปิดงาน', class: 'bg-white/10 text-white/70 ring-white/15' },
		cancelled: { label: 'ยกเลิก', class: 'bg-rose-400/15 text-rose-300 ring-rose-400/30' }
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

<section
	class="relative overflow-hidden rounded-3xl bg-primary-dark px-5 py-5 text-white sm:px-8 sm:py-7"
>
	<div
		aria-hidden="true"
		class="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_140%_at_0%_0%,rgba(255,255,255,0.08),transparent_55%)]"
	></div>

	<div class="relative">
		<div class="flex flex-wrap items-start justify-between gap-3">
			<div class="flex flex-wrap items-center gap-2">
				{#if job.is_urgent}
					<span
						class="inline-flex items-center gap-1 rounded-full bg-rose-400/15 px-2.5 py-1 text-overline font-bold text-rose-300 ring-1 ring-rose-400/30"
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
			</div>

			<div
				class="inline-flex items-center gap-3 rounded-full bg-white/8 px-3.5 py-1.5 text-caption font-medium ring-1 ring-white/10"
			>
				<span class="inline-flex items-center gap-1.5">
					<ChartColumn class="h-3.5 w-3.5 text-sky-300" />
					{job.shifts.length} กะ
				</span>
				<span aria-hidden="true" class="h-1 w-1 rounded-full bg-white/30"></span>
				<span class="inline-flex items-center gap-1.5">
					<Users class="h-3.5 w-3.5 text-sky-300" />
					ผู้สมัคร {applicantCount} คน
				</span>
			</div>
		</div>

		<h1 class="mt-4 text-title-lg font-bold tracking-tight break-words sm:text-title-lg">
			{job.title}
		</h1>
		<p class="mt-1.5 max-w-3xl text-body leading-relaxed break-words text-white/60">
			{job.description}
		</p>

		<div class="mt-5 border-t border-white/10 pt-4">
			<div class="flex flex-wrap items-baseline justify-between gap-2">
				<h2 class="text-caption font-bold text-amber-300 sm:text-body">{focus.title}</h2>
				<p
					class="text-overline font-normal text-white/60 tabular-nums"
					data-testid="hero-shifts-met"
				>
					ครบเป้า {attention.counts.met} จาก {attention.total} กะ
				</p>
			</div>

			{#if focus.rows.length > 0}
				<ul class="mt-3 space-y-2.5" data-testid="hero-focus-shifts">
					{#each focus.rows as row (row.id)}
						<li>
							<div class="flex items-baseline justify-between gap-2 text-caption">
								<span class="tabular-nums">{row.start_time}–{row.end_time} น.</span>
								<span class="font-bold tabular-nums">
									{row.confirmed} / {row.target}
									<span class="font-medium text-white/60">คน</span>
									{#if row.missing > 0}
										<span class="ml-1 font-medium text-amber-300">ขาด {row.missing}</span>
									{/if}
								</span>
							</div>
							<div class="mt-1 flex h-2 w-full overflow-hidden rounded-full bg-white/12">
								<div
									class="h-full bg-emerald-400"
									style:width="{barWidth(row.confirmed, row.target)}%"
								></div>
							</div>
						</li>
					{/each}
				</ul>
			{:else}
				<p class="mt-2 text-caption text-white/60">
					ไม่มีกะวันนี้หรือกะที่จะถึง ดูย้อนหลังได้ที่แท็บกะ
				</p>
			{/if}
		</div>
	</div>
</section>
