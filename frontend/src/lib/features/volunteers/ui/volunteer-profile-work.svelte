<script lang="ts">
	/**
	 * "ประวัติเข้างาน" of the volunteer profile (#1743): job applications, shift filters,
	 * attendance figures and the shifts themselves. Figures count every shift that matches the
	 * filters, not only the ones shown. Each query keeps its own loading and error state.
	 */
	import BriefcaseBusiness from '@lucide/svelte/icons/briefcase-business';
	import CalendarCheck from '@lucide/svelte/icons/calendar-check';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import Clock from '@lucide/svelte/icons/clock';
	import FileText from '@lucide/svelte/icons/file-text';
	import Percent from '@lucide/svelte/icons/percent';
	import Timer from '@lucide/svelte/icons/timer';
	import type { Component } from 'svelte';
	import PaginationControls from '$lib/components/pagination-controls.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import * as Select from '$lib/components/ui/select/index.js';
	import { Skeleton } from '$lib/components/ui/skeleton/index.js';
	import { PROFILE_CHIP_CLASS, PROFILE_CHIP_TONE } from '$lib/features/people';
	import { formatThaiMediumDate, formatThaiTime } from '$lib/utils/date';
	import type { JobApplication } from '../domain/job-application.schema';
	import type { ShiftAssignment } from '../domain/shift-assignment.schema';
	import { SHIFT_ASSIGNMENT_STATUS_LABEL } from '../domain/shift-roster';
	import {
		APPLICATION_STATUS_LABEL,
		CHECK_METHOD_LABEL,
		SHIFT_KIND_LABEL,
		sortApplications,
		type LoadState
	} from '../domain/volunteer-profile-summary';
	import {
		DEFAULT_WORK_FILTERS,
		filterWorkAssignments,
		nextShift,
		recentAttendance,
		workedHours,
		workStats,
		type WorkFilters,
		type WorkView
	} from '../domain/volunteer-work-history';
	import VolunteerProfileCard from './volunteer-profile-card.svelte';

	let {
		assignments,
		applications,
		jobTitles,
		today
	}: {
		assignments: LoadState<ShiftAssignment[]>;
		applications: LoadState<JobApplication[]>;
		jobTitles: ReadonlyMap<string, string>;
		today: string;
	} = $props();

	const PAGE_SIZE = 10;
	const VIEWS: [WorkView, string][] = [
		['all', 'ทั้งหมด'],
		['upcoming', 'กำลังทำและที่จะถึง'],
		['past', 'ที่ผ่านมาแล้ว']
	];

	// This screen words these states as its design does; the roster keeps its own wording.
	const STATUS_LABEL = {
		...SHIFT_ASSIGNMENT_STATUS_LABEL,
		checked_in: 'กำลังทำ',
		completed: 'เสร็จสิ้น',
		no_show: 'ไม่มาตามเวลา',
		cancelled: 'ยกเลิก'
	};

	let filters = $state<WorkFilters>({ ...DEFAULT_WORK_FILTERS });
	let shiftPage = $state(1);
	let applicationPage = $state(1);
	const set = (patch: Partial<WorkFilters>) => {
		filters = { ...filters, ...patch };
		shiftPage = 1;
	};

	const filtered = $derived(
		Object.entries(DEFAULT_WORK_FILTERS).some(([k, v]) => filters[k as keyof WorkFilters] !== v)
	);

	const all = $derived(assignments.kind === 'ready' ? assignments.data : []);
	const matching = $derived(filterWorkAssignments(all, filters, today));
	const stats = $derived(workStats(matching));
	const shiftRows = $derived(pageOf(matching, shiftPage));
	const applicationRows = $derived(
		pageOf(
			applications.kind === 'ready' ? sortApplications(applications.data) : [],
			applicationPage
		)
	);
	const recent = $derived(recentAttendance(all, today));
	const next = $derived(nextShift(all, today));
	const jobOptions = $derived<[string, string][]>([
		['all', 'ทุกงาน'],
		...[...new Set(all.map((a) => a.job_id))].map((id): [string, string] => [id, titleOf(id)])
	]);
	const statusOptions: [string, string][] = [['all', 'ทุกสถานะ'], ...Object.entries(STATUS_LABEL)];
	const kindOptions: [string, string][] = [['all', 'ทุกช่วง'], ...Object.entries(SHIFT_KIND_LABEL)];

	type Paged<T> = { rows: T[]; page: number; first: number; total: number };

	/** Clamped: a live update can take the last page's only row away. */
	function pageOf<T>(rows: readonly T[], wanted: number): Paged<T> {
		const page = Math.min(wanted, Math.max(1, Math.ceil(rows.length / PAGE_SIZE)));
		const first = (page - 1) * PAGE_SIZE;
		return { rows: rows.slice(first, first + PAGE_SIZE), page, first, total: rows.length };
	}

	/** Which part of the day, where, how they checked in and for how long: the row's second line. */
	function shiftNote(a: ShiftAssignment): string {
		const hours = workedHours(a);
		return [
			SHIFT_KIND_LABEL[a.shift],
			a.station,
			a.check_in_at ? CHECK_METHOD_LABEL[a.check_in_method] : null,
			hours === null ? null : `${hours.toFixed(1)} ชม.`
		]
			.filter(Boolean)
			.join(' · ');
	}

	function titleOf(jobId: string): string {
		return jobTitles.get(jobId) ?? 'งานอาสาสมัคร';
	}

	const APPLICATION_TONE = {
		pending_review: PROFILE_CHIP_TONE.amber,
		confirmed: PROFILE_CHIP_TONE.green,
		rejected: PROFILE_CHIP_TONE.red,
		cancelled: PROFILE_CHIP_TONE.slate
	} as const;
	const STATUS_TONE = {
		assigned: PROFILE_CHIP_TONE.sky,
		standby: PROFILE_CHIP_TONE.sky,
		checked_in: PROFILE_CHIP_TONE.green,
		completed: PROFILE_CHIP_TONE.slate,
		no_show: PROFILE_CHIP_TONE.red,
		cancelled: PROFILE_CHIP_TONE.amber
	} as const;
	const ITEM = 'rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3';
	/** A card without a title of its own (filters, the shift list). */
	const CARD =
		'min-w-0 rounded-xl border border-[#E2E8F0] bg-white p-4 min-[641px]:rounded-2xl min-[641px]:p-5';
	const HEAD_CELL = 'px-2 py-2.5 text-sm font-semibold text-[#475569] @min-[900px]:px-3.5';
	const CELL = 'min-w-0 px-2 py-3 max-[640px]:p-0 @min-[900px]:px-3.5';
	const COLUMNS =
		'grid grid-cols-[34px_minmax(0,1.3fr)_minmax(0,1.3fr)_76px_76px_128px] @min-[900px]:grid-cols-[34px_minmax(0,1.6fr)_minmax(0,1.2fr)_110px_110px_150px]';
