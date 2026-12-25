<script lang="ts">
	/**
	 * Body of one profile topic (#1743), laid out as white cards on the tinted panel like the
	 * evacuee profile. It only renders what the page already loaded: every list has its own
	 * loading, error (with retry) and empty state, so an unloaded list is never shown as "none".
	 * The food history is handed in by the route, which may compose the distribution feature.
	 */
	import Award from '@lucide/svelte/icons/award';
	import BadgeCheck from '@lucide/svelte/icons/badge-check';
	import BriefcaseBusiness from '@lucide/svelte/icons/briefcase-business';
	import Building2 from '@lucide/svelte/icons/building-2';
	import CircleX from '@lucide/svelte/icons/circle-x';
	import Clock from '@lucide/svelte/icons/clock';
	import Globe from '@lucide/svelte/icons/globe';
	import IdCard from '@lucide/svelte/icons/id-card';
	import Mail from '@lucide/svelte/icons/mail';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Phone from '@lucide/svelte/icons/phone';
	import SearchCheck from '@lucide/svelte/icons/search-check';
	import Smile from '@lucide/svelte/icons/smile';
	import UserRound from '@lucide/svelte/icons/user-round';
	import type { Component, Snippet } from 'svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Skeleton } from '$lib/components/ui/skeleton/index.js';
	import { EntityHistory } from '$lib/features/audit-log';
	import { maskNationalId } from '$lib/features/people';
	import { formatThaiMediumDate, formatThaiTime } from '$lib/utils/date';
	import { isVolunteerMobile } from '../domain/phone';
	import type { JobApplication } from '../domain/job-application.schema';
	import type { SkillOption } from '../domain/skill-catalog';
	import type { ShiftAssignment } from '../domain/shift-assignment.schema';
	import {
		resolveVolunteerSkills,
		unresolvedSkillValues,
		type LoadState,
		type ProfileSectionKey
	} from '../domain/volunteer-profile-summary';
	import {
		identityVerificationStatus,
		skillVerificationStatus,
		VERIFICATION_STATUS_LABEL
	} from '../domain/verification';
	import type { VolunteerAccessStatus } from '../domain/volunteer-access-status';
	import type { Volunteer, VolunteerSource } from '../domain/volunteer.schema';
	import VolunteerProfileAccount from './volunteer-profile-account.svelte';
	import VolunteerProfileCard from './volunteer-profile-card.svelte';
	import VolunteerProfileChip from './volunteer-profile-chip.svelte';
	import VolunteerProfileEmpty from './volunteer-profile-empty.svelte';
	import VolunteerProfileLoadError from './volunteer-profile-load-error.svelte';
	import VolunteerProfileWork from './volunteer-profile-work.svelte';

	let {
		section,
		volunteer,
		shelterLine,
		today,
		skillOptions,
		assignments,
		applications,
		jobTitles,
		accessStatus,
		accessLoading,
		accountsError,
		foodPanel,
		manageHref,
		onEdit,
		onEditSkills,
		onReview
	}: {
		section: ProfileSectionKey;
		volunteer: Volunteer;
		shelterLine: string;
		today: string;
		skillOptions: LoadState<readonly SkillOption[]>;
		assignments: LoadState<ShiftAssignment[]>;
		applications: LoadState<JobApplication[]>;
		/** `job:` id → title; empty while jobs load or when they failed (rows fall back to a label). */
		jobTitles: ReadonlyMap<string, string>;
		accessStatus: VolunteerAccessStatus;
		/** The shelter's accounts are still loading for a viewer who may read them. */
		accessLoading: boolean;
		accountsError: { message: string; retry: () => void } | null;
		foodPanel?: Snippet<[{ volunteer: Volunteer }]>;
		/** The account form inside this profile. */
		manageHref: string;
		onEdit: () => void;
		onEditSkills: () => void;
		onReview: () => void;
	} = $props();

	const SOURCE_LABELS: Record<VolunteerSource, string> = {
		public_apply: 'หน้าเว็บสาธารณะ',
		walk_in: 'Walk-in',
		staff_entry: 'เจ้าหน้าที่บันทึก',
		transfer: 'โอนย้ายจากศูนย์อื่น'
	};

	type Row = [icon: Component<{ class?: string }>, label: string, value: string | null | undefined];

	const personalRows = $derived<Row[]>([
		[UserRound, 'ชื่อ-นามสกุล', `${volunteer.first_name} ${volunteer.last_name}`.trim()],
		[Smile, 'ชื่อเล่น', volunteer.nickname],
		[BriefcaseBusiness, 'อาชีพ', volunteer.occupation],
		[
			IdCard,
			'เลขบัตรประชาชน',
			volunteer.national_id ? maskNationalId(volunteer.national_id) : null
		],
		[Phone, 'เบอร์โทร', volunteer.phone],
		[Mail, 'อีเมล', volunteer.email],
		[Building2, 'หน่วยงาน / สังกัด', volunteer.organization],
		[
			Globe,
			'สมัครผ่าน',
			`${SOURCE_LABELS[volunteer.source]}${volunteer.created_at ? ` · ${formatThaiMediumDate(volunteer.created_at)}` : ''}`
		]
	]);

	const identityStatus = $derived(identityVerificationStatus(volunteer));
	const IdentityIcon = $derived(
		{ verified: BadgeCheck, rejected: CircleX, pending: Clock }[identityStatus]
	);
	const identityRecord = $derived(volunteer.identity_verification ?? null);

	const SKILL_TONE = {
		verified: 'success',
		rejected: 'danger',
		pending: 'warning'
	} as const;
	const IDENTITY_BOX = {
		verified: 'border-emerald-200 bg-emerald-50 text-emerald-900',
		rejected: 'border-red-200 bg-red-50 text-red-900',
		pending: 'border-amber-200 bg-amber-50 text-amber-900'
	} as const;
	const ITEM = 'rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3';
