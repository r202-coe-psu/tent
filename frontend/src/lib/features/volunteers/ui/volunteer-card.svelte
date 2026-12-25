<script lang="ts">
	/**
	 * "People" tab roster row (owner-approved mockup, 2026-08-28; switched from a
	 * div-grid card to a real `<Table.Row>` 2026-08-30 so rows sit flush against
	 * each other with a shared header — mirrors `users/ui/user-list.svelte`).
	 * Rendered inside `people-tab.svelte`'s `<Table.Body>`.
	 *
	 * Of the action buttons (ตรวจสอบ & อนุมัติ / จัดการข้อมูล / ออกสิทธิ์ใช้งานระบบ / ปิดใช้งาน):
	 *   - Not identity-verified → only "ตรวจสอบ & อนุมัติ" opens the
	 *     volunteer-level qualification audit. It records identity and
	 *     controlled-skill evidence; it does not approve a specific job.
	 *   - Already verified → "จัดการข้อมูล" opens `volunteer-manage-dialog.svelte`
	 *     (see its header comment for the fields it actually persists vs. stubs).
	 *   - The system-access button is `volunteer-access-actions.svelte` (give / edit / give
	 *     again, identity first), shared with a job's applicants (#1044).
	 * (Cross-shelter transfer was cut by CR-104 AC-104-10 — a volunteer now
	 * applies directly to any shelter's jobs via the Job Board instead.)
	 */
	import { resolve } from '$app/paths';
	import Pencil from '@lucide/svelte/icons/pencil';
	import SearchCheck from '@lucide/svelte/icons/search-check';
	import Phone from '@lucide/svelte/icons/phone';
	import Briefcase from '@lucide/svelte/icons/briefcase';
	import Lock from '@lucide/svelte/icons/lock';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import { isVolunteerMobile } from '../domain/phone';
	import * as Table from '$lib/components/ui/table/index.js';
	import VolunteerManageDialog from './volunteer-manage-dialog.svelte';
	import VolunteerQualificationDialog from './volunteer-qualification-dialog.svelte';
	import VolunteerAccessActions from './volunteer-access-actions.svelte';
	import VolunteerAccountBadge from './volunteer-account-badge.svelte';
	import VolunteerCloseControls from './volunteer-close-controls.svelte';
	import { resolveSkillOption, type SkillOption } from '../domain/skill-catalog';
	import {
		hasPendingControlledSkill,
		identityVerificationStatus,
		skillVerificationStatus
	} from '../domain/verification';
	import type { VolunteerAccessStatus } from '../domain/volunteer-access-status';
	import type { Volunteer, VolunteerSource } from '../domain/volunteer.schema';
	import { shiftReadiness } from '../domain/shift-readiness';
	import { formatThaiShortDate, formatThaiTime } from '$lib/utils/date';
	import type { ShiftAssignment } from '../domain/shift-assignment.schema';

	let {
		volunteer,
		shelterName,
		shelterType,
		skillOptions = [],
		todayAssignment,
		nextShift,
		moreShifts = 0,
		accessStatus = { kind: 'none' }
	}: {
		volunteer: Volunteer;
		shelterName: string | undefined;
		shelterType: string | null | undefined;
		skillOptions?: readonly SkillOption[];
		todayAssignment: Pick<ShiftAssignment, 'shift' | 'station' | 'status'> | null | undefined;
		/**
		 * The next shift still to come (`null` = none, `undefined` = not loaded yet) and how many
		 * more after it (#1520).
		 */
		nextShift?: Pick<ShiftAssignment, 'duty_window'> | null;
		moreShifts?: number;
		/** Computed by the tab (`volunteerAccessStatus`) — this row only renders it. */
		accessStatus?: VolunteerAccessStatus;
	} = $props();

	const SOURCE_LABELS: Record<VolunteerSource, string> = {
		public_apply: 'สมัครออนไลน์',
		walk_in: 'ลงทะเบียนหน้างาน',
		staff_entry: 'เจ้าหน้าที่บันทึก',
		transfer: 'โอนย้ายจากศูนย์อื่น'
	};

	const initial = $derived(volunteer.first_name.trim().charAt(0) || '?');
	const fullName = $derived(`${volunteer.first_name} ${volunteer.last_name}`.trim());
	const skills = $derived.by<SkillOption[]>(() => {
		// This map is a local deduplication buffer and is not exposed to the template.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const map = new Map<string, SkillOption>();
		for (const value of volunteer.skills ?? []) {
			const option = resolveSkillOption(value, skillOptions);
			if (option && !map.has(option.code)) {
				map.set(option.code, option);
			}
		}
		return Array.from(map.values());
	});
	const shelterLine = $derived(
		shelterName ? (shelterType ? `${shelterName} (${shelterType})` : shelterName) : '—'
	);
	const identityStatus = $derived(identityVerificationStatus(volunteer));
	const readiness = $derived(shiftReadiness(volunteer, identityStatus));
	const needsSkillReview = $derived(
		hasPendingControlledSkill(
			volunteer,
			volunteer.skills,
			skillOptions
				.filter((option) => option.controlled)
				.flatMap((option) => [option.code, option.label])
		)
	);
	const pendingSkill = $derived(
		skills.find(
			(skill) => skill.controlled && skillVerificationStatus(volunteer, skill.code) !== 'verified'
		) ?? null
	);
	const pendingSkillCode = $derived(pendingSkill?.code ?? null);

	let manageDialogOpen = $state(false);
	let qualificationDialogOpen = $state(false);
	let qualificationFocusSkillCode = $state<string | null>(null);
	function openQualificationAudit(skillCode?: string) {
		manageDialogOpen = false;
		qualificationFocusSkillCode = skillCode ?? null;
		qualificationDialogOpen = true;
	}
