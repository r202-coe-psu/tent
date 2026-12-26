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
	 * The list is paged in CouchDB (CR-281 part E): `usePeoplePage` reads the ids and the ten people
	 * on screen, never the whole roster, and every tab and chip number comes from one count request.
	 */
	import Inbox from '@lucide/svelte/icons/inbox';
	import UsersRound from '@lucide/svelte/icons/users-round';
	import Zap from '@lucide/svelte/icons/zap';
	import { SvelteMap } from 'svelte/reactivity';
	import { toast } from 'svelte-sonner';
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
		useTodayAttendance,
		useShiftAssignmentsWhere,
		useSkillOptions,
		todayDateString
	} from '../application/queries';
	import {
		PEOPLE_PAGE_SIZE,
		usePeoplePage,
		type PeopleIdFilter
	} from '../application/people-queries.svelte';
	import { upcomingShifts, upcomingWindowStart } from '../domain/shift-readiness';
	import { createMinuteClock } from './minute-clock.svelte';
	import { cleanSearchText, type PeopleGroup } from '../domain/volunteer-people';
	import { volunteerAccessStatus } from '../domain/volunteer-access-status';
	import type { PersonnelType, VolunteerSource } from '../domain/volunteer.schema';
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

	const attendanceQuery = useTodayAttendance();
	const skillCatalog = useSkillOptions();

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

	// Every pause in typing is one search in CouchDB; clearing the box answers at once.
	const SEARCH_DELAY_MS = 300;
	let searchText = $state('');
	$effect(() => {
		const typed = cleanSearchText(search);
		const timer = setTimeout(() => (searchText = typed), typed ? SEARCH_DELAY_MS : 0);
		return () => clearTimeout(timer);
	});

	const group = $derived.by<PeopleGroup>(() => {
		if (statFilter !== 'pending') return statFilter;
		if (approvalChip === 'identity') return 'pending:identity';
		if (approvalChip === 'skill_cert') return 'pending:skill';
		return 'pending';
	});

	// Legacy profiles hold the skill's label instead of its code.
	const skillValues = $derived.by(() => {
		if (!skillFilter) return [];
		const option = skillCatalog.options.find((o) => o.code === skillFilter);
		return option ? [option.code, option.label] : [skillFilter];
	});

	const accountIds = $derived(accounts && new Set(accounts.map((account) => account.volunteer_id)));
	const accountIdFilter = $derived<PeopleIdFilter>({
		keep: accountIds && ((id) => accountIds.has(id) === (accountFilter === 'has_account')),
		error: canReadAccounts ? accountsQuery.error : new Error('ไม่มีสิทธิ์ดูบัญชีผู้ใช้ของอาสา')
	});
	const shiftIdFilter = $derived<PeopleIdFilter>({
		keep: attendanceQuery.data
			? (id) => attendanceByVolunteer.get(id)?.status === shiftStatusFilter
			: undefined,
		error: attendanceQuery.error
	});
	const idFilters = $derived([
		...(accountFilter ? [accountIdFilter] : []),
		...(shiftStatusFilter ? [shiftIdFilter] : [])
	]);

	// The page belongs to one shelter, tab and set of filters: change any and it is page 1 again.
	const scope = $derived(
		JSON.stringify([
			shelterCode,
			group,
			searchText,
			skillFilter,
			shiftStatusFilter,
			sourceFilter,
			personnelTypeFilter,
			accountFilter
		])
	);
	let picked = $state({ scope: '', page: 1 });

	const people = usePeoplePage(() => ({
		group,
		docFilter: {
			search: searchText,
			skillValues,
			source: sourceFilter,
			personnelType: personnelTypeFilter
		},
		idFilters,
		page: picked.scope === scope ? picked.page : 1,
		scope
	}));

	const total = $derived(people.total ?? 0);
	const firstOnPage = $derived((people.page - 1) * PEOPLE_PAGE_SIZE + 1);
	const lastOnPage = $derived(Math.min(people.page * PEOPLE_PAGE_SIZE, total));

	// Not state: it only remembers which failure was already toasted.
	let toastedError: unknown = null;
	$effect(() => {
		const { error } = people;
		if (error && error !== toastedError) toast.error(`โหลดรายชื่ออาสาไม่สำเร็จ: ${error.message}`);
		toastedError = error;
	});

	function retry() {
		people.refetch();
		if (accountFilter && accountsQuery.isError) void accountsQuery.refetch();
		if (shiftStatusFilter && attendanceQuery.isError) void attendanceQuery.refetch();
	}

	// The next shift of each person on this page (#1520), read by `volunteer_id` for these ten
	// only, from shifts starting yesterday on (yesterday: an overnight shift may still be running).
	const { now } = createMinuteClock();
	const sinceIso = $derived(upcomingWindowStart(todayDateString(now)));
	const pageVolunteerIds = $derived((people.rows ?? []).map((v) => v._id).sort());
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

		{#if people.countsPending}
			<Skeleton class="h-11 w-full rounded-xl" />
		{:else}
			<VolunteerStatPills
				total={people.counts?.all ?? null}
				pending={people.counts?.pending ?? null}
				ready={people.counts?.ready ?? null}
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
						countAll={people.counts?.pending ?? null}
						countIdentity={people.counts?.['pending:identity'] ?? null}
						countSkillCert={people.counts?.['pending:skill'] ?? null}
						bind:selected={approvalChip}
					/>
				{/if}
			{/snippet}
		</VolunteerFilterBar>
	</div>

	{#if people.truncated}
		<p
			class="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800"
			data-testid="people-truncated"
		>
			ผลไม่ครบ: อ่านรายชื่อได้สูงสุด {people.cap.toLocaleString('th-TH')} คน กรุณาเพิ่มตัวกรองหรือพิมพ์คำค้นให้เจาะจงขึ้น
		</p>
	{/if}

	{#if people.error}
		<div
			role="alert"
			class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/20 bg-destructive/5 p-4 text-sm text-destructive"
		>
			<p>โหลดรายชื่ออาสาสมัครไม่สำเร็จ: {people.error.message}</p>
			<Button size="sm" variant="outline" onclick={retry}>ลองอีกครั้ง</Button>
		</div>
	{:else if !people.rows || people.total === undefined}
		<div class="space-y-3" aria-busy="true" data-testid="people-loading">
			{#if people.readCount > 0}
				<p class="text-sm text-muted-foreground" role="status">
					อ่านแล้ว {people.readCount.toLocaleString('th-TH')} รายการ…
				</p>
			{/if}
			{#each cardSkeletonKeys as key (key)}
				<Skeleton class="h-36 rounded-2xl" />
			{/each}
		</div>
	{:else if total === 0}
		<div
			class="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border py-16 text-center text-muted-foreground"
		>
			<Inbox class="h-8 w-8" />
			<p class="text-sm font-medium">
				{people.counts?.all === 0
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
					{#each people.rows as volunteer (volunteer._id)}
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

			{#if people.unreadable > 0}
				<p class="border-t border-border p-4 text-xs text-amber-800">
					มี {people.unreadable} คนในหน้านี้ที่ข้อมูลไม่สมบูรณ์หรือเพิ่งถูกลบ จึงไม่แสดง
				</p>
			{/if}
			{#if total > PEOPLE_PAGE_SIZE}
				<div
					class="flex flex-col items-center justify-between gap-3 border-t border-border p-4 sm:flex-row"
				>
					<p class="text-xs text-muted-foreground">
						แสดงคนที่ {firstOnPage} - {lastOnPage} จากทั้งหมด {total} คน
					</p>
					<PaginationControls
						bind:page={() => people.page, (page) => (picked = { scope, page })}
						count={total}
						perPage={PEOPLE_PAGE_SIZE}
					/>
				</div>
			{/if}
		</div>
	{/if}
</div>

<WalkInRegistrationDialog bind:open={walkInDialogOpen} />
