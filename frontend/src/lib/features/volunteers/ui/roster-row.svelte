<script lang="ts">
	/**
	 * Roster & Live Attendance tab (Tab 2) — one row of "แถบสแกนและค้นหาด่วน
	 * (Fast Scan & Live Roster)". Joins one TODAY `shift_assignment` with its
	 * `volunteer` (and, when resolvable, its `job` title) — purely presentational,
	 * mirrors `assign-roster-row.svelte`'s "never inspects data itself" split.
	 *
	 * Action gating (owner-approved mockup, 2026-08-29, reusing the same
	 * identity-gate `volunteer-card.svelte`'s People tab already renders):
	 *   - `!volunteer.identity_verified` blocks only a FRESH check-in
	 *     (`assigned`/`standby` → locked "รอยืนยันตัวตน" badge, จนท. ต้องตรวจบัตร
	 *     ปชช. ก่อน) — it must NOT hide a check-out affordance for someone
	 *     already `checked_in`/`completed` (e.g. seeded/legacy data checked in
	 *     before verification existed), so `blockedByIdentity` below only ever
	 *     applies to the not-yet-on-shift statuses.
	 *   - `assigned`/`standby` (verified) on the shift's own date only (`assignment.date ===
	 *     today`, the same rule as the applicants tab — `assignmentAttendance`) → "เช็คอินเข้างาน" opens
	 *     `applicant-check-in-dialog.svelte` (#1089): scan the volunteer's QR
	 *     (`method: 'qr'`) or check in without a scan with a reason
	 *     (`manual_override` — FR-VOL-11.2). Nothing is saved on the click itself.
	 *   - `checked_in` → "เช็คเอาต์ออกงาน" opens the same dialog in `check_out` mode
	 *     (scan, or a reason — CR-108) — available regardless of identity
	 *     verification, per the point above.
	 *   - `completed`/`no_show`/`cancelled` → final-state badge only.
	 *
	 * For SA / SM / coordinator (CR-221 FR-24, FR-25): a row blocked on identity offers
	 * "ยืนยันตัวตน", the profile's identity check, so the row can be checked in without leaving
	 * the roster; and every row shows the volunteer's system account with the same access
	 * button as the people and applicants tabs.
	 */
	import History from '@lucide/svelte/icons/history';
	import LogIn from '@lucide/svelte/icons/log-in';
	import LogOut from '@lucide/svelte/icons/log-out';
	import Lock from '@lucide/svelte/icons/lock';
	import Phone from '@lucide/svelte/icons/phone';
	import SearchCheck from '@lucide/svelte/icons/search-check';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import { Skeleton } from '$lib/components/ui/skeleton/index.js';
	import * as Tooltip from '$lib/components/ui/tooltip/index.js';
	import ApplicantCheckInDialog from './applicant-check-in-dialog.svelte';
	import VolunteerAccessActions from './volunteer-access-actions.svelte';
	import VolunteerAccountBadge from './volunteer-account-badge.svelte';
	import VolunteerQualificationDialog from './volunteer-qualification-dialog.svelte';
	import { useSkillOptions } from '../application/queries';
	import { resolveSkillOption, type SkillOption } from '../domain/skill-catalog';
	import { assignmentAttendance } from '../domain/applicant-attendance';
	import { describeCheckEvent } from '../domain/check-event-source';
	import type { VolunteerAccessStatus } from '../domain/volunteer-access-status';
	import type { Volunteer } from '../domain/volunteer.schema';
	import type {
		ShiftAssignment,
		ShiftAssignmentStatus,
		ShiftKind
	} from '../domain/shift-assignment.schema';

	let {
		assignment,
		volunteer,
		jobTitle,
		today,
		accessStatus = null,
		accountsPending = false,
		canVerify = false,
		shelterLine = '—',
		onhistory
	}: {
		assignment: ShiftAssignment;
		volunteer: Volunteer;
		/** Resolved `job.title` for `assignment.job_id`, or `undefined` when the job can't be resolved (e.g. `job_id: 'legacy'`). */
		jobTitle: string | undefined;
		/** `YYYY-MM-DD` in Asia/Bangkok — only a shift dated today can be checked in. */
		today: string;
		/** The volunteer's system account here; `null` hides the account strip (not SA / SM / VC). */
		accessStatus?: VolunteerAccessStatus | null;
		/** The accounts are still loading: the strip shows a placeholder instead of a guess. */
		accountsPending?: boolean;
		/** SA / SM / coordinator of the tab's shelter may check identity here (FR-24). */
		canVerify?: boolean;
		/** Shelter name for the verify and access dialogs. */
		shelterLine?: string;
		onhistory: (volunteerId: string) => void;
	} = $props();

	const SHIFT_LABELS: Record<ShiftKind, string> = {
		morning: 'กะเช้า (08:00–16:00)',
		afternoon: 'กะบ่าย (16:00–00:00)',
		night: 'กะดึก (00:00–08:00)',
		flex: 'ยืดหยุ่น',
		custom: 'กะกำหนดเอง'
	};

	const STATUS_LABELS: Record<ShiftAssignmentStatus, string> = {
		assigned: 'รับกะแล้ว',
		standby: 'รอเข้ากะ',
		checked_in: 'กำลังปฏิบัติหน้าที่',
		completed: 'เสร็จสิ้นงานอาสาสมัคร',
		no_show: 'ขาดปฏิบัติงาน',
		cancelled: 'ยกเลิก'
	};

	// What the row may offer — the same domain rule the job applicants tab uses. The identity
	// gate (`verify`) only ever blocks a FRESH check-in, so it never hides a check-out for
	// someone already `checked_in` (e.g. seeded/legacy data checked in before verification);
	// a shift on another date is `status` only, so it can't be checked into by accident.
	const attendance = $derived(assignmentAttendance(assignment, volunteer.identity_verified, today));
	const blockedByIdentity = $derived(attendance.kind === 'verify');
	let verifyOpen = $state(false);
	// The row's own button opens the identity check, so the access strip leaves out its copy.
	const offersVerify = $derived(blockedByIdentity && canVerify);

	const fullName = $derived(`${volunteer.first_name} ${volunteer.last_name}`.trim());
	const phoneLast4 = $derived(volunteer.phone ? volunteer.phone.slice(-4) : null);

	function formatTime(ts: string): string {
		return new Date(ts).toLocaleTimeString('th-TH', {
			hour: '2-digit',
			minute: '2-digit',
			timeZone: 'Asia/Bangkok'
		});
	}

	const dutyWindowLabel = $derived(
		`${formatTime(assignment.duty_window.start_ts)}–${formatTime(assignment.duty_window.end_ts)} น.`
	);
	const skillCatalog = useSkillOptions();
	const skills = $derived.by<SkillOption[]>(() => {
		// This map is a local deduplication buffer and is not exposed to the template.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const map = new Map<string, SkillOption>();
		for (const value of volunteer.skills) {
			const option = resolveSkillOption(value, skillCatalog.options);
			if (option && !map.has(option.code)) {
				map.set(option.code, option);
			}
		}
		return Array.from(map.values());
	});

	// Check-in / check-out confirm in the applicants tab's scan dialog (#1089).
	let attendanceDialogOpen = $state(false);
	let attendanceMode = $state<'check_in' | 'check_out'>('check_in');
	function openAttendance(mode: 'check_in' | 'check_out') {
		attendanceMode = mode;
		attendanceDialogOpen = true;
	}
	const shiftLabel = $derived(
		`${assignment.date} · ${formatTime(assignment.duty_window.start_ts)} - ${formatTime(assignment.duty_window.end_ts)} น.`
	);