</script>

{#snippet loadingRows()}
	<div class="space-y-2" role="status" aria-label="กำลังโหลด">
		<Skeleton class="h-12 rounded-xl" />
		<Skeleton class="h-12 rounded-xl" />
		<Skeleton class="h-12 rounded-xl" />
	</div>
{/snippet}

{#snippet editAction()}
	<Button
		variant="ghost"
		size="icon"
		class="size-11 text-[#64748B]"
		aria-label="แก้ไขข้อมูลส่วนบุคคล"
		onclick={onEdit}
	>
		<Pencil class="size-4" />
	</Button>
{/snippet}

{#snippet skillsAction()}
	<Button
		variant="ghost"
		size="icon"
		class="size-11 text-[#64748B]"
		aria-label="แก้ไขทักษะ"
		onclick={onEditSkills}
	>
		<Pencil class="size-4" />
	</Button>
{/snippet}

{#if section === 'general'}
	<div class="grid grid-cols-1 items-start gap-3 min-[641px]:gap-5 @min-[900px]:grid-cols-2">
		<VolunteerProfileCard title="ข้อมูลส่วนบุคคล" icon={IdCard} tone="sky" action={editAction}>
			<dl class="divide-y divide-[#E2E8F0]">
				{#each personalRows as [Icon, label, value] (label)}
					<div
						class="grid grid-cols-1 gap-0.5 py-2.5 min-[641px]:grid-cols-[150px_minmax(0,1fr)] min-[641px]:items-baseline min-[641px]:gap-4"
					>
						<dt class="flex items-center gap-1.5 text-sm text-[#64748B]">
							<Icon class="size-3.5 shrink-0 max-[640px]:hidden" />
							{label}
						</dt>
						<dd class="min-w-0 text-base font-semibold break-words text-[#0F172A]">
							{value || '—'}
						</dd>
					</div>
				{/each}
			</dl>
			{#if volunteer.phone && !isVolunteerMobile(volunteer.phone)}
				<p
					class="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm font-medium text-amber-900"
				>
					เบอร์ไม่ใช่มือถือ 10 หลัก
				</p>
			{/if}
		</VolunteerProfileCard>

		<div class="grid grid-cols-1 gap-3 min-[641px]:gap-5">
			<VolunteerProfileCard title="ประวัติการยืนยันตัวตน" icon={BadgeCheck} tone="sky">
				<div
					class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl border p-3 {IDENTITY_BOX[
						identityStatus
					]}"
				>
					<p class="flex min-w-0 items-center gap-2 font-semibold break-words">
						<IdentityIcon class="size-4 shrink-0" />
						{VERIFICATION_STATUS_LABEL[identityStatus]}{identityRecord?.reviewed_by
							? ` โดย ${identityRecord.reviewed_by}`
							: ''}
					</p>
					{#if identityRecord?.reviewed_at}
						<p class="text-sm tabular-nums">
							{formatThaiMediumDate(identityRecord.reviewed_at)} · {formatThaiTime(
								identityRecord.reviewed_at
							)}
						</p>
					{/if}
				</div>
				<Button variant="outline" class="mt-3 min-h-11 w-full gap-2" onclick={onReview}>
					<SearchCheck class="size-4" />
					ตรวจสอบและอนุมัติ
				</Button>
			</VolunteerProfileCard>

			<VolunteerProfileCard title="ทักษะ" icon={Award} tone="sky" action={skillsAction}>
				{#if skillOptions.kind === 'loading'}
					{@render loadingRows()}
				{:else if skillOptions.kind === 'error'}
					<VolunteerProfileLoadError message={skillOptions.message} onRetry={skillOptions.retry} />
				{:else}
					{@const skills = resolveVolunteerSkills(volunteer, skillOptions.data)}
					{@const unresolved = unresolvedSkillValues(volunteer, skillOptions.data)}
					{#if skills.length === 0 && unresolved.length === 0}
						<VolunteerProfileEmpty title="ยังไม่ได้ระบุทักษะ" hint="กดรูปดินสอเพื่อเพิ่มทักษะ" />
					{:else}
						<ul class="space-y-2">
							{#each skills as skill (skill.code)}
								<li class="{ITEM} flex items-center gap-3">
									<span class="min-w-0 flex-1 font-semibold break-words text-[#0F172A]">
										{skill.label}
									</span>
									{#if skill.controlled}
										{@const status = skillVerificationStatus(volunteer, skill.code)}
										<VolunteerProfileChip
											tone={SKILL_TONE[status]}
											label={VERIFICATION_STATUS_LABEL[status]}
										/>
									{/if}
								</li>
							{/each}
							{#each unresolved as value (value)}
								<li class={ITEM}>
									<span class="font-semibold text-[#0F172A]">{value}</span>
									<span class="block text-sm text-[#64748B]">ไม่พบในทะเบียนทักษะ</span>
								</li>
							{/each}
						</ul>
					{/if}
				{/if}
			</VolunteerProfileCard>
		</div>
	</div>
{:else if section === 'work'}
	<VolunteerProfileWork {assignments} {applications} {jobTitles} {today} />
{:else if section === 'account'}
	<VolunteerProfileAccount
		{volunteer}
		{shelterLine}
		{accessStatus}
		{accessLoading}
		error={accountsError}
		{manageHref}
	/>
{:else if section === 'food'}
	{@render foodPanel?.({ volunteer })}
{:else if section === 'log'}
	<!-- Waits for the accounts: a login name from the profile alone is not proof of an account. -->
	{#if accessLoading}
		{@render loadingRows()}
	{:else if accountsError}
		<VolunteerProfileLoadError message={accountsError.message} onRetry={accountsError.retry} />
	{:else if accessStatus.kind === 'none'}
		<VolunteerProfileEmpty
			title="ยังไม่มีประวัติบัญชีและสิทธิ์"
			hint="อาสาคนนี้ยังไม่มีบัญชีผู้ใช้"
		/>
	{:else}
		<EntityHistory
			entityType="user"
			entityId="org.couchdb.user:{accessStatus.loginName}"
			shelterCode={volunteer.shelter_code}
			title="ประวัติบัญชีและสิทธิ์"
		/>
	{/if}
{/if}
