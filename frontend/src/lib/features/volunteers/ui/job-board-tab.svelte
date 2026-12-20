<script lang="ts">
	/**
	 * Tab 1 — "จัดการงานอาสา / Job Board & Capacity" (01-tab-job-board.md §01.3/01.4).
	 * Composes the KPI summary, filter chips, and the job card grid. Create and
	 * edit open their own pages (`/jobs/new`, `/jobs/[id]/edit` — #639).
	 */
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import Plus from '@lucide/svelte/icons/plus';
	import Search from '@lucide/svelte/icons/search';
	import Inbox from '@lucide/svelte/icons/inbox';
	import BriefcaseBusiness from '@lucide/svelte/icons/briefcase-business';
	import { SvelteMap } from 'svelte/reactivity';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Skeleton } from '$lib/components/ui/skeleton/index.js';
	import PaginationControls from '$lib/components/pagination-controls.svelte';
	import JobCapacitySummary from './job-capacity-summary.svelte';
	import JobFilterChips, { type JobBoardStatusFilter } from './job-filter-chips.svelte';
	import JobCard from './job-card.svelte';
	import {
		useJobs,
		useJobsWhere,
		useJobApplicationsWhere,
		useShiftAssignmentsWhere
	} from '../application/queries';
	import type { FillBucket } from '../domain/capacity';
	import { shiftFillRate, bucketFillRate, jobShiftCapacities } from '../domain/capacity';
	import type { Job } from '../domain/job.schema';

	const jobsQuery = useJobs();
	const jobs = $derived(jobsQuery.data ?? []);

	let statusFilter = $state<JobBoardStatusFilter>('all');
	let excludeClosed = $state(true);
	let urgentOnly = $state(false);
	let kpiFilter = $state<FillBucket | null>(null);

	// Title search: typing waits for a pause, then CouchDB finds the matching jobs. The KPI summary
	// keeps counting every job, so it uses `jobs`, not this.
	const SEARCH_DEBOUNCE_MS = 300;
	let searchText = $state('');
	let searchTitle = $state('');
	$effect(() => {
		const value = searchText.trim();
		const handle = setTimeout(() => (searchTitle = value), SEARCH_DEBOUNCE_MS);
		return () => clearTimeout(handle);
	});
	const titleQuery = useJobsWhere(
		() => ({ title: searchTitle }),
		() => searchTitle !== '' && jobsQuery.data !== undefined
	);
	const searching = $derived(searchTitle !== '');
	const searchLoading = $derived(searching && titleQuery.data === undefined && !titleQuery.isError);
	const titleMatchedJobs = $derived.by<Job[]>(() => {
		if (!searching) return jobs;
		const ids = new Set((titleQuery.data ?? []).map((j) => j._id));
		return jobs.filter((j) => ids.has(j._id));
	});

	/** The board's status chips only; the KPI filter below narrows this further. */
	const statusFilteredJobs = $derived.by<Job[]>(() => {
		const base = titleMatchedJobs;
		if (statusFilter !== 'all') return base.filter((j) => j.status === statusFilter);
		if (excludeClosed) return base.filter((j) => j.status !== 'closed' && j.status !== 'cancelled');
		return base;
	});

	/**
	 * Assignments of the jobs the board can show or count (#1605): every job still running (the
	 * capacity summary) plus whatever the status chips list. Closed jobs' history stays in the DB
	 * until a chip asks for it.
	 */
	const assignmentJobIds = $derived(
		[
			...new Set([
				...jobs.filter((j) => j.status !== 'closed' && j.status !== 'cancelled').map((j) => j._id),
				...statusFilteredJobs.map((j) => j._id)
			])
		].sort()
	);
	const assignmentsQuery = useShiftAssignmentsWhere(
		() => ({ jobIds: assignmentJobIds }),
		() => jobsQuery.data !== undefined
	);

	const filteredJobs = $derived.by<Job[]>(() => {
		let list = statusFilteredJobs;
		if (urgentOnly) list = list.filter((j) => j.is_urgent);
		if (kpiFilter) {
			// A job qualifies when ANY of its sub-shifts falls in the clicked bucket
			// — the KPI counts shifts, so the board must not hide a job whose
			// shortage lives in only one of its shifts.
			list = list.filter((j) =>
				jobShiftCapacities(
					j,
					assignmentsQuery.isPending ? undefined : (assignmentsQuery.data ?? [])
				).some((c) => bucketFillRate(shiftFillRate(c)) === kpiFilter)
			);
		}
		return list;
	});

	const PAGE_SIZE = 9;
	let currentPage = $state(1);

	$effect(() => {
		void statusFilter;
		void excludeClosed;
		void urgentOnly;
		void kpiFilter;
		void searchTitle;
		currentPage = 1;
	});

	const totalFiltered = $derived(filteredJobs.length);
	const totalPages = $derived(Math.max(1, Math.ceil(totalFiltered / PAGE_SIZE)));
	const safePage = $derived(Math.max(1, Math.min(currentPage, totalPages)));
	const paginatedJobs = $derived(
		filteredJobs.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)
	);

	/** Applicant counts are shown on the cards only, so read the applications of this page. */
	const applicationsQuery = useJobApplicationsWhere(
		() => ({ jobIds: paginatedJobs.map((j) => j._id).sort() }),
		() => jobsQuery.data !== undefined
	);

	const applicantCounts = $derived.by(() => {
		const counts = new SvelteMap<string, number>();
		for (const app of applicationsQuery.data ?? []) {
			counts.set(app.job_id, (counts.get(app.job_id) ?? 0) + 1);
		}
		return counts;
	});

	const pendingApplicantCounts = $derived.by(() => {
		const counts = new SvelteMap<string, number>();
		for (const app of applicationsQuery.data ?? []) {
			if (app.status !== 'pending_review') continue;
			counts.set(app.job_id, (counts.get(app.job_id) ?? 0) + 1);
		}
		return counts;
	});

	function openCreate() {
		void goto(resolve('/back-office/volunteers/jobs/new'));
	}
	function openEdit(job: Job) {
		// `resolve()` here only prefixes `base`, so the id is interpolated by hand.
		void goto(resolve(`/back-office/volunteers/jobs/${encodeURIComponent(job._id)}/edit`));
	}

	const kpiSkeletonKeys = [0, 1, 2, 3];
	const cardSkeletonKeys = [0, 1, 2, 3, 4, 5];