</script>

<div
	class="grid grid-cols-1 gap-3 rounded-2xl border border-border bg-card p-4 shadow-xs lg:grid-cols-[minmax(0,2fr)_minmax(0,1.8fr)_minmax(0,1.8fr)_minmax(0,1.8fr)] lg:items-start lg:gap-4"
>
	<!-- ข้อมูลอาสาสมัคร -->
	<div class="min-w-0 space-y-1">
		<div class="flex items-center gap-1.5">
			<span
				class="h-2 w-2 shrink-0 rounded-full {volunteer.checked_in
					? 'bg-emerald-500'
					: 'bg-slate-300'}"
			></span>
			<span class="text-body font-bold break-words text-foreground">{fullName}</span>
			<Badge variant="outline" class="text-overline font-normal">
				{volunteer.personnel_type === 'staff' ? 'จนท.' : 'อาสา'}
			</Badge>
		</div>
		<p class="pl-3.5 text-caption text-muted-foreground">ID: {volunteer.volunteer_code}</p>
		{#if phoneLast4}
			<p class="flex items-center gap-1.5 pl-3.5 text-caption text-muted-foreground">
				<Phone class="h-3.5 w-3.5" />
				{volunteer.phone}
			</p>
		{/if}
	</div>

	<!-- กะ / งานอาสาสมัคร -->
	<div class="min-w-0 space-y-1">
		<p class="text-body font-semibold break-words text-foreground">
			{jobTitle ?? assignment.station}
		</p>
		<p class="text-caption text-muted-foreground">
			{dutyWindowLabel} ({SHIFT_LABELS[assignment.shift]})
		</p>
		{#if skills.length > 0}
			<p
				class="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-overline font-normal text-muted-foreground"
			>
				<span>ทักษะ:</span>
				{#each skills as skill, i (`${skill.code}-${i}`)}
					<span>{skill.label}{i < skills.length - 1 ? ',' : ''}</span>
				{/each}
			</p>
		{/if}
	</div>

	<!-- สถานะยืนยันตัวตน & กะงาน -->
	<div class="space-y-1.5">
		<div class="flex flex-wrap items-center gap-1.5">
			{#if volunteer.identity_verified}
				<Badge
					class="gap-1 border-emerald-300 bg-emerald-50 text-overline font-normal text-emerald-700"
					variant="outline"
				>
					<span class="h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
					ยืนยันตัวตนแล้ว
				</Badge>
			{:else}
				<Badge
					class="gap-1 border-amber-300 bg-amber-50 text-overline font-normal text-amber-700"
					variant="outline"
				>
					<span class="h-1.5 w-1.5 rounded-full bg-amber-500"></span>
					รอยืนยันตัวตน
				</Badge>
			{/if}

			{#if volunteer.status === 'inactive' && (assignment.status === 'checked_in' || assignment.status === 'completed')}
				<Badge
					class="gap-1 border-rose-200 bg-rose-50 text-overline font-normal text-rose-700"
					variant="outline"
					data-testid="roster-profile-closed"
				>
					{assignment.status === 'checked_in' ? 'ปิดใช้งานแล้ว · ยังเช็คอินอยู่' : 'ปิดใช้งานแล้ว'}
				</Badge>
			{/if}

			{#if blockedByIdentity}
				<Badge variant="outline" class="gap-1 text-overline font-normal text-muted-foreground">
					<Lock class="h-3 w-3" />
					ยังเข้ากะไม่ได้
				</Badge>
			{:else if assignment.status === 'checked_in'}
				<Badge
					class="gap-1 border-emerald-300 bg-emerald-50 text-overline font-normal text-emerald-700"
					variant="outline"
				>
					<span class="h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
					{STATUS_LABELS[assignment.status]}
				</Badge>
			{:else if assignment.status === 'assigned' || assignment.status === 'standby'}
				<Badge
					class="gap-1 border-sky-300 bg-sky-50 text-overline font-normal text-sky-700"
					variant="outline"
				>
					<span class="h-1.5 w-1.5 rounded-full bg-sky-400"></span>
					{STATUS_LABELS[assignment.status]}
				</Badge>
			{:else}
				<Badge variant="outline" class="gap-1 text-overline font-normal text-muted-foreground">
					{STATUS_LABELS[assignment.status]}
				</Badge>
			{/if}
		</div>

		{#if blockedByIdentity}
			<p class="text-overline font-normal text-amber-700">ต้องให้ จนท. ตรวจบัตร ปชช. ก่อนเข้ากะ</p>
		{:else if assignment.status === 'checked_in' && assignment.check_in_at}
			<p class="text-caption text-muted-foreground">
				เข้า: {formatTime(assignment.check_in_at)} น. · {describeCheckEvent({
					kind: 'check_in',
					method: assignment.check_in_method,
					by: assignment.check_in_by,
					volunteerName: fullName
				}).actorLine}
			</p>
		{:else if assignment.status === 'completed' && assignment.check_out_at}
			<p class="text-caption text-muted-foreground">
				ออกกะล่าสุด: {formatTime(assignment.check_out_at)} น. · {describeCheckEvent({
					kind: 'check_out',
					method: assignment.check_out_method,
					by: assignment.check_out_by,
					volunteerName: fullName
				}).actorLine}
			</p>
		{/if}
	</div>

	<!-- การดำเนินการ (เช็คอิน/เช็คเอาต์ผ่าน dialog สแกน) -->
	<div class="flex flex-wrap items-center gap-1.5 lg:flex-col lg:items-stretch">
		<div class="flex items-center gap-1.5">
			<Tooltip.Provider>
				<Tooltip.Root>
					<Tooltip.Trigger>
						{#snippet child({ props })}
							<Button
								{...props}
								size="icon"
								variant="outline"
								class="shrink-0"
								onclick={() => onhistory(volunteer._id)}
							>
								<History class="h-4 w-4" />
							</Button>
						{/snippet}
					</Tooltip.Trigger>
					<Tooltip.Content>ประวัติเช็คอิน/เช็คเอาต์ของอาสาคนนี้</Tooltip.Content>
				</Tooltip.Root>
			</Tooltip.Provider>

			{#if offersVerify}
				<Button
					size="sm"
					class="flex-1 gap-1.5 bg-amber-700 text-white hover:bg-amber-800"
					onclick={() => (verifyOpen = true)}
				>
					<SearchCheck class="h-3.5 w-3.5" />
					ยืนยันตัวตน
				</Button>
			{:else if blockedByIdentity}
				<Badge variant="outline" class="gap-1.5 px-3 py-2 text-overline font-bold text-amber-700">
					<Lock class="h-3.5 w-3.5" />
					รอยืนยันตัวตน
				</Badge>
			{:else if attendance.kind === 'check-out'}
				<Button
					size="sm"
					variant="outline"
					class="flex-1 gap-1.5 border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 hover:text-rose-800"
					onclick={() => openAttendance('check_out')}
				>
					<LogOut class="h-3.5 w-3.5" />
					เช็คเอาต์ออกงาน
				</Button>
			{:else if attendance.kind === 'check-in'}
				<Button
					size="sm"
					class="flex-1 gap-1.5 bg-emerald-600 text-white hover:bg-emerald-700"
					onclick={() => openAttendance('check_in')}
				>
					<LogIn class="h-3.5 w-3.5" />
					เช็คอินเข้างาน
				</Button>
			{:else}
				<Badge variant="outline" class="px-3 py-2 text-overline font-normal text-muted-foreground">
					{STATUS_LABELS[assignment.status]}
				</Badge>
			{/if}
		</div>
	</div>

	{#if accountsPending}
		<Skeleton class="h-10 w-full rounded-lg lg:col-span-4" data-testid="roster-account-pending" />
	{:else if accessStatus}
		<div
			class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2 lg:col-span-4"
		>
			<div class="flex min-w-0 flex-wrap items-center gap-1.5 text-caption">
				<span class="font-semibold text-muted-foreground">บัญชีระบบ:</span>
				<VolunteerAccountBadge
					status={accessStatus}
					showLogin={false}
					testId="roster-account-status"
				/>
				{#if accessStatus.kind !== 'none'}
					<span class="w-full break-all text-muted-foreground sm:w-auto"
						>{accessStatus.loginName}</span
					>
				{/if}
			</div>
			<VolunteerAccessActions
				{volunteer}
				status={accessStatus}
				{shelterLine}
				hideVerify={offersVerify}
				class="ml-auto"
			/>
		</div>
	{/if}
</div>

<!-- Mounted only while open: a long roster would otherwise carry one dialog per row. -->
{#if canVerify && verifyOpen}
	<VolunteerQualificationDialog bind:open={verifyOpen} {volunteer} {shelterLine} />
{/if}

<ApplicantCheckInDialog
	bind:open={attendanceDialogOpen}
	mode={attendanceMode}
	{assignment}
	{volunteer}
	personName={fullName}
	{shiftLabel}
/>
