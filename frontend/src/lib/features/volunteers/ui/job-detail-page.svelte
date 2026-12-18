<script lang="ts">
	/**
	 * Job detail screen (01-tab-job-board.md §01.5, approved mockup 2026-08-27)
	 * — hero summary + 3 tabs. Composed here rather than in the route so the
	 * route stays a thin shell, as every other feature in this codebase does.
	 *
	 * Tab 3 (ผู้สมัคร / Applicants & Queue) is the approve/reject queue
	 * (`job-applicants-tab.svelte`). The dispatch panel — offering a shift and
	 * waiting for the volunteer's accept/decline — is NOT here: assignment is
	 * outright from `job-assign-page.svelte` (owner decision 2026-08-29), and
	 * the volunteer-facing response flow is still CR-096 `proposed`.
	 */
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import BackLink from '$lib/components/back-link.svelte';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Building from '@lucide/svelte/icons/building';
	import LayoutDashboard from '@lucide/svelte/icons/layout-dashboard';
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import Users from '@lucide/svelte/icons/users';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Skeleton } from '$lib/components/ui/skeleton/index.js';
	import * as Tabs from '$lib/components/ui/tabs/index.js';
	import { useShelter } from '$lib/features/shelters';
	import JobDetailHero from './job-detail-hero.svelte';
	import JobDetailOverviewTab from './job-detail-overview-tab.svelte';
	import JobShiftsTab from './job-shifts-tab.svelte';
	import JobApplicantsTab from './job-applicants-tab.svelte';
	import { useApplicantSummary, useJob, useJobAssignments } from '../application/queries';

	let { jobId }: { jobId: string } = $props();

	const jobQuery = useJob(() => jobId);
	// Both are DB reads scoped to this job (#1520) — not every application and assignment of the
	// shelter. The badge numbers come from the same slim summary the applicants tab shows.
	const summaryQuery = useApplicantSummary(() => jobId);
	const assignmentsQuery = useJobAssignments(() => jobId);

	const job = $derived(jobQuery.data ?? null);
	// People, not applications: one person may apply for several shifts (#716).
	const applicantCount = $derived(summaryQuery.data?.counts.people ?? 0);
	/** Drives the "N รออนุมัติ" chip — the tab's one call to action. */
	const pendingCount = $derived(summaryQuery.data?.counts.pending ?? 0);

	const shelterQuery = useShelter(() => job?.shelter_code ?? '');
	const shelterLabel = $derived(shelterQuery.data?.name ?? job?.shelter_code ?? '—');

	type DetailTab = 'overview' | 'shifts' | 'applicants';

	const DETAIL_TABS: readonly DetailTab[] = ['overview', 'shifts', 'applicants'];

	/**
	 * Mirrored into `?tab=` with `replaceState`, so switching tabs adds no history entry but a
	 * history-back from the assign page lands on the same tab (the shift table).
	 */
	function tabFromUrl(): DetailTab {
		const requested = page.url.searchParams.get('tab') as DetailTab | null;
		return requested && DETAIL_TABS.includes(requested) ? requested : 'overview';
	}

	let activeTab = $state<DetailTab>(tabFromUrl());

	function selectTab(tab: DetailTab) {
		activeTab = tab;
		const url = new URL(page.url);
		url.searchParams.set('tab', tab);
		void goto(`${url.pathname}${url.search}`, {
			replaceState: true,
			noScroll: true,
			keepFocus: true
		});
	}

	function openEdit() {
		// `resolve()` here only prefixes `base`, so the id is interpolated by hand.
		void goto(resolve(`/back-office/volunteers/jobs/${encodeURIComponent(jobId)}/edit`));
	}

	const TRIGGER_CLASS =
		'h-auto flex-none gap-1.5 rounded-none border-0 border-b-2 border-transparent bg-transparent px-3 pb-2.5 text-caption font-medium text-muted-foreground data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:font-bold data-[state=active]:text-foreground data-[state=active]:shadow-none sm:text-body';
</script>

