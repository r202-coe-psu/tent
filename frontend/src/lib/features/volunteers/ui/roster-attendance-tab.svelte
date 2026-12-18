<script lang="ts">
	/**
	 * Tab 2 — "ตารางกะและเช็คอินอาสาสมัคร (Roster & Live Attendance)"
	 * (owner-approved mockup, 2026-08-29). Composes the Today's Live Attendance
	 * Bar, the Fast Scan & Live Roster search/filter bar, and the roster list;
	 * owns the Check-In Audit Trail dialog.
	 *
	 * The 3 attendance-bar tiles reuse `useHubMetrics()`'s `checkedInNow` /
	 * `assigned` / `completed` fields — `domain/hub-metrics.ts#computeHubMetrics`
	 * is the ONLY function allowed to produce these counters (CR-094 FR-VOL-08.2
	 * / AC-094-09); this tab must not recompute them from `useTodayAttendance()`
	 * itself even though it also fetches that list for the row-level detail.
	 * Those 3 tiles therefore ALWAYS describe today; the roster list below them
	 * can be moved to another date with the date filter, so a non-today view
	 * says so explicitly instead of letting the tiles read as that day's totals.
	 *
	 * "เปิดหน้าจอเช็คอินหน้างาน" links out to the on-site check-in screen
	 * (`/onsite/volunteer-check-in`, `volunteer-check-in.svelte`) — its own
	 * route/feature with its own camera QR scan + search fallback, not
	 * reimplemented here.
	 *
	 * Deliberately out of scope for this pass (owner instruction 2026-08-29 —
	 * mock up only, no real hardware build yet):
	 *   - "สแกนรับเข้างาน" camera scan — see `roster-scan-bar.svelte`.
	 * Everything else (the roster list's scan-dialog check-in/out, manual override,
	 * and the audit trail) is wired to real `shift_assignment` data/mutations —
	 * see `roster-row.svelte` / `roster-audit-trail-dialog.svelte`.
	 *
	 * Also deliberately NOT built: a "โหมดสาธิต / demo mode" RBAC-unlock banner.
	 * `volunteer-hub-header.svelte` already documents this as a mockup-only
	 * artifact excluded by CR-094 FR-VOL-08.7 (this app enforces RBAC for real,
	 * server-side — there is no "temporarily unlock everything" mode to render).
	 */
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import Monitor from '@lucide/svelte/icons/monitor';
	import History from '@lucide/svelte/icons/history';
	import Inbox from '@lucide/svelte/icons/inbox';
	import { resolve } from '$app/paths';
	import { canAccessVolunteerBackoffice } from '$lib/auth/roles';
	import { getShelterCode } from '$lib/db/shelter';
	import { useShelter } from '$lib/features/shelters';
	import { authStore } from '$lib/stores/auth.svelte';
	import { shelterStore } from '$lib/stores/shelter.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import { Skeleton } from '$lib/components/ui/skeleton/index.js';
	import PaginationControls from '$lib/components/pagination-controls.svelte';
	import RosterLiveAttendanceBar, {
		type AttendanceTileFilter
	} from './roster-live-attendance-bar.svelte';
	import RosterScanBar from './roster-scan-bar.svelte';
	import RosterRow from './roster-row.svelte';
	import { createMinuteClock } from './minute-clock.svelte';
	import RosterAuditTrailDialog from './roster-audit-trail-dialog.svelte';
	import {
		useHubMetrics,
		todayDateString,
		useTodayAttendance,
		useShiftAssignments,
		useVolunteersByIds,
		useJobs,
		useShelterVolunteerAccounts
	} from '../application/queries';
	import { ASSIGNED_STATUSES } from '../domain/hub-metrics';
	import { sortAttendance } from '../domain/attendance-order';
	import { showOnDailyRoster } from '../domain/closed-profile-visibility';
	import { accountsByVolunteer, rosterAccessStatus } from '../domain/volunteer-access-status';
	import { toast } from 'svelte-sonner';
	import { matchesVolunteerSearch, volunteerSearchFields } from '../domain/volunteer-search';
	import type {
		ShiftAssignment,
		ShiftAssignmentStatus,
		ShiftKind
	} from '../domain/shift-assignment.schema';

	/** Groups the attendance-bar tile keys map to — mirrors `computeHubMetrics`'s
	 *  own grouping so the click-to-filter tiles never drift from the counters
	 *  they're drawn from (CR-094 FR-VOL-08.2). */
	const TILE_STATUS_GROUPS: Record<
		Exclude<AttendanceTileFilter, ''>,
		ReadonlySet<ShiftAssignmentStatus>
	> = {
		active: new Set(['checked_in']),
		expected: ASSIGNED_STATUSES,
		completed: new Set(['completed'])
	};

	// One ticking clock so `today` (the row's check-in date gate) rolls over at Bangkok midnight.
	const { now } = createMinuteClock();
	let dateFilter = $state(todayDateString());
	const isToday = $derived(dateFilter === todayDateString(now));

	const hubMetrics = useHubMetrics();
	const attendanceQuery = useTodayAttendance(() => dateFilter);
	const jobsQuery = useJobs();

	let auditDialogOpen = $state(false);
	let auditPresetVolunteerId = $state<string | null>(null);
	/**
	 * The audit trail spans every assignment the shelter has, so it is read only while its
	 * dialog is open (#1605), not on every visit to the roster.
	 */
	const allAssignmentsQuery = useShiftAssignments(undefined, () => auditDialogOpen);

	/** Only the volunteers on this day's rows (plus the audit trail's, while it is open). */
	const volunteerIds = $derived(
		[
			...new Set([
				...(attendanceQuery.data ?? []).map((a) => a.volunteer_id),
				...(auditDialogOpen ? (allAssignmentsQuery.data ?? []) : []).map((a) => a.volunteer_id)
			])
		].sort()
	);
	const volunteersQuery = useVolunteersByIds(() => volunteerIds);

	const volunteersById = $derived.by(() => {
		const map = new Map(volunteersQuery.data?.map((v) => [v._id, v]) ?? []);
		return map;
	});
	// Each row's system account, with the same verify / give / edit button as the applicants tab
	// (CR-221 FR-24, FR-25). SA / SM / coordinator only; the server 403s anyone else.
	const shelterCode = $derived(shelterStore.selectedShelterCode ?? getShelterCode());
	const shelterQuery = useShelter(() => shelterCode);
	const shelterLine = $derived(shelterQuery.data?.name ?? shelterCode);
	const canManageAccess = $derived(
		canAccessVolunteerBackoffice(authStore.user?.roles ?? [], shelterCode)
	);
	const accountsQuery = useShelterVolunteerAccounts(
		() => shelterCode,
		() => canManageAccess
	);
	// Indexed once per load, so each row finds its account without scanning the list.
	const accounts = $derived(accountsByVolunteer(accountsQuery.data));
	// The strip waits for the real accounts (a skeleton), never guessing from `user_name`.
	const accountsPending = $derived(canManageAccess && accountsQuery.isPending);
	// Not state: it only remembers which failure was already toasted.
	let toastedAccountsError: unknown = null;
	$effect(() => {
		const error = canManageAccess ? accountsQuery.error : null;
		if (!error || error === toastedAccountsError) return;
		toastedAccountsError = error;
		toast.error('โหลดข้อมูลบัญชีระบบของอาสาสมัครไม่สำเร็จ กรุณาลองใหม่');
	});
	const jobTitleById = $derived.by(() => {
		const map = new Map(jobsQuery.data?.map((j) => [j._id, j.title]) ?? []);
		return map;
	});

	let search = $state('');
	let shiftFilter = $state<ShiftKind | ''>('');
	let statusFilter = $state<ShiftAssignmentStatus | ''>('');
	let tileFilter = $state<AttendanceTileFilter>('');

	function matchesSearch(assignment: ShiftAssignment, term: string): boolean {
		if (!term) return true;
		const v = volunteersById.get(assignment.volunteer_id);
		return !!v && matchesVolunteerSearch(volunteerSearchFields(v), term);
	}

	const rows = $derived.by(() => {
		// A closed profile is shown only where it can be reopened (#1520), not on the roster —
		// except a row still checked in (staff must check out) or, on today's list, finished
		// (counted by the "completed" tile, which always describes today) (CR-272 FR-7).
		let list = (attendanceQuery.data ?? []).filter((a) => {
			const volunteer = volunteersById.get(a.volunteer_id);
			return !!volunteer && showOnDailyRoster(a.status, volunteer.status === 'inactive', isToday);
		});
		if (tileFilter) {
			const statuses = TILE_STATUS_GROUPS[tileFilter];
			list = list.filter((a) => statuses.has(a.status));
		}
		if (shiftFilter) list = list.filter((a) => a.shift === shiftFilter);
		if (statusFilter) list = list.filter((a) => a.status === statusFilter);
		if (search) list = list.filter((a) => matchesSearch(a, search));
		// Checked in/out on top, then the shift closest to now (re-sorts every minute).
		return sortAttendance(list, now.getTime());
	});

	const PAGE_SIZE = 10;
	let currentPage = $state(1);

	$effect(() => {
		void tileFilter;
		void shiftFilter;
		void statusFilter;
		void search;
		currentPage = 1;
	});

	const totalFiltered = $derived(rows.length);
	const totalPages = $derived(Math.max(1, Math.ceil(totalFiltered / PAGE_SIZE)));
	const safePage = $derived(Math.max(1, Math.min(currentPage, totalPages)));
	const paginatedRows = $derived(rows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE));

	const isLoading = $derived(
		attendanceQuery.isPending || (volunteerIds.length > 0 && volunteersQuery.isPending)
	);

	function openAudit(volunteerId: string | null = null) {
		auditPresetVolunteerId = volunteerId;
		auditDialogOpen = true;
	}

	const auditEventCount = $derived.by(() => {
		let n = 0;
		for (const a of allAssignmentsQuery.data ?? []) {
			if (a.check_in_at) n += 1;
			if (a.check_out_at) n += 1;
		}
		return n;
	});
