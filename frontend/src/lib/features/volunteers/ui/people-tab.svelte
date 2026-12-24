<script lang="ts">
	/**
	 * Tab 3 — "รายชื่อและการอนุมัติ / People" (owner-approved mockup,
	 * 2026-08-28; switched the roster from a stack of div-grid cards to a real
	 * `Table.Root`/`Table.Header`/`Table.Body` 2026-08-30 so rows sit flush
	 * against each other under one column-label header, mirroring
	 * `users/ui/user-list.svelte`). Composes the stat pills, search/filter bar,
	 * the "รออนุมัติ" sub-filter chips, and the roster table; owns the
	 * walk-in registration dialog. `volunteer-card.svelte` (per-row
	 * `Table.Row`) owns the per-row action dialogs.
	 *
	 * Every filter here runs client-side over one unfiltered `useVolunteers()`
	 * fetch (mirrors `job-board-tab.svelte`'s `useJobs()` + in-memory
	 * `$derived.by` filtering) rather than round-tripping through
	 * `VolunteerFilter` per keystroke/toggle.
	 */
	import Inbox from '@lucide/svelte/icons/inbox';
	import UsersRound from '@lucide/svelte/icons/users-round';
	import Zap from '@lucide/svelte/icons/zap';
	import { SvelteMap } from 'svelte/reactivity';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Skeleton } from '$lib/components/ui/skeleton/index.js';
	import * as Table from '$lib/components/ui/table/index.js';
	import PaginationControls from '$lib/components/pagination-controls.svelte';
	import { getShelterCode } from '$lib/db/shelter';
	import { shelterStore } from '$lib/stores/shelter.svelte';
	import { useShelter } from '$lib/features/shelters';
	import { formatMasterLabel, useMasterData } from '$lib/features/master-data';
	import { canAccessVolunteerBackoffice } from '$lib/auth/roles';
	import { authStore } from '$lib/stores/auth.svelte';
	import VolunteerStatPills, { type PeopleStatFilter } from './volunteer-stat-pills.svelte';
	import VolunteerFilterBar, { type AccountFilter } from './volunteer-filter-bar.svelte';
	import VolunteerApprovalChips, { type ApprovalChip } from './volunteer-approval-chips.svelte';
	import VolunteerCard from './volunteer-card.svelte';
	import WalkInRegistrationDialog from './walk-in-registration-dialog.svelte';
	import {
		useShelterVolunteerAccounts,
		useVolunteers,
		useTodayAttendance,
		useShiftAssignmentsWhere,
		useSkillOptions,
		todayDateString
	} from '../application/queries';
	import { upcomingShifts, upcomingWindowStart } from '../domain/shift-readiness';
	import { createMinuteClock } from './minute-clock.svelte';
	import { hasPendingControlledSkill, identityVerificationStatus } from '../domain/verification';
	import { skillMatches } from '../domain/skill-catalog';
	import { matchesVolunteerSearch, volunteerSearchFields } from '../domain/volunteer-search';
	import { matchesAccountFilter, volunteerAccessStatus } from '../domain/volunteer-access-status';
	import type { PersonnelType, Volunteer, VolunteerSource } from '../domain/volunteer.schema';
	import type { ShiftAssignment, ShiftAssignmentStatus } from '../domain/shift-assignment.schema';

	const shelterCode = $derived(shelterStore.selectedShelterCode ?? getShelterCode());
	const shelterQuery = useShelter(() => shelterCode);
	// The shelter's type is a master-data code (e.g. `college_university`); show its label, and
	// nothing rather than the raw code while the list loads or when the code is gone (#1571).
	const shelterTypeQuery = useMasterData(() => 'shelter_type');
	const shelterTypeLabel = $derived.by(() => {
		const code = shelterQuery.data?.shelter_type;
		const item = code ? shelterTypeQuery.data?.items.find((i) => i.code === code) : undefined;
		return item ? formatMasterLabel(item, 'th') : undefined;
	});

	// The shelter's volunteer accounts with their roles here (#1044): SA / SM / coordinator, the
	// same people who see the grant button (the server 403s anyone else).
	const canReadAccounts = $derived(
		canAccessVolunteerBackoffice(authStore.user?.roles ?? [], shelterCode)
	);
	const accountsQuery = useShelterVolunteerAccounts(
		() => shelterCode,
		() => canReadAccounts
	);
	const accounts = $derived(canReadAccounts ? accountsQuery.data : undefined);

	const volunteersQuery = useVolunteers();
	const attendanceQuery = useTodayAttendance();
	const skillCatalog = useSkillOptions();

	const volunteers = $derived(volunteersQuery.data ?? []);
	const attendanceByVolunteer = $derived.by(() => {
		const map = new SvelteMap<string, ShiftAssignment>();
		for (const a of attendanceQuery.data ?? []) {
			// Today's roster can hold >1 row per volunteer; the roster card only
			// has room for one line, so the first assignment found wins.
			if (!map.has(a.volunteer_id)) map.set(a.volunteer_id, a);
		}
		return map;
	});

	let statFilter = $state<PeopleStatFilter>('all');
	let approvalChip = $state<ApprovalChip>('all');
	let search = $state('');
	let skillFilter = $state('');
	let shiftStatusFilter = $state<ShiftAssignmentStatus | ''>('');
	let sourceFilter = $state<VolunteerSource | ''>('');
	let personnelTypeFilter = $state<PersonnelType | ''>('');
	let accountFilter = $state<AccountFilter>('');

	const pendingIdentityCount = $derived(
		volunteers.filter((v) => identityVerificationStatus(v) !== 'verified').length
	);
	const pendingSkillCount = $derived(
		volunteers.filter((v) => hasPendingControlledSkill(v, v.skills, skillCatalog.controlledValues))
			.length
	);
	const pendingCount = $derived(
		volunteers.filter(
			(v) =>
				identityVerificationStatus(v) !== 'verified' ||
				hasPendingControlledSkill(v, v.skills, skillCatalog.controlledValues)
		).length
	);
	const readyCount = $derived(volunteers.length - pendingCount);

	const filteredVolunteers = $derived.by<Volunteer[]>(() => {
		let list = volunteers;

		if (statFilter === 'pending')
			list = list.filter(
				(v) =>
					identityVerificationStatus(v) !== 'verified' ||
					hasPendingControlledSkill(v, v.skills, skillCatalog.controlledValues)
			);
		else if (statFilter === 'ready')
			list = list.filter(
				(v) =>
					identityVerificationStatus(v) === 'verified' &&
					!hasPendingControlledSkill(v, v.skills, skillCatalog.controlledValues)
			);

		if (statFilter === 'pending' && approvalChip === 'skill_cert') {
			list = list.filter((v) =>
				hasPendingControlledSkill(v, v.skills, skillCatalog.controlledValues)
			);
		} else if (statFilter === 'pending' && approvalChip === 'identity') {
			list = list.filter((v) => identityVerificationStatus(v) !== 'verified');
		} else if (statFilter === 'pending' && approvalChip === 'shift') {
			// "รอเข้ากะ" is still not a volunteer verification concern.
			list = [];
		}

		if (search) list = list.filter((v) => matchesVolunteerSearch(volunteerSearchFields(v), search));
		if (skillFilter)
			list = list.filter((v) =>
				v.skills.some((value) => skillMatches(value, skillFilter, skillCatalog.options))
			);
		if (sourceFilter) list = list.filter((v) => v.source === sourceFilter);
		if (personnelTypeFilter) list = list.filter((v) => v.personnel_type === personnelTypeFilter);
		if (accountFilter) {
			list = list.filter((v) =>
				matchesAccountFilter(volunteerAccessStatus(v, accounts), accountFilter)
			);
		}
		if (shiftStatusFilter) {
			list = list.filter((v) => attendanceByVolunteer.get(v._id)?.status === shiftStatusFilter);
		}

		// Whoever staff must check or approve comes first (#1520), closed profiles last; the order
		// is otherwise kept (stable sort).
		const rank = (v: Volunteer) =>
			v.status === 'inactive'
				? 2
				: identityVerificationStatus(v) !== 'verified' ||
					  hasPendingControlledSkill(v, v.skills, skillCatalog.controlledValues)
					? 0
					: 1;
		return [...list].sort((a, b) => rank(a) - rank(b));
	});

	const PAGE_SIZE = 10;
	let currentPage = $state(1);

	$effect(() => {
		void statFilter;
		void approvalChip;
		void search;
		void skillFilter;
		void shiftStatusFilter;
		void sourceFilter;
		void personnelTypeFilter;
		void accountFilter;
		currentPage = 1;
	});

	const totalFiltered = $derived(filteredVolunteers.length);
	const totalPages = $derived(Math.max(1, Math.ceil(totalFiltered / PAGE_SIZE)));
	const safePage = $derived(Math.max(1, Math.min(currentPage, totalPages)));
	const paginatedVolunteers = $derived(
		filteredVolunteers.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)
	);

	// The next shift of each person on this page (#1520), read by `volunteer_id` for these ten
	// only, from shifts starting yesterday on (yesterday: an overnight shift may still be running).
	const { now } = createMinuteClock();
	const sinceIso = $derived(upcomingWindowStart(todayDateString(now)));
	const pageVolunteerIds = $derived(paginatedVolunteers.map((v) => v._id).sort());
	const upcomingQuery = useShiftAssignmentsWhere(
		() => ({ volunteerIds: pageVolunteerIds, dutyWindowStart: sinceIso }),
		() => pageVolunteerIds.length > 0
	);
	function upcomingFor(volunteerId: string) {
		if (!upcomingQuery.data) return { next: undefined, more: 0 };
		return upcomingShifts(upcomingQuery.data, volunteerId, now.getTime());
	}

	let walkInDialogOpen = $state(false);

	const cardSkeletonKeys = [0, 1, 2, 3];