</script>

<Table.Row>
	<!-- ข้อมูลบุคคล (VOLUNTEER INFO) -->
	<Table.Cell class="w-[27%] p-4 align-top whitespace-normal">
		<div class="flex items-start gap-3">
			<div
				class="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-bold text-primary"
			>
				{initial}
			</div>
			<div class="min-w-0 space-y-1.5">
				<div class="flex flex-wrap items-center gap-1.5">
					<a
						href={resolve(`/back-office/volunteers/profile/${encodeURIComponent(volunteer._id)}`)}
						class="rounded-sm text-sm font-bold text-foreground underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
					>
						{fullName}
					</a>
					<Badge variant="outline" class="text-xs font-normal">{volunteer.volunteer_code}</Badge>
				</div>
				<div class="flex flex-wrap items-center gap-1.5">
					<Badge
						variant="outline"
						class="text-xs {volunteer.personnel_type === 'staff'
							? 'border-indigo-200 bg-indigo-50 font-bold text-indigo-700'
							: 'text-muted-foreground'}"
					>
						{volunteer.personnel_type === 'staff' ? 'จนท.ประจำ' : 'อาสาสมัคร'}
					</Badge>
					<Badge variant="outline" class="text-xs font-normal text-muted-foreground">
						{SOURCE_LABELS[volunteer.source]}
					</Badge>
					{#if volunteer.status === 'inactive'}
						<Badge
							variant="outline"
							class="border-rose-200 bg-rose-50 text-xs font-bold text-rose-700"
						>
							ปิดใช้งาน
						</Badge>
					{/if}
					{#if !volunteer.checked_in}
						<Badge variant="outline" class="gap-1 text-xs font-normal text-muted-foreground">
							<span class="h-1.5 w-1.5 rounded-full bg-muted-foreground/50"></span>
							นอกพื้นที่
						</Badge>
					{/if}
				</div>
				{#if volunteer.checked_in}
					<p
						class="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700"
					>
						<span class="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500"></span>
						อยู่ในพื้นที่
					</p>
				{/if}
				{#if volunteer.phone}
					<p class="flex items-center gap-1.5 text-xs text-muted-foreground">
						<Phone class="h-3.5 w-3.5" />
						{volunteer.phone}
					</p>
					{#if !isVolunteerMobile(volunteer.phone)}
						<Badge
							variant="outline"
							class="gap-1 border-amber-300 bg-amber-50 text-xs font-normal text-amber-800"
						>
							เบอร์ไม่ใช่มือถือ 10 หลัก
						</Badge>
					{/if}
				{/if}
				{#if volunteer.occupation}
					<p class="flex items-center gap-1.5 text-xs text-muted-foreground">
						<Briefcase class="h-3.5 w-3.5 shrink-0" />
						<span>{volunteer.occupation}</span>
					</p>
				{/if}
			</div>
		</div>
	</Table.Cell>

	<!-- ทักษะ (SKILLS) -->
	<Table.Cell class="w-[16%] p-4 align-top whitespace-normal">
		<div class="flex flex-wrap content-start gap-1.5">
			{#each skills as skill, idx (`${skill.code}-${idx}`)}
				<Badge
					variant="outline"
					class="max-w-full gap-1 text-xs break-words {skill.controlled
						? 'border-amber-300 bg-amber-50 text-amber-800'
						: ''}"
				>
					{skill.label}
				</Badge>
			{:else}
				<span class="text-xs text-muted-foreground">—</span>
			{/each}
		</div>
	</Table.Cell>

	<!-- สังกัดศูนย์ (SHELTER) -->
	<Table.Cell class="w-[17%] p-4 align-top text-sm font-medium whitespace-normal text-foreground">
		{shelterLine}
	</Table.Cell>

	<!-- การรับกะ & บัญชีระบบ (#1520): can staff give this person another shift, when is their
	     next one, and what their system account may do here. -->
	<Table.Cell class="w-[22%] p-4 align-top whitespace-normal">
		<div class="space-y-3">
			<div class="space-y-1.5" data-testid="volunteer-shift-readiness" data-kind={readiness.kind}>
				{#if readiness.kind === 'on_duty'}
					<Badge class="gap-1 border-emerald-300 bg-emerald-50 text-emerald-700" variant="outline">
						<span class="h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
						กำลังปฏิบัติหน้าที่
					</Badge>
				{:else if readiness.kind === 'available'}
					<Badge class="gap-1 border-sky-300 bg-sky-50 text-sky-700" variant="outline">
						<span class="h-1.5 w-1.5 rounded-full bg-sky-400"></span>
						รับกะเพิ่มได้
					</Badge>
				{:else}
					<Badge class="gap-1 border-amber-300 bg-amber-50 text-amber-800" variant="outline">
						<span class="h-1.5 w-1.5 rounded-full bg-amber-500"></span>
						ยังรับกะไม่ได้
					</Badge>
				{/if}

				{#if nextShift}
					<p class="text-xs text-muted-foreground" data-testid="volunteer-next-shift">
						กะถัดไป: {formatThaiShortDate(nextShift.duty_window.start_ts)}
						{formatThaiTime(nextShift.duty_window.start_ts)}–{formatThaiTime(
							nextShift.duty_window.end_ts
						)}
						{#if moreShifts > 0}<span class="whitespace-nowrap">· อีก {moreShifts} กะ</span>{/if}
					</p>
				{:else if readiness.kind !== 'blocked' && nextShift === null}
					<p class="text-xs text-muted-foreground">ยังไม่มีกะที่จะถึง</p>
				{/if}

				{#if needsSkillReview}
					<!-- A controlled skill (e.g. medical) needs its licence or certificate checked by
					     staff before a job that asks for it (#1571). Limits those jobs only. -->
					<Badge
						class="h-auto gap-1 border-amber-300 bg-amber-50 text-left whitespace-normal text-amber-800"
						variant="outline"
						title="ทักษะนี้ต้องให้เจ้าหน้าที่ตรวจใบประกอบวิชาชีพหรือใบรับรองก่อน จึงจะรับงานที่ใช้ทักษะนี้ได้"
					>
						<Lock class="h-3 w-3 shrink-0" />
						รอตรวจใบรับรองทักษะ{pendingSkill ? `: ${pendingSkill.label}` : ''}
					</Badge>
				{/if}
			</div>

			<div class="border-t border-border pt-2">
				<VolunteerAccountBadge status={accessStatus} compact />
			</div>
		</div>
	</Table.Cell>

	<!-- จัดการ (ACTIONS) -->
	<Table.Cell class="w-[18%] p-4 align-top whitespace-normal">
		<!-- One column of same-width buttons, the main action first (#1571). -->
		<div class="flex flex-col items-stretch gap-1.5">
			{#if identityStatus !== 'verified' || needsSkillReview}
				<Button
					size="sm"
					class="gap-1.5 bg-amber-600 text-white hover:bg-amber-700"
					onclick={() =>
						openQualificationAudit(
							identityStatus === 'verified' ? (pendingSkillCode ?? undefined) : undefined
						)}
				>
					<SearchCheck class="h-3.5 w-3.5" />
					ตรวจสอบ &amp; อนุมัติ
				</Button>
			{:else}
				<Button
					size="sm"
					variant="outline"
					class="gap-1.5"
					onclick={() => (manageDialogOpen = true)}
				>
					<Pencil class="h-3.5 w-3.5" />
					จัดการข้อมูล
				</Button>
			{/if}

			<!-- Until identity is checked, "ตรวจสอบ & อนุมัติ" above is the one way in, so the access
			     button does not repeat it. -->
			<VolunteerAccessActions
				{volunteer}
				status={accessStatus}
				{shelterLine}
				hideVerify={identityStatus !== 'verified'}
			/>

			<VolunteerCloseControls {volunteer} {accessStatus} />
		</div>
	</Table.Cell>
</Table.Row>

<VolunteerManageDialog
	bind:open={manageDialogOpen}
	{volunteer}
	{shelterLine}
	todayShift={todayAssignment?.shift}
	onOpenQualificationAudit={openQualificationAudit}
/>
<VolunteerQualificationDialog
	bind:open={qualificationDialogOpen}
	{volunteer}
	{shelterLine}
	focusSkillCode={qualificationFocusSkillCode}
/>
