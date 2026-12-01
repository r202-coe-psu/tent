<script lang="ts">
	/**
	 * Job detail — Tab 3 "ผู้สมัคร (Applicants & Queue)" (01-tab-job-board.md
	 * §01.5, approved mockup 2026-08-30): summary tiles over one card holding the
	 * applicant list. Volunteers staff assigned directly (no application) are listed in the
	 * history beside the decided applications (`buildApplicantBoard`).
	 *
	 * Approving is the moment a job slot is consumed — the whole write path
	 * (`JobApplicationRepository#review` → `JobRepository#confirmSlot`, with the
	 * application doc rolled back if the slot cannot be taken) already lives in
	 * the data layer; this screen is the queue that drives it.
	 *
	 * Everything is read from CouchDB with `_find` scoped to this job (#1520), not by loading every
	 * application and assignment of the shelter. The tiles come from slim field projections
	 * (`applicantSummary`); each list below is one DB page — status and shift go into the selector,
	 * `bookmark` pages it — and the name search and attendance filters narrow the rows on screen.
	 */
	import Search from '@lucide/svelte/icons/search';
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import Users from '@lucide/svelte/icons/users';
	import Hourglass from '@lucide/svelte/icons/hourglass';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import * as Select from '$lib/components/ui/select/index.js';
	import { Skeleton } from '$lib/components/ui/skeleton/index.js';
	import { formatThaiShortDate } from '$lib/utils/date';
	import { canAccessVolunteerBackoffice } from '$lib/auth/roles';
	import { getShelterCode } from '$lib/db/shelter';
	import { useShelter } from '$lib/features/shelters';
	import { authStore } from '$lib/stores/auth.svelte';
	import { shelterStore } from '$lib/stores/shelter.svelte';
	import BookmarkPager from './bookmark-pager.svelte';
	import JobApplicantRow from './job-applicant-row.svelte';
	import JobApplicantReviewDialog from './job-applicant-review-dialog.svelte';
	import StaffAssignmentRow from './staff-assignment-row.svelte';
	import ApplicantCompactRow from './applicant-compact-row.svelte';
	import { applicantAttendance, assignmentAttendance } from '../domain/applicant-attendance';
	import { applicationEntry, staffEntry } from '../domain/applicant-board';
	import {
		APPLICATION_STATUS_META,
		groupApplicationsByApplicant,
		pendingPersonPage
	} from '../domain/applicant-queue';
	import { volunteerAccessStatus } from '../domain/volunteer-access-status';
	import { assignmentCountForShift } from '../domain/shift-roster';
	import { volunteerSearchFields } from '../domain/volunteer-search';
	import {
		EMPTY_APPLICANT_FILTERS,
		filterJobApplicants,
		hasActiveApplicantFilters,
		type ApplicantAttendanceFilter,
		type ApplicantStatusFilter
	} from '../domain/applicant-filter';
	import type { Job } from '../domain/job.schema';
	import type { JobApplication } from '../domain/job-application.schema';
	import {
		todayDateString,
		useApplicantSummary,
		useShelterVolunteerAccounts,
		useSkillOptions,
		useApplicationsByIds,
		useStaffAssignmentPage,
		useVolunteerPageAssignments,
		useVolunteerSearchFields,
		useVolunteersByIds
	} from '../application/queries';
	import { cancelledList, onShiftList } from '../domain/applicant-lists';
	import { createMinuteClock } from './minute-clock.svelte';

	let { job }: { job: Job } = $props();

	const summaryQuery = useApplicantSummary(() => job._id);
	const skillCatalog = useSkillOptions();

	// Each applicant's system account and role here, with the same give / edit / revoke button as
	// the people tab (#1044). SA / SM / coordinator only; the server 403s anyone else.
	const shelterCode = $derived(shelterStore.selectedShelterCode ?? getShelterCode());
	const shelterQuery = useShelter(() => shelterCode);
	const shelterLine = $derived(shelterQuery.data?.name ?? shelterCode ?? '—');
	const canReadAccounts = $derived(
		canAccessVolunteerBackoffice(authStore.user?.roles ?? [], shelterCode)
	);
	const accountsQuery = useShelterVolunteerAccounts(
		() => shelterCode,
		() => canReadAccounts
	);
	const accounts = $derived(canReadAccounts ? accountsQuery.data : undefined);

	// #885 — "รอยืนยันการเข้างาน" turns on as time passes, so the clock ticks every minute;
	// `today` rides the same clock so it rolls over at Bangkok midnight with the page open.
	const { now } = createMinuteClock();
	const today = $derived(todayDateString(now));
	// People are counted once however many shifts they applied for or were assigned to; the
	// other tiles count shifts (#716).
	const counts = $derived(
		summaryQuery.data?.counts ?? {
			people: 0,
			pending: 0,
			confirmed: 0,
			declined: 0,
			staffAssigned: 0
		}
	);

	// Filters narrow the lists only; the tiles above keep counting everything (#849). The list
	// tabs replace the old status filter (#1520), so a filter never contradicts the open tab.
	let shiftChoice = $state('all'); // 'all' | 'today' | a `job.shifts[].id`
	let search = $state('');
	let attendanceFilter = $state<ApplicantAttendanceFilter>('all');

	const ATTENDANCE_OPTIONS: { value: ApplicantAttendanceFilter; label: string }[] = [
		{ value: 'all', label: 'ทั้งหมด' },
		{ value: 'not_checked_in', label: 'ยังไม่เช็คอิน' },
		{ value: 'awaiting_confirmation', label: 'รอยืนยันการเข้างาน' },
		{ value: 'working', label: 'กำลังปฏิบัติงาน' },
		{ value: 'completed', label: 'เสร็จสิ้น' }
	];
	const shiftOptions = $derived([
		{ value: 'all', label: 'ทุกกะ / ทุกวัน' },
		{ value: 'today', label: 'วันนี้' },
		...job.shifts.map((s, i) => ({
			value: s.id,
			label: `กะย่อย #${i + 1} · ${formatThaiShortDate(s.date)} ${s.start_time}-${s.end_time}`
		}))
	]);
	const shiftCriterion = $derived.by(() => {
		if (shiftChoice === 'today') return { id: null, date: today };
		const shift = job.shifts.find((s) => s.id === shiftChoice);
		return shift ? { id: shift.id, date: shift.date } : null;
	});

	// One list at a time (#1520). Approved and staff-assigned are both people on a shift, so they
	// share a tab; what was rejected or cancelled has its own.
	type Section = 'pending' | 'on_shift' | 'cancelled';
	const LIST_TABS: { key: Section; label: string }[] = [
		{ key: 'pending', label: 'รอพิจารณา' },
		{ key: 'on_shift', label: 'อนุมัติ/มอบหมายแล้ว' },
		{ key: 'cancelled', label: 'ปฏิเสธ/ยกเลิก' }
	];
	let activeList = $state<Section>('pending');
	// Attendance only means something for people on a shift: the filter shows on that tab only.
	const attendanceApplies = $derived(activeList === 'on_shift');
	const filters = $derived({
		status: 'all' as ApplicantStatusFilter,
		shift: shiftCriterion,
		search,
		attendance: attendanceApplies ? attendanceFilter : ('all' as ApplicantAttendanceFilter)
	});
	const filtersActive = $derived(hasActiveApplicantFilters(filters));
	// The clear button also sees the attendance choice kept for the on-shift tab, so it can be
	// cleared from any tab.
	const anyFilterSet = $derived(filtersActive || attendanceFilter !== 'all');

	// Pending is paged by person (6 a page); the decided lists by row (10 a page). The page index
	// is kept per list and per filter choice, so changing a filter starts again at page 1.
	const PENDING_PEOPLE_PER_PAGE = 6;
	const PAGE_SIZE = 10;
	let pagers = $state<Record<string, { marks: (string | null)[]; index: number }>>({});
	const pagerKey = (section: Section) =>
		`${section}|${shiftChoice}|${attendanceApplies ? attendanceFilter : 'all'}|${search.trim()}`;
	const pagerOf = (section: Section) => pagers[pagerKey(section)] ?? { marks: [null], index: 0 };
	function goNext(section: Section, bookmark: string | null) {
		const pager = pagerOf(section);
		pagers[pagerKey(section)] = {
			marks: [...pager.marks.slice(0, pager.index + 1), bookmark],
			index: pager.index + 1
		};
	}
	function goPrev(section: Section) {
		const pager = pagerOf(section);
		pagers[pagerKey(section)] = { ...pager, index: Math.max(0, pager.index - 1) };
	}

	// Every filter runs over the whole job (#1520) on the summary's slim rows, then each list is
	// paged and only that page is read in full. Names, nicknames and codes of the job's volunteers
	// are read only while something is searched.
	const summaryVolunteerIds = $derived.by(() => {
		const data = summaryQuery.data;
		if (!data) return [];
		return [
			...data.pending.map((a) => a.volunteer_id),
			...data.reviewed.map((a) => a.volunteer_id),
			...data.staff.map((a) => a.volunteer_id)
		].filter((id): id is string => !!id);
	});
	const searchFieldsQuery = useVolunteerSearchFields(
		() => summaryVolunteerIds,
		() => search.trim() !== ''
	);
	const people = $derived(
		new Map((searchFieldsQuery.data ?? []).map((v) => [v._id, volunteerSearchFields(v)]))
	);
	const summaryRows = $derived({
		pending: summaryQuery.data?.pending ?? [],
		reviewed: summaryQuery.data?.reviewed ?? [],
		staff: summaryQuery.data?.staff ?? [],
		assignments: summaryQuery.data?.assignments ?? []
	});
	// Counted for every tab with the shift + search choice; attendance narrows the on-shift tab only.
	const filtered = $derived(
		filterJobApplicants(summaryRows, { ...filters, attendance: 'all' }, { people, today, now })
	);
	const filteredOnShift = $derived(
		attendanceApplies && attendanceFilter !== 'all'
			? filterJobApplicants(summaryRows, filters, { people, today, now })
			: filtered
	);
	const onShiftItems = $derived(
		onShiftList({ ...filteredOnShift, assignments: summaryRows.assignments }, now.getTime())
	);
	const cancelledItems = $derived(
		cancelledList({ ...filtered, assignments: summaryRows.assignments })
	);

	// Pending: 6 people a page with all of their pending shifts.
	const pendingPage = $derived(
		pendingPersonPage(filtered.pending, pagerOf('pending').index, PENDING_PEOPLE_PER_PAGE)
	);
	const pendingIds = $derived(activeList === 'pending' ? pendingPage.ids : []);
	const pendingQuery = useApplicationsByIds(() => pendingIds);

	// The decided tab on screen: its page of items, split into the two document types to read.
	const decidedPage = $derived.by(() => {
		const items =
			activeList === 'on_shift' ? onShiftItems : activeList === 'cancelled' ? cancelledItems : [];
		const index = pagerOf(activeList).index;
		return items.slice(index * PAGE_SIZE, (index + 1) * PAGE_SIZE);
	});
	const decidedTotal = $derived(
		activeList === 'on_shift'
			? onShiftItems.length
			: activeList === 'cancelled'
				? cancelledItems.length
				: 0
	);
	const reviewedIds = $derived(
		decidedPage.filter((i) => i.kind === 'application').map((i) => i.id)
	);
	const staffIds = $derived(decidedPage.filter((i) => i.kind === 'staff').map((i) => i.id));
	const reviewedQuery = useApplicationsByIds(() => reviewedIds);
	const staffQuery = useStaffAssignmentPage(() => staffIds);
	const staffDocs = $derived.by(() => {
		const byId = new Map((staffQuery.data ?? []).map((a) => [a._id, a]));
		return staffIds.map((id) => byId.get(id)).filter((a) => a !== undefined);
	});

	const pendingItems = $derived.by(() => {
		const byId = new Map((pendingQuery.data ?? []).map((a) => [a._id, a]));
		return pendingIds.map((id) => byId.get(id)).filter((a) => a !== undefined);
	});
	const reviewedItems = $derived.by(() => {
		const byId = new Map((reviewedQuery.data ?? []).map((a) => [a._id, a]));
		return reviewedIds.map((id) => byId.get(id)).filter((a) => a !== undefined);
	});

	// The check-in actions on a row need that volunteer's assignments; read just those.
	const pageVolunteerIds = $derived.by(() => {
		const ids = [
			...[...pendingItems, ...reviewedItems].map((a) => a.volunteer_id),
			...staffDocs.map((a) => a.volunteer_id)
		].filter((id): id is string => !!id);
		return ids.filter((id, i) => ids.indexOf(id) === i).sort();
	});
	const assignmentsQuery = useVolunteerPageAssignments(
		() => job._id,
		() => pageVolunteerIds
	);
	const assignments = $derived(assignmentsQuery.data ?? []);
	// Only the people on the rows on screen (#1605), not the shelter's whole roster.
	const volunteersQuery = useVolunteersByIds(() => pageVolunteerIds);
	const volunteerById = $derived(new Map((volunteersQuery.data ?? []).map((v) => [v._id, v])));
	const loading = $derived(
		summaryQuery.isPending || (pageVolunteerIds.length > 0 && volunteersQuery.isPending)
	);

	const pendingGroups = $derived(groupApplicationsByApplicant(pendingItems));
	const viewPendingShifts = $derived(pendingGroups.reduce((n, g) => n + g.applications.length, 0));
	// The decided page's rows, in the page's order (needs check-in first, or newest first).
	const decidedEntries = $derived.by(() => {
		const apps = new Map(reviewedItems.map((a) => [a._id, a]));
		const staff = new Map(staffDocs.map((a) => [a._id, a]));
		return decidedPage.flatMap((item) => {
			if (item.kind === 'application') {
				const doc = apps.get(item.id);
				return doc ? [applicationEntry(doc, volunteerById)] : [];
			}
			const doc = staff.get(item.id);
			return doc ? [staffEntry(doc, volunteerById)] : [];
		});
	});
	const listsLoading = $derived(
		(pendingIds.length > 0 && pendingQuery.isPending) ||
			(reviewedIds.length > 0 && reviewedQuery.isPending) ||
			(staffIds.length > 0 && staffQuery.isPending)
	);

	function clearFilters() {
		shiftChoice = 'all';
		search = EMPTY_APPLICANT_FILTERS.search;
		attendanceFilter = EMPTY_APPLICANT_FILTERS.attendance;
	}

	const selectTriggerClass =
		'h-10 data-[size=default]:h-10 w-full min-w-0 rounded-xl bg-background px-3 shadow-xs';

	const tiles = $derived([
		{
			key: 'total',
			list: null as Section | null,
			label: 'ผู้สมัครทั้งหมด',
			value: counts.people,
			unit: 'คน',
			tone: 'border-border bg-card'
		},
		{
			key: 'pending',
			list: 'pending' as Section | null,
			label: 'รอพิจารณา',
			value: counts.pending,
			unit: 'กะ',
			tone: 'border-border bg-muted/50'
		},
		{
			key: 'confirmed',
			list: 'on_shift' as Section | null,
			label: 'อนุมัติใบสมัครแล้ว',
			value: counts.confirmed,
			unit: 'กะ',
			tone: 'border-emerald-200 bg-emerald-50/70'
		},
		{
			key: 'declined',
			list: 'cancelled' as Section | null,
			label: '✕ ปฏิเสธ/ยกเลิก',
			value: counts.declined,
			unit: 'กะ',
			tone: 'border-rose-200 bg-rose-50/70'
		},
		{
			key: 'staff',
			list: 'on_shift' as Section | null,
			label: 'มอบหมายโดยเจ้าหน้าที่',
			value: counts.staffAssigned,
			unit: 'กะ',
			tone: 'border-sky-200 bg-sky-50/70'
		}
	]);

	/**
	 * `job.shifts` position for an application's chosen slot — the application
	 * stores the concrete `shift_id` plus a date/time snapshot, so the label
	 * is a best-effort match and is simply omitted when nothing lines up.
	 */
	// Seats held per shift over the whole job (#1520), so a pending row says a shift is full before
	// anyone presses approve. Same count the job form and the assign page use.
	const seatsByShift = $derived.by(() => {
		const all = summaryQuery.data?.assignments ?? [];
		return new Map(
			job.shifts.map((s) => [
				s.id,
				{ held: assignmentCountForShift(s, job._id, all), quota: s.quota }
			])
		);
	});
	function seatsFor(application: JobApplication): { held: number; quota: number } | null {
		const id = application.shift_id ?? application.selected_shift.shift_id;
		const shift =
			(id ? job.shifts.find((s) => s.id === id) : undefined) ??
			job.shifts.find(
				(s) =>
					s.date === application.selected_shift.date &&
					s.start_time === application.selected_shift.start_time &&
					s.end_time === application.selected_shift.end_time
			);
		return shift ? (seatsByShift.get(shift.id) ?? null) : null;
	}

	function shiftLabelFor(application: JobApplication): string | null {
		const index = job.shifts.findIndex(
			(s) =>
				s.date === application.selected_shift.date &&
				s.start_time === application.selected_shift.start_time &&
				s.end_time === application.selected_shift.end_time
		);
		return index === -1 ? null : `กะย่อย #${index + 1}`;
	}

	function volunteerFor(application: JobApplication) {
		return application.volunteer_id ? (volunteerById.get(application.volunteer_id) ?? null) : null;
	}

	/** The job's sub-shift a staff assignment points at, or `null` for a legacy/deleted one. */
	function staffShiftFor(shiftId: string | null) {
		const index = shiftId ? job.shifts.findIndex((s) => s.id === shiftId) : -1;
		if (index === -1) return null;
		const { start_time, end_time } = job.shifts[index];
		return { label: `กะย่อย #${index + 1}`, start_time, end_time };
	}

	let reviewOpen = $state(false);
	let reviewTargets = $state<JobApplication[]>([]);
	let reviewDecision = $state<'confirmed' | 'rejected'>('confirmed');

	function openReview(applications: JobApplication[], decision: 'confirmed' | 'rejected') {
		reviewTargets = applications;
		reviewDecision = decision;
		reviewOpen = true;
	}

	const reviewVolunteerId = $derived(reviewTargets[0]?.volunteer_id ?? null);
