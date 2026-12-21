<script lang="ts">
	/**
	 * Body of one profile topic (#1743), laid out as white cards on the tinted tab panel like the
	 * evacuee profile. It only renders what the page already loaded: every list has its own
	 * loading, error (with retry) and empty state, so an unloaded list is never shown as "none".
	 */
	import Pencil from '@lucide/svelte/icons/pencil';
	import SearchCheck from '@lucide/svelte/icons/search-check';
	import type { Snippet } from 'svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import { Skeleton } from '$lib/components/ui/skeleton/index.js';
	import { formatThaiShortDate, formatThaiTime } from '$lib/utils/date';
	import { isVolunteerMobile } from '../domain/phone';
	import type { JobApplication } from '../domain/job-application.schema';
	import type { SkillOption } from '../domain/skill-catalog';
	import type { ShiftAssignment } from '../domain/shift-assignment.schema';
	import { SHIFT_ASSIGNMENT_STATUS_LABEL } from '../domain/shift-roster';
	import {
		APPLICATION_STATUS_LABEL,
		CHECK_METHOD_LABEL,
		SHIFT_KIND_LABEL,
		checkInHistory,
		resolveVolunteerSkills,
		sortAssignmentsForProfile,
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
	import VolunteerAccountBadge from './volunteer-account-badge.svelte';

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
		onEdit,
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
		onEdit: () => void;
		onReview: () => void;
	} = $props();

	const SOURCE_LABELS: Record<VolunteerSource, string> = {
		public_apply: 'สมัครออนไลน์',
		walk_in: 'Walk-in',
		staff_entry: 'เจ้าหน้าที่บันทึก',
		transfer: 'โอนย้ายจากศูนย์อื่น'
	};

	type Row = [label: string, value: string | null | undefined];

	const personalRows = $derived<Row[]>([
		['ชื่อ-นามสกุล', `${volunteer.first_name} ${volunteer.last_name}`.trim()],
		['ชื่อเล่น', volunteer.nickname],
		['รหัสอาสา', volunteer.volunteer_code],
		['เบอร์โทร', volunteer.phone],
		['อีเมล', volunteer.email]
	]);
	const affiliationRows = $derived<Row[]>([
		['หน่วยงานต้นสังกัด', volunteer.organization],
		['อาชีพ', volunteer.occupation],
		['ประเภทบุคลากร', volunteer.personnel_type === 'staff' ? 'เจ้าหน้าที่ประจำ' : 'อาสาสมัคร'],
		['ช่องทางสมัคร', SOURCE_LABELS[volunteer.source]],
		['สังกัดศูนย์', shelterLine]
	]);

	const identityStatus = $derived(identityVerificationStatus(volunteer));

	function titleOf(jobId: string): string {
		return jobTitles.get(jobId) ?? 'งานอาสาสมัคร';
	}

	function timeRange(a: Pick<ShiftAssignment, 'duty_window'>): string {
		return `${formatThaiTime(a.duty_window.start_ts)}–${formatThaiTime(a.duty_window.end_ts)}`;
	}

	const CARD = 'rounded-2xl border border-[#E2E8F0] bg-white p-4 min-[641px]:p-5';
	const ITEM = 'space-y-1 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-sm';
</script>