</script>

<div class="space-y-4">
	<div class="flex items-center gap-2">
		<div class="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
			<BriefcaseBusiness class="h-4.5 w-4.5" />
		</div>
		<h2 class="text-heading font-bold text-foreground">จัดการงานอาสา</h2>
	</div>
	{#if jobsQuery.isPending}
		<div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
			{#each kpiSkeletonKeys as key (key)}
				<Skeleton class="h-24 rounded-xl" />
			{/each}
		</div>
	{:else}
		<JobCapacitySummary
			{jobs}
			assignments={assignmentsQuery.isPending ? undefined : (assignmentsQuery.data ?? [])}
			selected={kpiFilter}
			onselect={(b) => (kpiFilter = b)}
		/>
	{/if}

	<div class="relative max-w-md">
		<Search
			class="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground"
		/>
		<Input
			type="search"
			placeholder="ค้นหาชื่องาน"
			aria-label="ค้นหาชื่องาน"
			bind:value={searchText}
			class="h-10 rounded-xl bg-background pl-9 shadow-xs"
		/>
	</div>

	<div class="flex flex-wrap items-center gap-3">
		<div class="min-w-0 flex-1">
			<JobFilterChips bind:status={statusFilter} bind:excludeClosed bind:urgentOnly />
		</div>
		<Button
			onclick={openCreate}
			class="gap-1.5 bg-primary-dark text-white hover:bg-primary-dark/90"
		>
			<Plus class="h-4 w-4" />
			ประกาศงานอาสาสมัครใหม่
		</Button>
	</div>

	{#if jobsQuery.isPending || searchLoading}
		<div class="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
			{#each cardSkeletonKeys as key (key)}
				<Skeleton class="h-56 rounded-2xl" />
			{/each}
		</div>
	{:else if jobsQuery.isError || titleQuery.isError}
		<p
			class="rounded-xl border border-destructive/20 bg-destructive/5 p-4 text-body text-destructive"
		>
			โหลดรายการงานไม่สำเร็จ: {(jobsQuery.error ?? titleQuery.error) instanceof Error
				? (jobsQuery.error ?? titleQuery.error)?.message
				: 'เกิดข้อผิดพลาด'}
		</p>
	{:else if filteredJobs.length === 0}
		<div
			class="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border py-16 text-center text-muted-foreground"
		>
			<Inbox class="h-8 w-8" />
			<p class="text-body font-medium">
				{jobs.length === 0
					? 'ยังไม่มีงานอาสาสมัครในศูนย์นี้'
					: searching
						? `ไม่พบงานที่ชื่อตรงกับ “${searchTitle}”`
						: 'ไม่มีงานที่ตรงกับตัวกรองที่เลือก'}
			</p>
			{#if jobs.length === 0}
				<Button variant="outline" size="sm" onclick={openCreate} class="mt-1">
					ประกาศงานอาสาสมัครแรก
				</Button>
			{/if}
		</div>
	{:else}
		<div class="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
			{#each paginatedJobs as job (job._id)}
				<JobCard
					{job}
					applicantCount={applicantCounts.get(job._id) ?? 0}
					pendingApplicantCount={pendingApplicantCounts.get(job._id) ?? 0}
					assignments={assignmentsQuery.isPending ? undefined : (assignmentsQuery.data ?? [])}
					onedit={openEdit}
				/>
			{/each}
		</div>

		{#if totalPages > 1}
			<div class="flex flex-col items-center justify-between gap-3 pt-2 sm:flex-row">
				<p class="text-caption text-muted-foreground">
					แสดงงานที่ {(safePage - 1) * PAGE_SIZE + 1} - {Math.min(
						safePage * PAGE_SIZE,
						totalFiltered
					)} จากทั้งหมด {totalFiltered} งาน
				</p>
				<PaginationControls bind:page={currentPage} count={totalFiltered} perPage={PAGE_SIZE} />
			</div>
		{/if}
	{/if}
</div>
