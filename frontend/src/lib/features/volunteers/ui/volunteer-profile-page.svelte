<script lang="ts">
	/**
	 * `/back-office/volunteers/profile/[id]` — one volunteer, laid out like the evacuee profile
	 * (#1743): a head card with the two main buttons ("จัดการข้อมูล"/"ตรวจสอบ" and "การดำเนินการ"),
	 * then the topics. On a wide screen (>=641px) they are folder tabs over a tinted panel; on a
	 * phone they are a list, and a topic opens in place of it. The open topic is `?section=`, so
	 * the phone's back gesture returns to the list.
	 *
	 * Data is the existing `volunteer` / `shift_assignment` / `job_application` documents only.
	 * Every query has its own loading and error state: a row shows a skeleton until its own data
	 * is in, and "not found" is only said once the profile query has settled with nothing.
	 */
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Award from '@lucide/svelte/icons/award';
	import CalendarClock from '@lucide/svelte/icons/calendar-clock';
	import Check from '@lucide/svelte/icons/check';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import FileText from '@lucide/svelte/icons/file-text';
	import History from '@lucide/svelte/icons/history';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import Pencil from '@lucide/svelte/icons/pencil';
	import SearchCheck from '@lucide/svelte/icons/search-check';
	import UserRound from '@lucide/svelte/icons/user-round';
	import type { Component } from 'svelte';
	import BackLink from '$lib/components/back-link.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Skeleton } from '$lib/components/ui/skeleton/index.js';
	import { canAccessVolunteerBackoffice } from '$lib/auth/roles';
	import { getShelterCode } from '$lib/db/shelter';
	import {
		PROFILE_CHIP_CLASS,
		PROFILE_CHIP_TONE,
		PROFILE_TAB_STYLE,
		profilePanelStyle
	} from '$lib/features/people';
	import { useShelter } from '$lib/features/shelters';
	import { authStore } from '$lib/stores/auth.svelte';
	import { shelterStore } from '$lib/stores/shelter.svelte';
	import {
		todayDateString,
		useJobApplications,
		useJobs,
		useShelterVolunteerAccounts,
		useShiftAssignments,
		useSkillOptions,
		useVolunteer
	} from '../application/queries';
	import { identityVerificationStatus } from '../domain/verification';
	import { volunteerAccessStatus } from '../domain/volunteer-access-status';
	import {
		parseProfileSection,
		pendingControlledSkills,
		summarizeAccess,
		summarizeApplications,
		summarizeCheckIns,
		summarizeGeneral,
		summarizeShifts,
		summarizeSkills,
		type LoadState,
		type ProfileSectionKey,
		type SectionSummary
	} from '../domain/volunteer-profile-summary';
	import VolunteerManageDialog from './volunteer-manage-dialog.svelte';
	import VolunteerProfileActionsDialog from './volunteer-profile-actions-dialog.svelte';
	import VolunteerProfileMenuRow from './volunteer-profile-menu-row.svelte';
	import VolunteerProfileSectionContent from './volunteer-profile-section-content.svelte';
	import VolunteerProfileTabNav from './volunteer-profile-tab-nav.svelte';
	import VolunteerQualificationDialog from './volunteer-qualification-dialog.svelte';

	let { volunteerId }: { volunteerId: string } = $props();

	// The filters below are plain objects (not getters), so the route renders this page inside
	// `{#key volunteerId}`: moving to another profile mounts a fresh page and refetches.
	const volunteerQuery = useVolunteer(() => volunteerId);
	// svelte-ignore state_referenced_locally
	const assignmentsQuery = useShiftAssignments({ volunteerId });
	// svelte-ignore state_referenced_locally
	const applicationsQuery = useJobApplications({ volunteerId });
	const jobsQuery = useJobs();
	const skillCatalog = useSkillOptions();

	const today = todayDateString();
	const volunteer = $derived(volunteerQuery.data ?? null);
	const shelterCode = $derived(
		volunteer?.shelter_code ?? shelterStore.selectedShelterCode ?? getShelterCode()
	);
	const shelterQuery = useShelter(() => shelterCode);
	const shelterName = $derived(shelterQuery.data?.name ?? '—');
	const shelterLine = $derived.by(() => {
		const shelter = shelterQuery.data;
		if (!shelter?.name) return '—';
		return shelter.shelter_type ? `${shelter.name} (${shelter.shelter_type})` : shelter.name;
	});

	// Same gate as the people tab: only SA / SM / coordinator may read the shelter's accounts.
	const canReadAccounts = $derived(
		canAccessVolunteerBackoffice(authStore.user?.roles ?? [], shelterCode)
	);
	const accountsQuery = useShelterVolunteerAccounts(
		() => shelterCode,
		() => canReadAccounts
	);
	const accessLoading = $derived(canReadAccounts && accountsQuery.isPending);
	const accessStatus = $derived(
		volunteer
			? volunteerAccessStatus(volunteer, canReadAccounts ? accountsQuery.data : undefined)
			: ({ kind: 'none' } as const)
	);

	function errorText(error: unknown): string {
		return error instanceof Error ? error.message : 'เกิดข้อผิดพลาด';
	}

	function toLoadState<T>(query: {
		isPending: boolean;
		isError: boolean;
		error: unknown;
		data: T | undefined;
		refetch: () => unknown;
	}): LoadState<T> {
		if (query.isError) {
			return {
				kind: 'error',
				message: errorText(query.error),
				retry: () => void query.refetch()
			};
		}
		if (query.isPending || query.data === undefined) return { kind: 'loading' };
		return { kind: 'ready', data: query.data };
	}

	const assignments = $derived(toLoadState(assignmentsQuery));
	const applications = $derived(toLoadState(applicationsQuery));
	const skillOptions = $derived<LoadState<typeof skillCatalog.options>>(
		skillCatalog.isPending ? { kind: 'loading' } : { kind: 'ready', data: skillCatalog.options }
	);
	// Job titles only decorate rows: a failed jobs query falls back to a generic label.
	const jobTitles = $derived(new Map((jobsQuery.data ?? []).map((job) => [job._id, job.title])));

	const needsReview = $derived.by(() => {
		if (!volunteer) return false;
		if (identityVerificationStatus(volunteer) !== 'verified') return true;
		return (
			skillOptions.kind === 'ready' &&
			pendingControlledSkills(volunteer, skillOptions.data).length > 0
		);
	});
	const todayShift = $derived.by(() => {
		if (assignments.kind !== 'ready') return null;
		return (
			assignments.data.find(
				(a) => a.date === today && (a.status === 'assigned' || a.status === 'checked_in')
			)?.shift ?? null
		);
	});

	// --- topic rows -------------------------------------------------------------------------

	type RowState =
		| { kind: 'loading' }
		| { kind: 'error' }
		| { kind: 'ready'; subtitle: string; badge: SectionSummary['badge'] };

	function ready(summary: SectionSummary): RowState {
		return { kind: 'ready', ...summary };
	}

	function fromLoad<T>(load: LoadState<T>, summarize: (data: T) => SectionSummary): RowState {
		if (load.kind === 'ready') return ready(summarize(load.data));
		return { kind: load.kind };
	}

	type TabStyleKey = keyof typeof PROFILE_TAB_STYLE;

	const rows = $derived.by<
		{
			key: ProfileSectionKey;
			title: string;
			/** Shorter label for a narrow tab bar. */
			short: string;
			desc: string;
			icon: Component<{ class?: string }>;
			style: TabStyleKey;
			state: RowState;
		}[]
	>(() => {
		const v = volunteer;
		if (!v) return [];
		return [
			{
				key: 'general',
				title: 'ข้อมูลทั่วไป',
				short: 'ทั่วไป',
				desc: 'ชื่อ ข้อมูลติดต่อ และสังกัดของอาสาสมัคร',
				icon: UserRound,
				style: 'general',
				state: ready(summarizeGeneral(v))
			},
			{
				key: 'skills',
				title: 'ทักษะและใบรับรอง',
				short: 'ทักษะ',
				desc: 'ทักษะที่ระบุและผลการตรวจสอบใบรับรอง',
				icon: Award,
				style: 'health',
				state: fromLoad(skillOptions, (options) => summarizeSkills(v, options))
			},
			{
				key: 'shifts',
				title: 'กะงาน',
				short: 'กะงาน',
				desc: 'กะที่ได้รับมอบหมาย เรียงจากกะที่ใกล้ที่สุด',
				icon: CalendarClock,
				style: 'family',
				state: fromLoad(assignments, (data) => summarizeShifts(data, today))
			},
			{
				key: 'applications',
				title: 'การสมัครงาน',
				short: 'สมัครงาน',
				desc: 'งานที่เคยสมัครและสถานะการพิจารณา',
				icon: FileText,
				style: 'food',
				state: fromLoad(applications, summarizeApplications)
			},
			{
				key: 'checkins',
				title: 'ประวัติเช็คอิน',
				short: 'เช็คอิน',
				desc: 'เวลาเข้าและออกงานที่ผ่านมา',
				icon: History,
				style: 'incidents',
				state: fromLoad(assignments, summarizeCheckIns)
			},
			{
				key: 'access',
				title: 'สิทธิ์ใช้งานระบบ',
				short: 'สิทธิ์',
				desc: 'สถานะสิทธิ์เข้าใช้ระบบของอาสาสมัครในศูนย์นี้',
				icon: KeyRound,
				style: 'consent',
				state: accessLoading
					? { kind: 'loading' }
					: canReadAccounts && accountsQuery.isError
						? { kind: 'error' }
						: ready(summarizeAccess(accessStatus))
			}
		];
	});

	// --- topic panel, driven by ?section= ----------------------------------------------------

	const section = $derived(parseProfileSection(page.url.searchParams.get('section')));
	// On a wide screen a topic is always open (the first by default); on a phone none is.
	const activeKey = $derived<ProfileSectionKey>(section ?? 'general');
	const activeRow = $derived(rows.find((r) => r.key === activeKey) ?? null);

	// True once the panel was opened from this page, so closing can step back in history instead of
	// stacking a new entry (the phone's back gesture then behaves the same as the close button).
	let openedFromList = false;
	afterNavigate(() => {
		if (!parseProfileSection(page.url.searchParams.get('section'))) openedFromList = false;
	});

	function closeSection() {
		if (openedFromList) {
			openedFromList = false;
			history.back();
			return;
		}
		void goto(resolve(`/back-office/volunteers/profile/${encodeURIComponent(volunteerId)}`), {
			replaceState: true,
			noScroll: true,
			keepFocus: true
		});
	}

	// --- dialogs -----------------------------------------------------------------------------

	let manageOpen = $state(false);
	let qualificationOpen = $state(false);
	let qualificationFocusSkill = $state<string | null>(null);
	let actionsOpen = $state(false);

	/** A folder tab was picked: swap in place, no history entry (the list rows push one instead). */
	function selectTab(key: ProfileSectionKey) {
		void goto(
			`${resolve(`/back-office/volunteers/profile/${encodeURIComponent(volunteerId)}`)}?section=${key}`,
			{ replaceState: true, noScroll: true, keepFocus: true }
		);
	}

	function openManage() {
		closeSectionIfOpen();
		manageOpen = true;
	}

	function openQualification(skillCode?: string) {
		closeSectionIfOpen();
		manageOpen = false;
		qualificationFocusSkill = skillCode ?? null;
		qualificationOpen = true;
	}

	// The edit/review dialogs open from a topic; on a phone that topic closes first so the dialog
	// is not stacked on top of it.
	function closeSectionIfOpen() {
		if (section && !window.matchMedia?.('(min-width: 641px)').matches) closeSection();
	}

	const initial = $derived(volunteer?.first_name.trim().charAt(0) || '?');
	const fullName = $derived(
		volunteer ? `${volunteer.first_name} ${volunteer.last_name}`.trim() : ''
	);
	const identityVerified = $derived(
		volunteer ? identityVerificationStatus(volunteer) === 'verified' : false
	);
