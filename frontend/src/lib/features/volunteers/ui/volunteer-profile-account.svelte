<script lang="ts">
	/**
	 * "บัญชีหลังบ้าน" of the volunteer profile (#1743): the login and the roles it holds in this
	 * shelter. Giving, changing and revoking access stays in `volunteer-access-actions`, which
	 * keeps its own permission checks.
	 */
	import KeyRound from '@lucide/svelte/icons/key-round';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import { Skeleton } from '$lib/components/ui/skeleton/index.js';
	import { formatThaiMediumDate } from '$lib/utils/date';
	import type { VolunteerAccessStatus } from '../domain/volunteer-access-status';
	import type { Volunteer } from '../domain/volunteer.schema';
	import VolunteerAccessActions from './volunteer-access-actions.svelte';
	import VolunteerAccountBadge from './volunteer-account-badge.svelte';
	import VolunteerProfileCard from './volunteer-profile-card.svelte';
	import VolunteerProfileChip from './volunteer-profile-chip.svelte';
	import VolunteerProfileEmpty from './volunteer-profile-empty.svelte';
	import VolunteerProfileLoadError from './volunteer-profile-load-error.svelte';

	let {
		volunteer,
		shelterLine,
		accessStatus,
		accessLoading,
		error,
		manageHref
	}: {
		volunteer: Volunteer;
		shelterLine: string;
		accessStatus: VolunteerAccessStatus;
		accessLoading: boolean;
		/** The accounts did not load: say so instead of "no account" or "no role". */
		error: { message: string; retry: () => void } | null;
		/** The account form inside this profile. */
		manageHref: string;
	} = $props();

	/** `null` while the roles are not known, which is not the same as holding none. */
	const roles = $derived(
		accessStatus.kind === 'active' || accessStatus.kind === 'deactivated' ? accessStatus.roles : []
	);
</script>

{#if accessLoading}
	<Skeleton class="h-40 rounded-xl" />
{:else if error}
	<VolunteerProfileCard title="บัญชีผู้ใช้" icon={KeyRound} tone="violet">
		<VolunteerProfileLoadError
			title="โหลดข้อมูลบัญชีไม่สำเร็จ"
			message={error.message}
			onRetry={error.retry}
		/>
	</VolunteerProfileCard>
{:else}
	<section
		class="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-xl border border-[#E2E8F0] bg-white p-4 min-[641px]:rounded-2xl min-[641px]:p-5"
		aria-label="บัญชีผู้ใช้"
	>
		<div class="flex min-w-0 flex-[1_1_280px] items-center gap-3">
			<span
				class="grid size-12 shrink-0 place-items-center rounded-xl bg-[#124481] text-xl font-bold text-white"
				aria-hidden="true"
			>
				{#if accessStatus.kind === 'none'}
					<KeyRound class="size-5" />
				{:else}
					{accessStatus.loginName.charAt(0).toUpperCase()}
				{/if}
			</span>
			<div class="min-w-0 space-y-1">
				<h3 class="text-lg leading-snug font-bold break-words text-[#0F172A]">
					{#if accessStatus.kind === 'none'}
						บัญชีผู้ใช้
					{:else}
						<span class="sr-only">ชื่อผู้ใช้</span>
						{accessStatus.loginName}
					{/if}
				</h3>
				{#if accessStatus.kind === 'active'}
					<!-- The roles have their own card, so the badge's role chips would say it twice. -->
					<VolunteerProfileChip tone="success" label="ใช้งานได้" />
				{:else}
					<VolunteerAccountBadge
						status={accessStatus}
						showLogin={false}
						testId="profile-account-status"
					/>
				{/if}
			</div>
		</div>
		<VolunteerAccessActions
			{volunteer}
			status={accessStatus}
			{shelterLine}
			manage={{ href: manageHref }}
			class="max-[640px]:w-full [&_:is(a,button)]:min-h-11 [&_:is(a,button)]:px-4 [&_:is(a,button)]:text-sm"
		/>
	</section>

	<VolunteerProfileCard title="สิทธิ์ตำแหน่งในศูนย์นี้" icon={ShieldCheck} tone="violet">
		{#if roles === null}
			<VolunteerProfileEmpty title="ยังไม่ทราบสิทธิ์ตำแหน่งในศูนย์นี้" />
		{:else if roles.length === 0}
			<VolunteerProfileEmpty title="ไม่มีสิทธิ์ตำแหน่งในศูนย์นี้" />
		{:else}
			<ul class="space-y-2">
				{#each roles as role (role.role)}
					<li class="flex items-center gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
						<span class="min-w-0 flex-1">
							<span class="block font-semibold break-words text-[#0F172A]">{role.label}</span>
							<span class="block text-sm text-[#64748B]">
								{role.expiresAt ? `ถึง ${formatThaiMediumDate(role.expiresAt)}` : 'ไม่มีวันหมดอายุ'}
							</span>
						</span>
						<VolunteerProfileChip
							tone={accessStatus.kind === 'active' ? 'success' : 'neutral'}
							label={accessStatus.kind === 'active' ? 'ใช้งานอยู่' : 'บัญชีปิดอยู่'}
						/>
					</li>
				{/each}
			</ul>
		{/if}
	</VolunteerProfileCard>
{/if}