{#snippet loadingRows()}
	<div class="space-y-2" role="status" aria-label="กำลังโหลด">
		<Skeleton class="h-16 rounded-xl" />
		<Skeleton class="h-16 rounded-xl" />
		<Skeleton class="h-16 rounded-xl" />
	</div>
{/snippet}

{#snippet errorBox(message: string, retry: () => void)}
	<div
		role="alert"
		class="space-y-2 rounded-xl border border-destructive/20 bg-destructive/5 p-4 text-sm text-destructive"
	>
		<p>โหลดข้อมูลไม่สำเร็จ: {message}</p>
		<Button variant="outline" size="sm" class="min-h-11" onclick={retry}>ลองอีกครั้ง</Button>
	</div>
{/snippet}

{#snippet emptyBox(text: string)}
	<p
		class="rounded-xl border border-dashed border-[#CBD5E1] p-6 text-center text-sm text-[#64748B]"
	>
		{text}
	</p>
{/snippet}

{#snippet cardHeading(title: string, action?: Snippet)}
	<div class="mb-3 flex items-center justify-between gap-2">
		<h3 class="text-base font-bold text-[#0F172A]">{title}</h3>
		{#if action}{@render action()}{/if}
	</div>
{/snippet}

{#snippet editButton()}
	<Button
		variant="ghost"
		size="icon"
		class="size-11 text-[#64748B]"
		aria-label="แก้ไขข้อมูล"
		onclick={onEdit}
	>
		<Pencil class="size-4" />
	</Button>
{/snippet}

{#snippet factList(rows: Row[])}
	<dl class="divide-y divide-[#E2E8F0]">
		{#each rows as [label, value] (label)}
			<div class="flex items-start justify-between gap-4 py-2.5 text-sm">
				<dt class="shrink-0 text-[#64748B]">{label}</dt>
				<dd class="min-w-0 text-right font-semibold break-words text-[#0F172A]">
					{value || '—'}
				</dd>
			</div>
		{/each}
	</dl>
{/snippet}

{#if section === 'general'}
	<div class="grid gap-3 min-[641px]:gap-5 lg:grid-cols-2">
		<section class={CARD}>
			{@render cardHeading('ข้อมูลส่วนตัว', editButton)}
			{@render factList(personalRows)}
			{#if volunteer.phone && !isVolunteerMobile(volunteer.phone)}
				<p
					class="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm font-medium text-amber-900"
				>
					เบอร์ไม่ใช่มือถือ 10 หลัก
				</p>
			{/if}
		</section>
		<section class={CARD}>
			{@render cardHeading('สังกัดและการสมัคร', editButton)}
			{@render factList(affiliationRows)}
		</section>
	</div>
{:else if section === 'skills'}
	<div class="grid gap-3 min-[641px]:gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
		<section class="{CARD} space-y-3 self-start">
			<h3 class="text-base font-bold text-[#0F172A]">ยืนยันตัวตน</h3>
			<p class="text-sm text-[#64748B]">สถานะการตรวจสอบตัวตนของอาสาสมัคร</p>
			<p class="text-lg font-bold text-[#0F172A]">{VERIFICATION_STATUS_LABEL[identityStatus]}</p>
			<Button variant="outline" class="min-h-11 w-full gap-2" onclick={onReview}>
				<SearchCheck class="size-4" />
				ตรวจสอบและอนุมัติ
			</Button>
		</section>
		<section class={CARD}>
			{@render cardHeading('ทักษะที่ระบุ')}
			{#if skillOptions.kind === 'loading'}
				{@render loadingRows()}
			{:else if skillOptions.kind === 'error'}
				{@render errorBox(skillOptions.message, skillOptions.retry)}
			{:else}
				{@const skills = resolveVolunteerSkills(volunteer, skillOptions.data)}
				{@const unresolved = unresolvedSkillValues(volunteer, skillOptions.data)}
				{#if skills.length === 0 && unresolved.length === 0}
					{@render emptyBox('ยังไม่ได้ระบุทักษะ')}
				{:else}
					<ul class="space-y-2">
						{#each skills as skill (skill.code)}
							{@const status = skillVerificationStatus(volunteer, skill.code)}
							<li class="{ITEM} flex items-center gap-3">
								<span aria-hidden="true" class="text-xl">{skill.icon}</span>
								<span class="min-w-0 flex-1">
									<span class="block font-semibold text-[#0F172A]">{skill.label}</span>
									{#if skill.controlled}
										<span class="block text-[#64748B]">
											ทักษะควบคุม · {VERIFICATION_STATUS_LABEL[status]}
										</span>
									{/if}
								</span>
								{#if skill.controlled}
									<Badge
										variant="outline"
										class={status === 'verified'
											? 'border-emerald-200 bg-emerald-50 text-emerald-900'
											: status === 'rejected'
												? 'border-red-200 bg-red-50 text-red-900'
												: 'border-amber-200 bg-amber-50 text-amber-900'}
									>
										{status === 'verified'
											? 'รับรองแล้ว'
											: status === 'rejected'
												? 'ไม่ผ่าน'
												: 'รอรับรอง'}
									</Badge>
								{/if}
							</li>
						{/each}
						{#each unresolved as value (value)}
							<li class={ITEM}>
								<span class="font-semibold text-[#0F172A]">{value}</span>
								<span class="block text-[#64748B]">ไม่พบในทะเบียนทักษะ</span>
							</li>
						{/each}
					</ul>
				{/if}
			{/if}
		</section>
	</div>
{:else if section === 'shifts'}
	<section class={CARD}>
		{#if assignments.kind === 'loading'}
			{@render loadingRows()}
		{:else if assignments.kind === 'error'}
			{@render errorBox(assignments.message, assignments.retry)}
		{:else if assignments.data.length === 0}
			{@render emptyBox('ยังไม่มีกะงาน')}
		{:else}
			<ul class="grid gap-2 lg:grid-cols-2">
				{#each sortAssignmentsForProfile(assignments.data, today) as a (a._id)}
					<li class={ITEM}>
						<div class="flex items-start justify-between gap-2">
							<span class="font-semibold text-[#0F172A]">{titleOf(a.job_id)}</span>
							<Badge variant="outline" class="shrink-0">
								{SHIFT_ASSIGNMENT_STATUS_LABEL[a.status]}
							</Badge>
						</div>
						<p class="text-[#64748B]">
							{formatThaiShortDate(a.date)} · {SHIFT_KIND_LABEL[a.shift]}
							{timeRange(a)}
						</p>
						{#if a.station}
							<p class="text-[#64748B]">จุดปฏิบัติงาน: {a.station}</p>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</section>
{:else if section === 'applications'}
	<section class={CARD}>
		{#if applications.kind === 'loading'}
			{@render loadingRows()}
		{:else if applications.kind === 'error'}
			{@render errorBox(applications.message, applications.retry)}
		{:else if applications.data.length === 0}
			{@render emptyBox('ยังไม่เคยสมัครงาน')}
		{:else}
			<ul class="grid gap-2 lg:grid-cols-2">
				{#each applications.data
					.slice()
					.sort((a, b) => b.created_at.localeCompare(a.created_at)) as app (app._id)}
					<li class={ITEM}>
						<div class="flex items-start justify-between gap-2">
							<span class="font-semibold text-[#0F172A]">{titleOf(app.job_id)}</span>
							<Badge
								variant="outline"
								class="shrink-0 {app.status === 'pending_review'
									? 'border-amber-200 bg-amber-50 text-amber-900'
									: app.status === 'confirmed'
										? 'border-emerald-200 bg-emerald-50 text-emerald-900'
										: ''}"
							>
								{APPLICATION_STATUS_LABEL[app.status]}
							</Badge>
						</div>
						<p class="text-[#64748B]">
							กะ {formatThaiShortDate(app.selected_shift.date)}
							{app.selected_shift.start_time}–{app.selected_shift.end_time}
						</p>
						<p class="text-[#64748B]">สมัครเมื่อ {formatThaiShortDate(app.created_at)}</p>
					</li>
				{/each}
			</ul>
		{/if}
	</section>
{:else if section === 'checkins'}
	<section class={CARD}>
		{#if assignments.kind === 'loading'}
			{@render loadingRows()}
		{:else if assignments.kind === 'error'}
			{@render errorBox(assignments.message, assignments.retry)}
		{:else}
			{@const history = checkInHistory(assignments.data)}
			{#if history.length === 0}
				{@render emptyBox('ยังไม่มีประวัติเช็คอิน')}
			{:else}
				<ul class="grid gap-2 lg:grid-cols-2">
					{#each history as a (a._id)}
						<li class={ITEM}>
							<p class="font-semibold text-[#0F172A]">{titleOf(a.job_id)}</p>
							<p class="text-[#64748B]">
								{formatThaiShortDate(a.date)} · เข้า {formatThaiTime(a.check_in_at)}
								· {a.check_out_at ? `ออก ${formatThaiTime(a.check_out_at)}` : 'ยังไม่เช็คเอาต์'}
							</p>
							<p class="text-[#64748B]">{CHECK_METHOD_LABEL[a.check_in_method]}</p>
						</li>
					{/each}
				</ul>
			{/if}
		{/if}
	</section>
{:else if section === 'access'}
	<section class="{CARD} space-y-3">
		{#if accessLoading}
			<Skeleton class="h-20 rounded-xl" />
		{:else}
			<VolunteerAccountBadge status={accessStatus} testId="profile-account-status" />
		{/if}
		<p class="text-sm text-[#64748B]">
			ออกสิทธิ์หรือแก้สิทธิ์ใช้งานระบบได้ที่ปุ่ม "การดำเนินการ" ในหน้าโปรไฟล์
		</p>
	</section>
{/if}