</script>

{#snippet loadingRows()}
	<div class="space-y-2" role="status" aria-label="กำลังโหลด">
		<Skeleton class="h-16 rounded-xl" />
		<Skeleton class="h-16 rounded-xl" />
	</div>
{/snippet}

{#snippet errorBox(message: string, retry: () => void)}
	<div role="alert" class="space-y-2 text-sm text-destructive">
		<p>โหลดข้อมูลไม่สำเร็จ: {message}</p>
		<Button variant="outline" class="min-h-11" onclick={retry}>ลองอีกครั้ง</Button>
	</div>
{/snippet}

{#snippet emptyBox(text: string)}
	<p
		class="rounded-xl border border-dashed border-[#CBD5E1] p-6 text-center text-sm text-[#64748B]"
	>
		{text}
	</p>
{/snippet}

{#snippet picker(
	id: string,
	label: string,
	value: string,
	options: [string, string][],
	onPick: (value: string) => void
)}
	<div class="space-y-1.5">
		<Label for={id}>{label}</Label>
		<Select.Root type="single" {value} onValueChange={onPick}>
			<Select.Trigger {id} class="min-h-11 w-full bg-white">
				{options.find(([key]) => key === value)?.[1] ?? ''}
			</Select.Trigger>
			<Select.Content>
				{#each options as [key, text] (key)}
					<Select.Item value={key} label={text}>{text}</Select.Item>
				{/each}
			</Select.Content>
		</Select.Root>
	</div>
{/snippet}

{#snippet pager(paged: Paged<unknown>, unit: string, onPage: (page: number) => void)}
	{#if paged.total > PAGE_SIZE}
		<div
			class="mt-4 flex flex-col items-center gap-2 border-t border-[#E2E8F0] pt-4 sm:flex-row sm:justify-between"
		>
			<p role="status" class="shrink-0 text-sm text-[#64748B] tabular-nums">
				{`แสดง ${paged.first + 1}–${paged.first + paged.rows.length} จาก ${paged.total} ${unit}`}
			</p>
			<div class="sm:ml-auto">
				<PaginationControls
					bind:page={() => paged.page, onPage}
					count={paged.total}
					perPage={PAGE_SIZE}
					class="min-h-11 min-w-11"
				/>
			</div>
		</div>
	{/if}
{/snippet}

{#snippet stat(Icon: Component<{ class?: string }>, label: string, value: string)}
	<div class="min-w-0 rounded-xl border border-[#E2E8F0] bg-white px-4 py-4 min-[641px]:py-5">
		<dt class="flex items-center gap-2 text-sm text-[#64748B]">
			<Icon class="size-4 shrink-0" />
			{label}
		</dt>
		<dd class="mt-2 text-[26px] leading-tight font-bold text-[#0A2647] tabular-nums">{value}</dd>
	</div>
{/snippet}

<VolunteerProfileCard title="งานที่สมัคร" icon={FileText} tone="family">
	{#if applications.kind === 'loading'}
		{@render loadingRows()}
	{:else if applications.kind === 'error'}
		{@render errorBox(applications.message, applications.retry)}
	{:else if applications.data.length === 0}
		{@render emptyBox('ยังไม่เคยสมัครงาน')}
	{:else}
		<ul class="space-y-2" aria-label="งานที่สมัคร">
			{#each applicationRows.rows as app (app._id)}
				<li class="{ITEM} flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
					<div class="min-w-0">
						<p class="break-words text-[#64748B] tabular-nums">
							<span class="font-semibold text-[#0F172A]">{titleOf(app.job_id)}</span>
							· สมัคร {formatThaiMediumDate(app.created_at)}
						</p>
						<p class="text-sm text-[#64748B] tabular-nums">
							กะ {formatThaiMediumDate(app.selected_shift.date)}
							{app.selected_shift.start_time}–{app.selected_shift.end_time}
						</p>
					</div>
					<span class={PROFILE_CHIP_CLASS} style={APPLICATION_TONE[app.status]}>
						{APPLICATION_STATUS_LABEL[app.status]}
					</span>
				</li>
			{/each}
		</ul>
		{@render pager(applicationRows, 'ใบสมัคร', (page) => (applicationPage = page))}
	{/if}
</VolunteerProfileCard>

{#if assignments.kind !== 'ready' || all.length === 0}
	<VolunteerProfileCard title="กะงาน" icon={BriefcaseBusiness} tone="family">
		{#if assignments.kind === 'loading'}
			{@render loadingRows()}
		{:else if assignments.kind === 'error'}
			{@render errorBox(assignments.message, assignments.retry)}
		{:else}
			{@render emptyBox('ยังไม่มีกะงาน')}
		{/if}
	</VolunteerProfileCard>
{:else}
	<section class="{CARD} space-y-3" aria-label="ตัวกรองกะ">
		<div class="flex flex-wrap items-center gap-2" role="group" aria-labelledby="vp-view">
			<span id="vp-view" class="text-sm font-semibold text-[#334155]">แสดงกะ</span>
			{#each VIEWS as [key, label] (key)}
				<button
					type="button"
					aria-pressed={filters.view === key}
					onclick={() => set({ view: key })}
					class="min-h-11 cursor-pointer rounded-full border px-3.5 text-sm font-semibold focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none {filters.view ===
					key
						? 'border-[#0A2647] bg-[#0A2647] text-white'
						: 'border-[#CBD5E1] bg-white text-[#334155]'}"
				>
					{label}
				</button>
			{/each}
			{#if filtered}
				<Button
					variant="ghost"
					class="min-h-11 min-[641px]:ml-auto"
					onclick={() => set({ ...DEFAULT_WORK_FILTERS })}
				>
					ล้างตัวกรอง
				</Button>
			{/if}
		</div>
		<div
			class="grid grid-cols-1 gap-3 min-[641px]:grid-cols-2 @min-[900px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,2fr)_minmax(0,1fr)]"
		>
			{@render picker('vp-status', 'สถานะ', filters.status, statusOptions, (v) =>
				set({ status: v as WorkFilters['status'] })
			)}
			{@render picker('vp-job', 'งาน', filters.jobId, jobOptions, (v) => set({ jobId: v }))}
			<div class="space-y-1.5" role="group" aria-labelledby="vp-dates">
				<span id="vp-dates" class="block text-sm leading-none font-medium">ช่วงวันที่ของกะ</span>
				<div class="flex items-center gap-1.5">
					<Input
						type="date"
						aria-label="ตั้งแต่วันที่"
						class="min-h-11 min-w-0 flex-1 px-2"
						value={filters.from}
						onchange={(e) => set({ from: e.currentTarget.value })}
					/>
					<span class="text-[#64748B]" aria-hidden="true">–</span>
					<Input
						type="date"
						aria-label="ถึงวันที่"
						class="min-h-11 min-w-0 flex-1 px-2"
						value={filters.to}
						onchange={(e) => set({ to: e.currentTarget.value })}
					/>
				</div>
			</div>
			{@render picker('vp-kind', 'ช่วงของวัน', filters.kind, kindOptions, (v) =>
				set({ kind: v as WorkFilters['kind'] })
			)}
		</div>
	</section>

	<dl class="grid grid-cols-2 gap-2.5">
		<div class="min-w-0 rounded-[10px] border border-[#E2E8F0] bg-white px-3 py-2">
			<dt class="flex items-center gap-1.5 text-sm text-[#64748B]">
				<CalendarCheck class="size-3.5 shrink-0" />
				การมาปฏิบัติงานตามนัด · 30 วันล่าสุด
			</dt>
			<dd class="font-bold text-[#0F172A] tabular-nums">
				{recent.due > 0
					? `${recent.attended} จาก ${recent.due} กะ · ${Math.round((recent.attended / recent.due) * 100)}%`
					: '—'}
			</dd>
		</div>
		<div class="min-w-0 rounded-[10px] border border-[#BAE6FD] bg-[#F0F9FF] px-3 py-2">
			<dt class="flex items-center gap-1.5 text-sm text-[#0C4A6E]">
				<Timer class="size-3.5 shrink-0" />
				กะถัดไป
			</dt>
			<dd class="font-bold break-words text-[#0C4A6E] tabular-nums">
				{next
					? `${formatThaiMediumDate(next.date)} ${formatThaiTime(next.duty_window.start_ts)} · ${titleOf(next.job_id)}`
					: '—'}
			</dd>
		</div>
	</dl>

	<dl class="grid grid-cols-2 gap-2.5 min-[641px]:gap-3 @min-[560px]:grid-cols-4">
		{@render stat(Clock, 'ชั่วโมงรวม', stats.hours.toFixed(1))}
		{@render stat(CircleCheck, 'กะที่เสร็จ', String(stats.completed))}
		{@render stat(CircleAlert, 'ไม่มาตามเวลา', String(stats.noShow))}
		{@render stat(Percent, 'อัตรามาตามนัด', stats.rate === null ? '—' : `${stats.rate}%`)}
	</dl>

	<section class={CARD} aria-label="รายการกะ">
		{#if matching.length === 0}
			{@render emptyBox('ไม่มีกะที่ตรงกับตัวกรอง')}
		{:else}
			<!-- One set of rows: a grid table on a wide screen, a card per shift on a phone -->
			<div
				role="table"
				aria-label="กะงาน"
				class="overflow-hidden rounded-[10px] border border-[#E2E8F0] max-[640px]:space-y-2 max-[640px]:overflow-visible max-[640px]:rounded-none max-[640px]:border-0"
			>
				<div
					role="row"
					class="{COLUMNS} border-b border-[#E2E8F0] bg-[#F8FAFC] max-[640px]:sr-only"
				>
					<span aria-hidden="true"></span>
					<span role="columnheader" class={HEAD_CELL}>ชื่องาน</span>
					<span role="columnheader" class={HEAD_CELL}>วันเวลา</span>
					<span role="columnheader" class={HEAD_CELL}>เช็คอิน</span>
					<span role="columnheader" class={HEAD_CELL}>เช็คเอาต์</span>
					<span role="columnheader" class={HEAD_CELL}>สถานะ</span>
				</div>
				{#each shiftRows.rows as a, i (a._id)}
					{@const note = shiftNote(a)}
					<div
						role="row"
						data-shift-row
						class="{COLUMNS} items-center max-[640px]:flex max-[640px]:flex-wrap max-[640px]:items-start max-[640px]:gap-x-3 max-[640px]:gap-y-1 max-[640px]:rounded-xl max-[640px]:border max-[640px]:border-[#E2E8F0] max-[640px]:bg-[#F8FAFC] max-[640px]:p-3"
					>
						<span class="relative min-h-12 self-stretch max-[640px]:hidden" aria-hidden="true">
							{#if shiftRows.rows.length > 1}
								<span
									class="absolute left-[21px] w-0.5 bg-[#BFD4F2] {i === 0
										? 'top-1/2'
										: 'top-0'} {i === shiftRows.rows.length - 1 ? 'bottom-1/2' : 'bottom-0'}"
								></span>
							{/if}
							<span class="absolute top-1/2 left-4 -mt-1.5 size-3 rounded-full bg-[#124481]"></span>
						</span>
						<div role="cell" class="{CELL} max-[640px]:flex-1">
							<span class="block font-semibold break-words text-[#0F172A]">{titleOf(a.job_id)}</span
							>
							{#if note}<span class="block text-sm text-[#64748B] tabular-nums">{note}</span>{/if}
						</div>
						<div
							role="cell"
							class="{CELL} text-[#334155] tabular-nums max-[640px]:order-1 max-[640px]:basis-full"
						>
							{formatThaiMediumDate(a.date)} ·
							<span class="whitespace-nowrap">
								{formatThaiTime(a.duty_window.start_ts)}–{formatThaiTime(a.duty_window.end_ts)}
							</span>
						</div>
						<div
							role="cell"
							class="{CELL} text-[#334155] tabular-nums max-[640px]:order-1 max-[640px]:text-sm max-[640px]:text-[#64748B]"
						>
							<span class="min-[641px]:hidden" aria-hidden="true">เข้า</span>
							{a.check_in_at ? formatThaiTime(a.check_in_at) : '—'}
						</div>
						<div
							role="cell"
							class="{CELL} text-[#334155] tabular-nums max-[640px]:order-1 max-[640px]:text-sm max-[640px]:text-[#64748B]"
						>
							<span class="min-[641px]:hidden" aria-hidden="true">ออก</span>
							{a.check_out_at ? formatThaiTime(a.check_out_at) : '—'}
						</div>
						<div role="cell" class={CELL}>
							<span class={PROFILE_CHIP_CLASS} style={STATUS_TONE[a.status]}>
								{STATUS_LABEL[a.status]}
							</span>
						</div>
					</div>
				{/each}
			</div>
			{@render pager(shiftRows, 'กะ', (page) => (shiftPage = page))}
		{/if}
	</section>
{/if}