<div class="space-y-4">
	<div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
		<BackLink
			anyPrevious
			href={resolve('/back-office/volunteers')}
			label="ย้อนกลับไปหน้ากระดานควบคุมงานอาสา"
			class="-ml-3 h-auto max-w-full py-2 text-left whitespace-normal"
		/>

		<div class="flex flex-wrap items-center gap-3">
			<p class="inline-flex items-center gap-1.5 text-caption text-muted-foreground">
				<Building class="h-3.5 w-3.5" />
				ศูนย์พักพิง: {shelterLabel}
			</p>
			<Button
				variant="outline"
				class="gap-1.5 rounded-xl text-caption"
				disabled={!job}
				onclick={openEdit}
			>
				<Pencil class="h-3.5 w-3.5" />
				แก้ไขงานนี้
			</Button>
		</div>
	</div>

	{#if jobQuery.isPending}
		<Skeleton class="h-56 rounded-3xl" />
		<Skeleton class="h-64 rounded-2xl" />
	{:else if jobQuery.isError}
		<p
			class="rounded-xl border border-destructive/20 bg-destructive/5 p-4 text-body text-destructive"
		>
			โหลดรายละเอียดงานไม่สำเร็จ: {jobQuery.error instanceof Error
				? jobQuery.error.message
				: 'เกิดข้อผิดพลาด'}
		</p>
	{:else if !job}
		<div
			class="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border py-16 text-center text-muted-foreground"
		>
			<p class="text-body font-medium">ไม่พบงานอาสาสมัครนี้ในศูนย์ที่เลือก</p>
			<Button variant="outline" size="sm" onclick={() => goto(resolve('/back-office/volunteers'))}>
				กลับไปหน้ากระดานงานอาสา
			</Button>
		</div>
	{:else}
		<JobDetailHero
			{job}
			{applicantCount}
			assignments={assignmentsQuery.isPending ? undefined : (assignmentsQuery.data ?? [])}
		/>

		<Tabs.Root value={activeTab} onValueChange={(v) => selectTab(v as DetailTab)}>
			<Tabs.List
				class="h-auto w-full justify-start gap-1 overflow-x-auto rounded-none border-b border-border bg-transparent p-0"
			>
				<Tabs.Trigger value="overview" class={TRIGGER_CLASS}>
					<LayoutDashboard class="h-4 w-4 shrink-0" />
					<span class="whitespace-nowrap">ภาพรวม</span>
				</Tabs.Trigger>
				<Tabs.Trigger value="shifts" class={TRIGGER_CLASS}>
					<CalendarDays class="h-4 w-4 shrink-0" />
					<span class="whitespace-nowrap">กะและตารางกะ</span>
					<span
						class="grid h-5 min-w-5 place-items-center rounded-full bg-muted px-1.5 text-overline font-bold text-muted-foreground tabular-nums"
					>
						{job.shifts.length}
					</span>
				</Tabs.Trigger>
				<Tabs.Trigger value="applicants" class={TRIGGER_CLASS}>
					<Users class="h-4 w-4 shrink-0" />
					<span class="whitespace-nowrap">ผู้สมัคร</span>
					<!-- One chip: what needs a decision (#1520). The totals are the tiles inside the tab. -->
					{#if pendingCount > 0}
						<span
							class="rounded-full bg-rose-500 px-2 py-0.5 text-overline font-bold whitespace-nowrap text-white tabular-nums"
						>
							{pendingCount} รออนุมัติ
						</span>
					{/if}
				</Tabs.Trigger>
			</Tabs.List>

			<Tabs.Content value="overview" class="pt-4">
				<JobDetailOverviewTab {job} />
			</Tabs.Content>

			<Tabs.Content value="shifts" class="pt-4">
				<JobShiftsTab {job} />
			</Tabs.Content>

			<Tabs.Content value="applicants" class="pt-4">
				<!-- Keyed so the tab's filters start fresh on another job (#1013). -->
				{#key job._id}
					<JobApplicantsTab {job} />
				{/key}
			</Tabs.Content>
		</Tabs.Root>
	{/if}
</div>