</script>

<div class="space-y-4">
	<div class="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
		<div class="min-w-0">
			<div class="flex items-center gap-2">
				<div class="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
					<CalendarDays class="h-4.5 w-4.5" />
				</div>
				<h2 class="text-lg font-bold text-foreground">ตารางกะและเช็คอินอาสาสมัคร</h2>
			</div>
			<Badge
				variant="outline"
				class="mt-2 gap-1.5 border-emerald-300 bg-emerald-50 text-[11px] text-emerald-700"
			>
				<span class="h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
				Live On-Site Tracking
			</Badge>
			<p class="mt-1.5 max-w-2xl text-xs text-muted-foreground">
				ติดตามสถานะรายงานตัวเข้ากะประจำวัน เช็คอิน/เช็คเอาต์ด้วยการสแกน QR ของอาสาสมัคร
				หรือโดยไม่สแกนพร้อมระบุเหตุผล
			</p>
		</div>

		<div class="flex shrink-0 flex-wrap items-center gap-2">
			<Button
				href={resolve('/onsite/volunteer-check-in')}
				class="gap-1.5 bg-primary-dark text-white hover:bg-primary-dark/90"
			>
				<Monitor class="h-4 w-4" />
				เปิดหน้าจอเช็คอินหน้างาน
			</Button>
			<Button variant="outline" class="gap-1.5" onclick={() => openAudit(null)}>
				<History class="h-4 w-4" />
				ประวัติ Audit Trail{allAssignmentsQuery.data ? ` (${auditEventCount})` : ''}
			</Button>
		</div>
	</div>

	<RosterLiveAttendanceBar
		activeOnSite={hubMetrics.data?.checkedInNow ?? 0}
		expectedToday={hubMetrics.data?.assigned ?? 0}
		completed={hubMetrics.data?.completed ?? 0}
		isPending={hubMetrics.isPending}
		bind:selected={tileFilter}
	/>

	<RosterScanBar
		bind:search
		bind:shift={shiftFilter}
		bind:status={statusFilter}
		bind:date={dateFilter}
	/>

	{#if !isToday}
		<div
			class="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-amber-900"
		>
			<CalendarDays class="mt-0.5 h-4 w-4 shrink-0" />
			<p class="text-xs">
				กำลังดูตารางกะของวันที่ <span class="font-bold">{dateFilter}</span> (ไม่ใช่วันนี้) — ตัวเลขสรุป
				3 ช่องด้านบนยังนับเฉพาะวันนี้เสมอ
			</p>
		</div>
	{/if}

	{#if isLoading}
		<div class="space-y-3">
			{#each [0, 1, 2, 3] as key (key)}
				<Skeleton class="h-28 rounded-2xl" />
			{/each}
		</div>
	{:else if attendanceQuery.isError}
		<p
			class="rounded-xl border border-destructive/20 bg-destructive/5 p-4 text-sm text-destructive"
		>
			โหลดตารางกะไม่สำเร็จ: {attendanceQuery.error instanceof Error
				? attendanceQuery.error.message
				: 'เกิดข้อผิดพลาด'}
		</p>
	{:else if rows.length === 0}
		<div
			class="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border py-16 text-center text-muted-foreground"
		>
			<Inbox class="h-8 w-8" />
			<p class="text-sm font-medium">
				{(attendanceQuery.data ?? []).length === 0
					? isToday
						? 'ยังไม่มีตารางกะของวันนี้'
						: `ไม่มีตารางกะของวันที่ ${dateFilter}`
					: 'ไม่มีรายการที่ตรงกับตัวกรองที่เลือก'}
			</p>
		</div>
	{:else}
		<div class="space-y-3">
			{#each paginatedRows as assignment (assignment._id)}
				{@const volunteer = volunteersById.get(assignment.volunteer_id)}
				{#if volunteer}
					<RosterRow
						{assignment}
						{volunteer}
						jobTitle={jobTitleById.get(assignment.job_id)}
						today={todayDateString(now)}
						accessStatus={rosterAccessStatus(volunteer, canManageAccess, accounts)}
						{accountsPending}
						canVerify={canManageAccess}
						{shelterLine}
						onhistory={(volunteerId) => openAudit(volunteerId)}
					/>
				{/if}
			{/each}
		</div>

		{#if totalPages > 1}
			<div class="flex flex-col items-center justify-between gap-3 pt-2 sm:flex-row">
				<p class="text-xs text-muted-foreground">
					แสดงรายการที่ {(safePage - 1) * PAGE_SIZE + 1} - {Math.min(
						safePage * PAGE_SIZE,
						totalFiltered
					)} จากทั้งหมด {totalFiltered} รายการ
				</p>
				<PaginationControls bind:page={currentPage} count={totalFiltered} perPage={PAGE_SIZE} />
			</div>
		{/if}
	{/if}
</div>

<RosterAuditTrailDialog
	bind:open={auditDialogOpen}
	assignments={allAssignmentsQuery.data ?? []}
	{volunteersById}
	initialVolunteerId={auditPresetVolunteerId}
	loading={allAssignmentsQuery.isPending ||
		(volunteerIds.length > 0 && volunteersQuery.isPending) ||
		volunteersQuery.isPlaceholderData}
/>
