<script lang="ts">
	/**
	 * `/back-office/volunteers/profile/[id]` — one volunteer, laid out like the evacuee profile
	 * (#1743): a white header band, then the topics. On a wide screen (>=641px) they are folder
	 * tabs over a tinted panel; on a phone they are a menu, and an open topic replaces it with its
	 * panel and a "กลับไปเมนู" button. The open topic is `?section=`, so the phone's back gesture
	 * returns to the menu.
	 *
	 * Every query has its own loading and error state: a row shows a skeleton until its own data
	 * is in, and "not found" is only said once the profile query has settled with nothing.
	 */
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import BriefcaseBusiness from '@lucide/svelte/icons/briefcase-business';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import History from '@lucide/svelte/icons/history';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import UserRound from '@lucide/svelte/icons/user-round';
	import Utensils from '@lucide/svelte/icons/utensils';
	import type { Component, Snippet } from 'svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Skeleton } from '$lib/components/ui/skeleton/index.js';
	import { canAccessVolunteerBackoffice } from '$lib/auth/roles';
	import { getShelterCode } from '$lib/db/shelter';
	import { PROFILE_TAB_STYLE, profilePanelStyle } from '$lib/features/people';
	import { useShelter } from '$lib/features/shelters';
	import { authStore } from '$lib/stores/auth.svelte';
	import { shelterStore } from '$lib/stores/shelter.svelte';
	import { formatThaiMediumDate, formatThaiTime } from '$lib/utils/date';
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
		summarizeGeneral,
		summarizeWork,
		visibleProfileSections,
		type LoadState,
		type ProfileSectionKey,
		type SectionSummary
	} from '../domain/volunteer-profile-summary';
	import type { Volunteer } from '../domain/volunteer.schema';
	import VolunteerProfileActionsDialog from './volunteer-profile-actions-dialog.svelte';
	import VolunteerProfileAssignDialog from './volunteer-profile-assign-dialog.svelte';
	import VolunteerProfileCheckoutDialog from './volunteer-profile-checkout-dialog.svelte';
	import VolunteerProfileEditDialog from './volunteer-profile-edit-dialog.svelte';
	import VolunteerProfileHeader from './volunteer-profile-header.svelte';
	import VolunteerProfileMenuRow from './volunteer-profile-menu-row.svelte';
	import VolunteerProfileSectionContent from './volunteer-profile-section-content.svelte';
	import VolunteerProfileSkillsDialog from './volunteer-profile-skills-dialog.svelte';
	import VolunteerProfileTabNav from './volunteer-profile-tab-nav.svelte';
	import VolunteerQualificationDialog from './volunteer-qualification-dialog.svelte';

	let {
		volunteerId,
		foodPanel
	}: {
		volunteerId: string;
		/** Meal history of the person; composed by the route. */
		foodPanel?: Snippet<[{ volunteer: Volunteer }]>;
	} = $props();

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
	const skillOptions = $derived(
		toLoadState<typeof skillCatalog.options>({
			isPending: skillCatalog.isPending,
			isError: skillCatalog.isError,
			error: skillCatalog.error,
			data: skillCatalog.isPending ? undefined : skillCatalog.options,
			refetch: skillCatalog.refetch
		})
	);
	/** Set when the accounts were asked for and did not come: access is unknown, not absent. */
	const accountsError = $derived(
		canReadAccounts && accountsQuery.isError
			? { message: errorText(accountsQuery.error), retry: () => void accountsQuery.refetch() }
			: null
	);
	// The change log is the account's, for whoever may read the accounts (SA / SM / coordinator of
	// the shelter). The tab is there before any account exists; the server decides what they read.
	const visibility = $derived({ canSeeLog: canReadAccounts });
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
	const checkedInShift = $derived(
		assignments.kind === 'ready'
			? (assignments.data.find((a) => a.status === 'checked_in') ?? null)
			: null
	);

	// --- topic rows -------------------------------------------------------------------------

	type RowState =
		{ kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; badge: SectionSummary['badge'] };

	const ready = (summary: SectionSummary): RowState => ({ kind: 'ready', ...summary });
	const PLAIN: RowState = { kind: 'ready', badge: null };

	type TabStyleKey = keyof typeof PROFILE_TAB_STYLE;

	type TopicRow = {
		key: ProfileSectionKey;
		title: string;
		/** Shorter label for a narrow tab bar. */
		short: string;
		desc: string;
		/** What the topic holds, in a few words: the menu row's second line. */
		sub: string;
		/** Extra line of the open topic's header. */
		meta?: string;
		/** Records behind the tab; absent until they are loaded. */
		count?: number;
		icon: Component<{ class?: string }>;
		style: TabStyleKey;
		state: RowState;
	};

	const rows = $derived.by<TopicRow[]>(() => {
		const v = volunteer;
		if (!v) return [];
		const all: TopicRow[] = [
			{
				key: 'general',
				title: 'ข้อมูลทั่วไป',
				short: 'ทั่วไป',
				desc: 'ข้อมูลส่วนบุคคล การยืนยันตัวตน และทักษะ',
				sub: 'ส่วนบุคคล · ยืนยันตัวตน · ทักษะ',
				meta: v.updated_at
					? `แก้ไขล่าสุด ${formatThaiMediumDate(v.updated_at)} · ${formatThaiTime(v.updated_at)}`
					: undefined,
				icon: UserRound,
				style: 'general',
				state:
					skillOptions.kind === 'ready'
						? ready(summarizeGeneral(v, skillOptions.data))
						: { kind: skillOptions.kind }
			},
			{
				key: 'work',
				title: 'ประวัติเข้างาน',
				short: 'เข้างาน',
				desc: 'กะงานที่กำลังปฏิบัติ กำลังจะถึง และที่ผ่านมา',
				sub: 'งานที่สมัคร · กะงาน',
				meta: 'ตัวเลขสรุปนับจากทุกกะที่ตรงตัวกรอง ไม่ใช่เฉพาะหน้าที่แสดง',
				count: assignments.kind === 'ready' ? assignments.data.length : undefined,
				icon: BriefcaseBusiness,
				style: 'family',
				state:
					assignments.kind === 'ready'
						? ready(summarizeWork(assignments.data, today))
						: { kind: assignments.kind }
			},
			{
				key: 'account',
				title: 'บัญชีหลังบ้าน',
				short: 'บัญชีหลังบ้าน',
				desc: 'บัญชีผู้ใช้และสิทธิ์ตำแหน่งในศูนย์นี้',
				sub: 'บัญชี · ตำแหน่งในศูนย์',
				icon: ShieldCheck,
				style: 'incidents',
				state: accessLoading
					? { kind: 'loading' }
					: accountsError
						? { kind: 'error' }
						: ready(summarizeAccess(accessStatus))
			},
			{
				key: 'food',
				title: 'การรับอาหาร',
				short: 'รับอาหาร',
				desc: 'ประวัติการรับอาหาร',
				sub: 'ประวัติการรับอาหาร',
				meta: 'เริ่มที่ 7 วันล่าสุด',
				icon: Utensils,
				style: 'food',
				state: PLAIN
			},
			{
				key: 'log',
				title: 'ประวัติการใช้งาน',
				short: 'ประวัติ',
				desc: 'การเปลี่ยนแปลงบัญชีและสิทธิ์',
				sub: 'การเปลี่ยนแปลงบัญชีและสิทธิ์',
				icon: History,
				style: 'consent',
				state: PLAIN
			}
		];
		const shown = visibleProfileSections(visibility);
		return all.filter((row) => shown.includes(row.key));
	});

	// --- topic panel, driven by ?section= ----------------------------------------------------

	// Re-derived on every navigation; a tap sets it at once, so the topic does not wait for the
	// route guards that run before the URL changes (same as the evacuee profile's tabs).
	let sectionParam = $derived(page.url.searchParams.get('section'));
	const section = $derived(parseProfileSection(sectionParam, visibility));
	// On a wide screen a topic is always open (the first by default); on a phone none is.
	const activeKey = $derived<ProfileSectionKey>(section ?? 'general');
	const activeRow = $derived(rows.find((r) => r.key === activeKey) ?? null);

	// True once the panel was opened from this page, so closing can step back in history instead of
	// stacking a new entry (the phone's back gesture then behaves the same as the close button).
	let openedFromList = false;
	afterNavigate(() => {
		if (!page.url.searchParams.get('section')) openedFromList = false;
	});

	/** This profile, with a topic open when given. */
	function profilePath(key?: ProfileSectionKey) {
		return `/back-office/volunteers/profile/${encodeURIComponent(volunteerId)}${key ? `?section=${key}` : ''}` as '/';
	}

	/** A menu row was tapped: open it now and push a history entry for the phone's back gesture. */
	function openFromMenu(event: MouseEvent, key: ProfileSectionKey) {
		// A modified click opens the row's link in a new tab; this page stays on its menu.
		if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
			return;
		}
		event.preventDefault();
		openedFromList = true;
		sectionParam = key;
		void goto(resolve(profilePath(key)), { noScroll: true });
	}

	function closeSection() {
		sectionParam = null;
		// Closed before its entry was pushed: stepping back would leave the profile, so replace.
		if (openedFromList && page.url.searchParams.has('section')) {
			openedFromList = false;
			history.back();
			return;
		}
		openedFromList = false;
		void goto(resolve(profilePath()), { replaceState: true, noScroll: true, keepFocus: true });
	}

	// --- dialogs -----------------------------------------------------------------------------

	/** The form open over the profile; each is mounted only while open, so it starts fresh. */
	let form = $state<'edit' | 'skills' | 'assign' | 'checkout' | null>(null);
	const closeForm = () => (form = null);
	let qualificationOpen = $state(false);
	let actionsOpen = $state(false);

	/** A folder tab was picked: swap in place, no history entry (the list rows push one instead). */
	function selectTab(key: ProfileSectionKey) {
		sectionParam = key;
		void goto(resolve(profilePath(key)), { replaceState: true, noScroll: true, keepFocus: true });
	}