</script>

<div class="space-y-4">
	<!-- Same shape as a job's applicants list (#1520): title and action, tabs, then one toolbar
		that stays put whichever tab is open. -->
	<div class="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-xs">
		<div class="flex flex-wrap items-center justify-between gap-3">
			<h2 class="inline-flex items-center gap-2 text-base font-bold text-foreground">
				<span
					class="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"
				>
					<UsersRound class="h-4.5 w-4.5" />
				</span>
				รายชื่อและการอนุมัติ
			</h2>
			<Button
				class="gap-1.5 bg-primary-dark text-white hover:bg-primary-dark/90"
				onclick={() => (walkInDialogOpen = true)}
			>
				<Zap class="h-4 w-4" />
				ลงทะเบียนอาสาหน้างาน
			</Button>
		</div>

		{#if volunteersQuery.isPending}
			<Skeleton class="h-11 w-full rounded-xl" />
		{:else}
			<VolunteerStatPills
				total={volunteers.length}
				pending={pendingCount}
				ready={readyCount}
				bind:selected={statFilter}
			/>
		{/if}

		<VolunteerFilterBar
			bind:search
			bind:skill={skillFilter}
			bind:shiftStatus={shiftStatusFilter}
			bind:source={sourceFilter}
			bind:personnelType={personnelTypeFilter}
			bind:account={accountFilter}
		>
			{#snippet leading()}
				{#if statFilter === 'pending'}
					<VolunteerApprovalChips
						countAll={pendingCount}
						countIdentity={pendingIdentityCount}
						countSkillCert={pendingSkillCount}
						bind:selected={approvalChip}
					/>
				{/if}
			{/snippet}
		</VolunteerFilterBar>
	</div>

	{#if volunteersQuery.isPending}
		<div class="space-y-3">
			{#each cardSkeletonKeys as key (key)}
				<Skeleton class="h-36 rounded-2xl" />
			{/each}
		</div>
	{:else if volunteersQuery.isError}
		<p
			class="rounded-xl border border-destructive/20 bg-destructive/5 p-4 text-sm text-destructive"
		>
			โหลดรายชื่ออาสาสมัครไม่สำเร็จ: {volunteersQuery.error instanceof Error
				? volunteersQuery.error.message
				: 'เกิดข้อผิดพลาด'}
		</p>
	{:else if accountFilter && canReadAccounts && !accounts}
		<!-- Without the accounts the filter would answer wrongly, so say why there is no list. -->
		{#if accountsQuery.isError}
			<div
				role="alert"
				class="flex flex-col items-start gap-3 rounded-xl border border-destructive/20 bg-destructive/5 p-4 text-sm text-destructive"
			>
				<p>โหลดข้อมูลบัญชีไม่สำเร็จ จึงยังกรองตามบัญชีไม่ได้</p>
				<Button variant="outline" size="sm" onclick={() => accountsQuery.refetch()}>
					ลองอีกครั้ง
				</Button>
			</div>
		{:else}
			<p
				role="status"
				class="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground"
			>
				กำลังโหลดข้อมูลบัญชี…
			</p>
		{/if}
	{:else if filteredVolunteers.length === 0}
		<div
			class="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border py-16 text-center text-muted-foreground"
		>
			<Inbox class="h-8 w-8" />
			<p class="text-sm font-medium">
				{volunteers.length === 0
					? 'ยังไม่มีอาสาสมัครในศูนย์นี้'
					: 'ไม่มีรายชื่อที่ตรงกับตัวกรองที่เลือก'}
			</p>
		</div>
	{:else}
		<div class="overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
			<Table.Root>
				<Table.Header class="bg-muted/30">
					<Table.Row class="hover:bg-transparent">
						<Table.Head class="w-[27%] p-4 text-sm font-bold whitespace-normal text-foreground/70">
							รายละเอียด
						</Table.Head>
						<Table.Head class="w-[16%] p-4 text-sm font-bold whitespace-normal text-foreground/70">
							ทักษะ
						</Table.Head>
						<Table.Head class="w-[17%] p-4 text-sm font-bold whitespace-normal text-foreground/70">
							ศูนย์ที่อยู่
						</Table.Head>
						<Table.Head class="w-[22%] p-4 text-sm font-bold whitespace-normal text-foreground/70">
							สถานะบัญชี
						</Table.Head>
						<Table.Head class="w-[18%] p-4 text-sm font-bold whitespace-normal text-foreground/70">
							จัดการ
						</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each paginatedVolunteers as volunteer (volunteer._id)}
						<VolunteerCard
							{volunteer}
							skillOptions={skillCatalog.options}
							shelterName={shelterQuery.data?.name}
							shelterType={shelterTypeLabel}
							todayAssignment={attendanceByVolunteer.get(volunteer._id)}
							nextShift={upcomingFor(volunteer._id).next}
							moreShifts={upcomingFor(volunteer._id).more}
							accessStatus={volunteerAccessStatus(volunteer, accounts)}
						/>
					{/each}
				</Table.Body>
			</Table.Root>

			{#if totalPages > 1}
				<div
					class="flex flex-col items-center justify-between gap-3 border-t border-border p-4 sm:flex-row"
				>
					<p class="text-xs text-muted-foreground">
						แสดงคนที่ {(safePage - 1) * PAGE_SIZE + 1} - {Math.min(
							safePage * PAGE_SIZE,
							totalFiltered
						)} จากทั้งหมด {totalFiltered} คน
					</p>
					<PaginationControls bind:page={currentPage} count={totalFiltered} perPage={PAGE_SIZE} />
				</div>
			{/if}
		</div>
	{/if}
</div>

<WalkInRegistrationDialog bind:open={walkInDialogOpen} />