</script>

<div class="@container mx-auto w-full max-w-6xl space-y-3 min-[641px]:space-y-4">
	<div class="space-y-1">
		<BackLink
			href={`${resolve('/back-office/volunteers')}?tab=people`}
			label="รายชื่ออาสาสมัคร"
			class="-ml-3"
		/>
		<h1 class="text-3xl font-extrabold tracking-tight text-[#0A2647]">อาสาสมัคร</h1>
	</div>

	{#if volunteerQuery.isPending}
		<div class="space-y-3" role="status" aria-label="กำลังโหลดโปรไฟล์อาสาสมัคร">
			<Skeleton class="h-44 rounded-xl" />
			<Skeleton class="h-80 rounded-xl" />
		</div>
	{:else if volunteerQuery.isError}
		<div
			role="alert"
			class="space-y-3 rounded-xl border border-destructive/20 bg-destructive/5 p-4 text-sm text-destructive"
		>
			<p>โหลดโปรไฟล์อาสาสมัครไม่สำเร็จ: {errorText(volunteerQuery.error)}</p>
			<Button variant="outline" class="min-h-11" onclick={() => void volunteerQuery.refetch()}>
				ลองอีกครั้ง
			</Button>
		</div>
	{:else if !volunteer}
		<div
			class="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border p-10 text-center text-muted-foreground"
		>
			<p class="font-medium">ไม่พบอาสาสมัครคนนี้ในศูนย์ที่เลือก</p>
			<Button
				variant="outline"
				class="min-h-11"
				href={`${resolve('/back-office/volunteers')}?tab=people`}
			>
				กลับไปรายชื่ออาสาสมัคร
			</Button>
		</div>
	{:else}
		<!-- Head card + the two main buttons (same layout as the evacuee mobile profile) -->
		<section
			class="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white"
			aria-label="ข้อมูลอาสาสมัคร"
		>
			<div class="flex items-start gap-3 p-3.5">
				<div
					class="grid size-[52px] shrink-0 place-items-center rounded-xl text-xl font-bold"
					style="background:#E0F2FE;color:#0369A1"
					aria-hidden="true"
				>
					{initial}
				</div>
				<div class="min-w-0 flex-1 space-y-0.5">
					<h2 class="text-lg leading-snug font-bold break-words text-[#0F172A]">{fullName}</h2>
					<p class="text-sm text-[#64748B] tabular-nums">
						{[volunteer.volunteer_code, volunteer.phone].filter(Boolean).join(' · ')}
					</p>
					<p class="line-clamp-2 text-sm text-[#64748B]">{shelterName}</p>
					<div class="flex flex-wrap items-center gap-1.5 pt-1">
						{#if identityVerified}
							<span class={PROFILE_CHIP_CLASS} style={PROFILE_CHIP_TONE.green}>
								<Check class="size-3 stroke-[2.6]" />
								ยืนยันตัวตนแล้ว
							</span>
						{:else}
							<span class={PROFILE_CHIP_CLASS} style={PROFILE_CHIP_TONE.amber}>รอยืนยันตัวตน</span>
						{/if}
						{#if volunteer.status === 'inactive'}
							<span class={PROFILE_CHIP_CLASS} style={PROFILE_CHIP_TONE.red}>ปิดใช้งาน</span>
						{:else if volunteer.checked_in}
							<span class={PROFILE_CHIP_CLASS} style={PROFILE_CHIP_TONE.green}>
								ปฏิบัติหน้าที่อยู่
							</span>
						{:else}
							<span class={PROFILE_CHIP_CLASS} style={PROFILE_CHIP_TONE.slate}>
								{volunteer.personnel_type === 'staff' ? 'เจ้าหน้าที่ประจำ' : 'อาสาสมัคร'}
							</span>
						{/if}
					</div>
				</div>
			</div>
			<div class="grid grid-cols-2 divide-x divide-[#E2E8F0] border-t border-[#E2E8F0]">
				{#if needsReview}
					<button
						type="button"
						class="flex min-h-11 cursor-pointer items-center justify-center gap-2 text-sm font-semibold text-amber-800 hover:bg-amber-50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
						onclick={() => openQualification()}
					>
						<SearchCheck class="size-4" />
						ตรวจสอบและอนุมัติ
					</button>
				{:else}
					<button
						type="button"
						class="flex min-h-11 cursor-pointer items-center justify-center gap-2 text-sm font-semibold text-[#0A2647] hover:bg-[#F8FAFC] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
						onclick={openManage}
					>
						<Pencil class="size-4" />
						จัดการข้อมูล
					</button>
				{/if}
				<button
					type="button"
					class="flex min-h-11 cursor-pointer items-center justify-center gap-2 text-sm font-semibold text-[#0A2647] hover:bg-[#F8FAFC] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
					onclick={() => (actionsOpen = true)}
				>
					<Ellipsis class="size-4" />
					การดำเนินการ
				</button>
			</div>
		</section>

		<div class="min-w-0">
			<VolunteerProfileTabNav
				tabs={rows.map((r) => ({
					key: r.key,
					label: r.title,
					short: r.short,
					icon: r.icon,
					style: r.style
				}))}
				active={activeKey}
				onSelect={selectTab}
			/>

			<!-- Phone: one bordered group of rows, like the evacuee mobile menu (hidden once a topic is open) -->
			{#if !section}
				<nav
					aria-label="หัวข้อโปรไฟล์อาสาสมัคร"
					class="divide-y divide-[#E2E8F0] overflow-hidden rounded-xl border border-[#E2E8F0] bg-white min-[641px]:hidden"
				>
					{#each rows as row (row.key)}
						<VolunteerProfileMenuRow
							{volunteerId}
							section={row.key}
							icon={row.icon}
							tileColor={PROFILE_TAB_STYLE[row.style].c}
							title={row.title}
							state={row.state}
							onnavigate={() => (openedFromList = true)}
						/>
					{/each}
				</nav>
			{/if}

			{#if activeRow}
				<div
					role="tabpanel"
					id="volunteer-profile-panel-{activeRow.key}"
					aria-labelledby="volunteer-profile-tab-{activeRow.key}"
					style={profilePanelStyle(activeRow.style)}
					class="mt-3 flex min-w-0 flex-col gap-3 rounded-2xl p-3 min-[641px]:mt-0 min-[641px]:gap-5 min-[641px]:rounded-t-none min-[641px]:p-5 {section
						? ''
						: 'max-[640px]:hidden'}"
				>
					<button
						type="button"
						onclick={closeSection}
						class="inline-flex min-h-11 cursor-pointer items-center gap-1 self-start rounded-md pr-3 text-sm font-semibold text-slate-700 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none min-[641px]:hidden"
					>
						<ChevronLeft class="size-4" />
						กลับไปหัวข้อทั้งหมด
					</button>
					<header
						class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E2E8F0] bg-white px-4 py-4 min-[641px]:px-5"
					>
						<div class="min-w-0 flex-[1_1_20rem]">
							<h2 class="text-xl font-bold break-words text-[#0F172A]">{activeRow.title}</h2>
							<p class="mt-0.5 text-sm break-words text-[#64748B]">{activeRow.desc}</p>
						</div>
						{#if activeRow.state.kind === 'ready'}
							<span class="text-sm text-[#64748B] tabular-nums">{activeRow.state.subtitle}</span>
						{/if}
					</header>
					<VolunteerProfileSectionContent
						section={activeRow.key}
						{volunteer}
						{shelterLine}
						{today}
						{skillOptions}
						{assignments}
						{applications}
						{jobTitles}
						{accessStatus}
						{accessLoading}
						onEdit={openManage}
						onReview={() => openQualification()}
					/>
				</div>
			{/if}
		</div>

		<VolunteerProfileActionsDialog
			bind:open={actionsOpen}
			{volunteer}
			{shelterLine}
			{accessStatus}
		/>
		<VolunteerManageDialog
			bind:open={manageOpen}
			{volunteer}
			{shelterLine}
			{todayShift}
			onOpenQualificationAudit={openQualification}
		/>
		<VolunteerQualificationDialog
			bind:open={qualificationOpen}
			{volunteer}
			{shelterLine}
			focusSkillCode={qualificationFocusSkill}
		/>
	{/if}
</div>