</script>

<div class="space-y-4">
	<div class="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
		{#each tiles as tile (tile.key)}
			<button
				type="button"
				aria-pressed={tile.list !== null && activeList === tile.list}
				onclick={() => {
					if (tile.list) activeList = tile.list;
				}}
				class={[
					'rounded-2xl border p-3.5 text-left transition-shadow focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
					tile.list !== null && activeList === tile.list && 'ring-2 ring-primary',
					tile.tone
				]}
			>
				<span class="block text-xs font-medium text-muted-foreground">{tile.label}</span>
				<span class="mt-1 block text-2xl font-bold text-foreground tabular-nums"
					>{tile.value} {tile.unit}</span
				>
			</button>
		{/each}
	</div>

	<div class="rounded-2xl border border-border bg-card p-4 shadow-xs">
		<div class="flex flex-wrap items-center justify-between gap-3">
			<h3 class="inline-flex items-center gap-2 text-sm font-bold text-foreground">
				<Users class="h-4 w-4 text-primary" />
				รายชื่อและสถานะผู้สมัครงานอาสานี้
			</h3>
		</div>

		{#if loading}
			<div class="mt-3 space-y-3">
				<Skeleton class="h-32 w-full rounded-xl" />
				<Skeleton class="h-32 w-full rounded-xl" />
			</div>
		{:else if counts.people === 0}
			<div
				class="mt-3 flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border py-14 text-center text-muted-foreground"
			>
				<Users class="h-8 w-8" />
				<p class="text-sm font-medium">ยังไม่มีผู้สมัครงานนี้</p>
				<p class="max-w-md text-xs">
					เมื่อมีผู้สมัครเข้ามา รายชื่อจะขึ้นที่นี่เพื่อรอการอนุมัติ หรือกด "มอบหมายงานให้อาสา"
					เพื่อดึงอาสาในทะเบียนเข้ากะโดยตรง
				</p>
			</div>
		{:else}
			<!-- Sub-tabs (#1520): one list on screen at a time, each with its whole-job count. -->
			<div
				role="tablist"
				aria-label="รายการผู้สมัคร"
				class="mt-3 flex flex-wrap gap-1.5 rounded-xl bg-muted/50 p-1"
			>
				{#each LIST_TABS as tab (tab.key)}
					<button
						type="button"
						role="tab"
						aria-selected={activeList === tab.key}
						data-testid="applicants-list-tab-{tab.key}"
						class="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold whitespace-nowrap transition-colors {activeList ===
						tab.key
							? 'bg-background text-foreground shadow-xs'
							: 'text-muted-foreground hover:text-foreground'}"
						onclick={() => (activeList = tab.key)}
					>
						{tab.label}
						<span
							class="rounded-full px-1.5 text-[11px] tabular-nums {tab.key === 'pending' &&
							pendingPage.people > 0
								? 'bg-amber-500 text-white'
								: 'bg-muted text-muted-foreground'}"
						>
							{tab.key === 'pending'
								? `${pendingPage.people} คน`
								: tab.key === 'on_shift'
									? `${onShiftItems.length} กะ`
									: `${cancelledItems.length} กะ`}
						</span>
					</button>
				{/each}
			</div>

			<!-- One toolbar for every tab (#1520): same controls, same place, so nothing jumps when the
				tab changes. Attendance belongs to the on-shift list and sits inside it. -->
			<div
				role="search"
				aria-label="ค้นหาและกรองผู้สมัคร"
				class="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center"
				data-testid="applicants-toolbar"
			>
				<div class="relative min-w-0 flex-1">
					<Search
						class="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground"
					/>
					<Input
						type="search"
						placeholder="ค้นหาชื่อ นามสกุล ชื่อเล่น เบอร์โทร หรือรหัส V-xxx"
						aria-label="ค้นหาผู้สมัคร"
						bind:value={search}
						class="h-10 rounded-xl bg-background pl-9 shadow-xs"
					/>
				</div>
				<div class="flex items-center gap-2">
					<div class="min-w-0 flex-1 sm:w-72 sm:flex-none">
						<Select.Root type="single" bind:value={shiftChoice}>
							<Select.Trigger class={selectTriggerClass} aria-label="กรองตามกะ / วันที่">
								<span class="inline-flex min-w-0 items-center gap-2">
									<CalendarDays class="h-4 w-4 shrink-0 text-muted-foreground" />
									<span class="truncate">
										{(shiftOptions.find((o) => o.value === shiftChoice) ?? shiftOptions[0]).label}
									</span>
								</span>
							</Select.Trigger>
							<Select.Content>
								{#each shiftOptions as opt (opt.value)}
									<Select.Item value={opt.value} label={opt.label} />
								{/each}
							</Select.Content>
						</Select.Root>
					</div>
					<Button
						type="button"
						variant="ghost"
						size="sm"
						class="h-10 shrink-0"
						disabled={!anyFilterSet}
						onclick={clearFilters}
					>
						ล้างตัวกรอง
					</Button>
				</div>
			</div>

			{#if listsLoading}
				<div class="mt-3 space-y-3">
					<Skeleton class="h-32 w-full rounded-xl" />
					<Skeleton class="h-32 w-full rounded-xl" />
				</div>
			{:else if activeList === 'pending'}
				<section
					data-testid="applicants-pending-section"
					aria-labelledby="applicants-pending-heading"
					class="mt-3 rounded-xl border border-amber-200 bg-amber-50/40 p-3 sm:p-4"
				>
					<div class="flex flex-wrap items-center justify-between gap-2">
						<h4
							id="applicants-pending-heading"
							class="inline-flex items-center gap-2 text-sm font-bold text-foreground"
						>
							<Hourglass class="h-4 w-4 text-amber-600" />
							รอพิจารณา{#if pendingGroups.length > 0}
								({pendingGroups.length} คน · {viewPendingShifts} กะในหน้านี้){/if}
						</h4>
						<span class="text-2xs text-muted-foreground"
							>ทั้งหมด {pendingPage.people} คน · {filtered.pending.length} กะ · เรียงตามวันที่สมัคร</span
						>
					</div>
					{#if pendingGroups.length > 0}
						<ul class="mt-3 space-y-3">
							{#each pendingGroups as group (group.key)}
								{@const volunteer = volunteerFor(group.applications[0])}
								<JobApplicantRow
									applications={group.applications}
									{volunteer}
									volunteerCode={volunteer?.volunteer_code ?? null}
									shiftLabelOf={shiftLabelFor}
									seatsOf={seatsFor}
									requiredSkills={job.skills_required ?? []}
									skillOptions={skillCatalog.options}
									{assignments}
									{today}
									onreview={openReview}
									accessStatus={volunteer ? volunteerAccessStatus(volunteer, accounts) : null}
									{shelterLine}
								/>
							{/each}
						</ul>
					{:else}
						<p class="mt-3 text-center text-xs text-muted-foreground">
							{filtersActive ? 'ไม่มีผู้รอพิจารณาตามตัวกรอง' : 'ไม่มีผู้รอพิจารณา'}
						</p>
					{/if}
					<BookmarkPager
						page={pagerOf('pending').index + 1}
						hasNext={(pagerOf('pending').index + 1) * PENDING_PEOPLE_PER_PAGE < pendingPage.people}
						pending={pendingQuery.isFetching}
						onprev={() => goPrev('pending')}
						onnext={() => goNext('pending', null)}
					/>
				</section>
			{:else}
				<section
					data-testid="applicants-{activeList}-section"
					aria-label={activeList === 'on_shift' ? 'อนุมัติ/มอบหมายแล้ว' : 'ปฏิเสธ/ยกเลิก'}
					class="mt-3 rounded-xl border border-border bg-muted/20 p-3 sm:p-4"
				>
					{#if activeList === 'on_shift'}
						<div
							role="group"
							aria-label="กรองตามสถานะการเข้างาน"
							class="mb-2 flex flex-wrap gap-1.5"
							data-testid="applicants-attendance-filter"
						>
							{#each ATTENDANCE_OPTIONS as opt (opt.value)}
								<button
									type="button"
									aria-pressed={attendanceFilter === opt.value}
									class="min-h-8 rounded-full border px-3 text-xs font-medium transition-colors {attendanceFilter ===
									opt.value
										? 'border-primary bg-primary text-primary-foreground'
										: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
									onclick={() => (attendanceFilter = opt.value)}
								>
									{opt.label}
								</button>
							{/each}
						</div>
					{/if}
					<p class="text-2xs text-muted-foreground">
						{#if activeList === 'on_shift'}
							อนุมัติใบสมัคร {counts.confirmed} · มอบหมายโดยเจ้าหน้าที่ {counts.staffAssigned} กะ · เรียง
							ต้องเช็คอิน → ต้องเช็คเอาต์ → กะที่จะถึง → ผ่านไปแล้ว
						{:else}
							ปฏิเสธ/ยกเลิกทั้งหมด {counts.declined} กะ · ล่าสุดก่อน
						{/if}
					</p>
					{#if decidedEntries.length > 0}
						<ul class="mt-2 space-y-2">
							{#each decidedEntries as entry (entry.key)}
								{#if entry.kind === 'application'}
									{@const app = entry.application}
									{@const meta = APPLICATION_STATUS_META[app.status]}
									<ApplicantCompactRow
										name={entry.person.name}
										code={entry.person.code}
										shiftLine={`${formatThaiShortDate(app.selected_shift.date)} · ${app.selected_shift.start_time} - ${app.selected_shift.end_time} น. · ${shiftLabelFor(app) ?? 'กะถูกลบแล้ว'}`}
										chip={{ label: meta.label, class: meta.chipClass }}
										attendance={applicantAttendance(
											app,
											assignments,
											entry.volunteer?.identity_verified ?? false,
											today
										)}
										volunteer={entry.volunteer}
									>
										{#snippet details()}
											<JobApplicantRow
												applications={[app]}
												volunteer={entry.volunteer}
												volunteerCode={entry.person.code}
												shiftLabelOf={shiftLabelFor}
												requiredSkills={job.skills_required ?? []}
												skillOptions={skillCatalog.options}
												{assignments}
												{today}
												onreview={openReview}
												accessStatus={entry.volunteer
													? volunteerAccessStatus(entry.volunteer, accounts)
													: null}
												{shelterLine}
											/>
										{/snippet}
									</ApplicantCompactRow>
								{:else}
									{@const shift = staffShiftFor(entry.shiftId)}
									<ApplicantCompactRow
										name={entry.person.name}
										code={entry.person.code}
										shiftLine={`${formatThaiShortDate(entry.assignment.date)} · ${shift ? `${shift.start_time} - ${shift.end_time} น. · ${shift.label}` : 'กะถูกลบแล้ว'}`}
										chip={entry.assignment.status === 'cancelled'
											? {
													label: 'ยกเลิกการมอบหมาย',
													class: 'bg-rose-50 text-rose-700 ring-rose-200'
												}
											: {
													label: 'มอบหมายโดยเจ้าหน้าที่',
													class: 'bg-sky-50 text-sky-700 ring-sky-200'
												}}
										attendance={assignmentAttendance(
											entry.assignment,
											entry.volunteer?.identity_verified ?? false,
											today
										)}
										volunteer={entry.volunteer}
									>
										{#snippet details()}
											<StaffAssignmentRow {entry} {shift} {today} />
										{/snippet}
									</ApplicantCompactRow>
								{/if}
							{/each}
						</ul>
					{:else}
						<p class="mt-3 text-center text-xs text-muted-foreground">
							{filtersActive ? 'ไม่มีรายการตามตัวกรอง' : 'ยังไม่มีรายการ'}
						</p>
					{/if}
					<BookmarkPager
						page={pagerOf(activeList).index + 1}
						hasNext={(pagerOf(activeList).index + 1) * PAGE_SIZE < decidedTotal}
						pending={reviewedQuery.isFetching || staffQuery.isFetching}
						onprev={() => goPrev(activeList)}
						onnext={() => goNext(activeList, null)}
					/>
				</section>
			{/if}
		{/if}
	</div>

	<JobApplicantReviewDialog
		bind:open={reviewOpen}
		{job}
		applications={reviewTargets}
		volunteer={reviewVolunteerId ? (volunteerById.get(reviewVolunteerId) ?? null) : null}
		decision={reviewDecision}
	/>
</div>