</script>

<div class="min-h-screen min-w-0 bg-[#F8FAFC]">
	<VolunteerProfileHeader
		{volunteer}
		{shelterName}
		{needsReview}
		onReview={() => (qualificationOpen = true)}
		onEdit={() => (form = 'edit')}
		onActions={() => (actionsOpen = true)}
	/>

	<div
		class="mx-auto w-full max-w-[1280px] min-w-0 px-6 pt-5 pb-16 max-[640px]:px-4 max-[640px]:pt-3 max-[640px]:pb-12"
	>
		{#if volunteerQuery.isPending}
			<div class="space-y-3" role="status" aria-label="กำลังโหลดโปรไฟล์อาสาสมัคร">
				<Skeleton class="h-16 rounded-xl" />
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
			<p
				class="rounded-xl border border-dashed border-[#CBD5E1] bg-white p-10 text-center font-medium text-[#64748B]"
			>
				ไม่พบอาสาสมัครคนนี้ในศูนย์ที่เลือก
			</p>
		{:else}
			<!-- A size container: the tabs and the panel's grids follow the space left beside the
			     back-office sidebar, not the viewport. -->
			<div class="@container min-w-0">
				<VolunteerProfileTabNav
					tabs={rows.map((r) => ({
						key: r.key,
						label: r.title,
						short: r.short,
						count: r.count,
						icon: r.icon,
						style: r.style
					}))}
					active={activeKey}
					onSelect={selectTab}
				/>

				<!-- Phone: one bordered group of rows, like the evacuee mobile menu -->
				{#if !section}
					<nav
						aria-label="หัวข้อโปรไฟล์อาสาสมัคร"
						class="divide-y divide-[#E2E8F0] overflow-hidden rounded-xl border border-[#E2E8F0] bg-white min-[641px]:hidden"
					>
						{#each rows as row (row.key)}
							<VolunteerProfileMenuRow
								href={resolve(profilePath(row.key))}
								icon={row.icon}
								tileColor={PROFILE_TAB_STYLE[row.style].c}
								title={row.title}
								subtitle={row.sub}
								state={row.state}
								onclick={(event) => openFromMenu(event, row.key)}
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
						class="flex min-w-0 flex-col gap-3 rounded-2xl p-3 min-[641px]:gap-5 min-[641px]:rounded-t-none min-[641px]:p-5 {section
							? ''
							: 'max-[640px]:hidden'}"
					>
						<button
							type="button"
							onclick={closeSection}
							class="inline-flex min-h-11 cursor-pointer items-center gap-1 self-start rounded-md pr-3 text-sm font-semibold text-slate-700 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none min-[641px]:hidden"
						>
							<ChevronLeft class="size-4" />
							กลับไปเมนู
						</button>
						<header
							class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E2E8F0] bg-white px-4 py-4 min-[641px]:px-5"
						>
							<div class="min-w-0 flex-[1_1_20rem]">
								<h2 class="text-xl font-bold break-words text-[#0F172A]">{activeRow.title}</h2>
								<p class="mt-0.5 text-sm break-words text-[#64748B]">{activeRow.desc}</p>
							</div>
							{#if activeRow.meta}
								<span class="text-sm text-[#64748B] tabular-nums">{activeRow.meta}</span>
							{/if}
						</header>
						{#key activeRow.key}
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
								{accountsError}
								{foodPanel}
								onEdit={() => (form = 'edit')}
								onEditSkills={() => (form = 'skills')}
								onReview={() => (qualificationOpen = true)}
							/>
						{/key}
					</div>
				{/if}
			</div>
		{/if}
	</div>
</div>

{#if volunteer}
	<VolunteerProfileActionsDialog
		bind:open={actionsOpen}
		{volunteer}
		{shelterLine}
		{accessStatus}
		canCheckOut={checkedInShift !== null}
		onAssign={() => (form = 'assign')}
		onCheckOut={() => (form = 'checkout')}
		onEdit={() => (form = 'edit')}
	/>
	<VolunteerQualificationDialog bind:open={qualificationOpen} {volunteer} {shelterLine} />
	{#if form === 'edit'}
		<VolunteerProfileEditDialog {volunteer} onClose={closeForm} />
	{:else if form === 'skills'}
		<VolunteerProfileSkillsDialog {volunteer} onClose={closeForm} />
	{:else if form === 'assign'}
		<VolunteerProfileAssignDialog {volunteer} {assignments} {jobTitles} onClose={closeForm} />
	{:else if form === 'checkout' && checkedInShift}
		<VolunteerProfileCheckoutDialog
			{volunteer}
			assignment={checkedInShift}
			jobTitle={jobTitles.get(checkedInShift.job_id) ?? 'งานอาสาสมัคร'}
			onClose={closeForm}
		/>
	{/if}
{/if}
