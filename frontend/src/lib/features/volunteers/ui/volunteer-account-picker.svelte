<script lang="ts">
	/**
	 * The volunteer half of "เพิ่มผู้ใช้ใหม่" (CR-221 decision log 2026-12-23): a volunteer's account
	 * comes from their profile, so staff pick the shelter and the person instead of typing them. The
	 * list says who is verified; giving access is the same dialog as on the volunteers page.
	 */
	import { resolve } from '$app/paths';
	import BadgeCheck from '@lucide/svelte/icons/badge-check';
	import Clock from '@lucide/svelte/icons/clock';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import SearchCheck from '@lucide/svelte/icons/search-check';
	import CircleX from '@lucide/svelte/icons/circle-x';
	import Users from '@lucide/svelte/icons/users';
	import { isSystemAdmin } from '$lib/auth/roles';
	import { authStore } from '$lib/stores/auth.svelte';
	import { errorMessage } from '$lib/utils/errors';
	import { useShelters } from '$lib/features/shelters';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Combobox } from '$lib/components/ui/combobox/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { useShelterVolunteerAccounts, useVolunteers } from '../application/queries';
	import { identityVerificationStatus, type VerificationStatus } from '../domain/verification';
	import { volunteerAccessStatus } from '../domain/volunteer-access-status';
	import type { Volunteer } from '../domain/volunteer.schema';
	import VolunteerAccessDialog from './volunteer-access-dialog.svelte';
	import VolunteerAccountBadge from './volunteer-account-badge.svelte';
	import VolunteerQualificationDialog from './volunteer-qualification-dialog.svelte';

	let {
		lockedShelterCode,
		usersBase
	}: {
		/** The one shelter this page works in; without it the caller (SA) picks one. */
		lockedShelterCode?: string;
		/** Where an existing account is managed. */
		usersBase: '/back-office/users' | '/system-management/users';
	} = $props();

	const sheltersQuery = useShelters();
	let pickedShelter = $state('');
	let volunteerId = $state('');
	let accessOpen = $state(false);
	let verifyOpen = $state(false);

	const shelterCode = $derived(lockedShelterCode ?? pickedShelter);
	const shelter = $derived((sheltersQuery.data ?? []).find((s) => s.code === shelterCode));
	const shelterLine = $derived(shelter?.name ?? shelterCode);
	const shelterItems = $derived(
		(sheltersQuery.data ?? [])
			.map((s) => ({
				value: s.code,
				label: s.name,
				province: s.province,
				keywords: [s.code]
			}))
			.sort((a, b) => a.label.localeCompare(b.label, 'th'))
	);

	const volunteersQuery = useVolunteers(
		undefined,
		() => shelterCode || undefined,
		() => Boolean(shelterCode)
	);
	const accountsQuery = useShelterVolunteerAccounts(
		() => shelterCode,
		() => Boolean(shelterCode)
	);

	// Read both on every pass: a query only reports the fields someone has read, so accounts that
	// arrive before a person is picked would otherwise never show up.
	const ready = $derived.by(() => {
		const volunteers = volunteersQuery.data;
		const accounts = accountsQuery.data;
		return Boolean(shelterCode && volunteers && accounts);
	});

	const nameOf = (v: Volunteer) => `${v.first_name} ${v.last_name}`.trim();
	/** Verified people first: they are the ones who can be given access right away. */
	const volunteerItems = $derived(
		(volunteersQuery.data ?? [])
			.filter((v) => !v.merged_into)
			.map((v) => ({
				value: v._id,
				label: nameOf(v),
				keywords: [v.volunteer_code, v.nickname ?? '', v.phone ?? ''].filter(Boolean),
				volunteer: v,
				identity: identityVerificationStatus(v)
			}))
			.sort(
				(a, b) =>
					Number(b.identity === 'verified') - Number(a.identity === 'verified') ||
					a.label.localeCompare(b.label, 'th')
			)
	);
	const selected = $derived(volunteerItems.find((i) => i.value === volunteerId));
	const status = $derived(
		selected ? volunteerAccessStatus(selected.volunteer, accountsQuery.data) : null
	);
	const isSA = $derived(isSystemAdmin(authStore.user?.roles ?? []));

	const loadError = $derived(volunteersQuery.error ?? accountsQuery.error);
	const controlClass = 'h-11 w-full bg-white px-3 text-sm';
</script>

{#snippet identityBadge(identity: VerificationStatus)}
	{#if identity === 'verified'}
		<Badge
			variant="outline"
			class="shrink-0 gap-1 border-emerald-300 bg-emerald-50 text-emerald-800"
		>
			<BadgeCheck class="size-3" />
			ยืนยันตัวตนแล้ว
		</Badge>
	{:else if identity === 'rejected'}
		<Badge variant="outline" class="shrink-0 gap-1 border-red-300 bg-red-50 text-red-800">
			<CircleX class="size-3" />
			ไม่ผ่านการยืนยันตัวตน
		</Badge>
	{:else}
		<Badge variant="outline" class="shrink-0 gap-1 border-amber-300 bg-amber-50 text-amber-900">
			<Clock class="size-3" />
			ยังไม่ยืนยันตัวตน
		</Badge>
	{/if}
{/snippet}

<div class="space-y-4 rounded-xl border border-slate-200 bg-slate-50/50 p-4">
	<div>
		<h4 class="flex items-center gap-2 text-sm font-bold text-slate-700">
			<Users class="size-4 text-domain-volunteer-strong" />
			เลือกอาสาสมัครที่จะออกสิทธิ์ให้
		</h4>
		<p class="mt-1 text-xs text-muted-foreground">
			ชื่อและเบอร์โทรศัพท์มาจากโปรไฟล์อาสาสมัคร ต้องยืนยันตัวตนในศูนย์นี้แล้วจึงออกสิทธิ์ได้
		</p>
	</div>

	{#if lockedShelterCode}
		<div class="space-y-1.5">
			<p class="text-sm font-bold">ศูนย์พักพิง</p>
			<p class="rounded-md border border-input bg-slate-50 p-3 text-sm font-medium">
				{shelterLine}
				{#if shelter}<span class="font-normal text-muted-foreground">({shelterCode})</span>{/if}
			</p>
		</div>
	{:else}
		<div class="space-y-1.5">
			<Label for="volunteer-picker-shelter" class="font-bold">
				ศูนย์พักพิง <span class="text-red-500">*</span>
			</Label>
			<Combobox
				items={shelterItems}
				bind:value={pickedShelter}
				onValueChange={() => (volunteerId = '')}
				placeholder={sheltersQuery.isLoading ? 'กำลังโหลดรายชื่อศูนย์...' : 'เลือกศูนย์พักพิง'}
				searchPlaceholder="ค้นหาจากชื่อหรือรหัสศูนย์..."
				emptyText="ไม่พบศูนย์พักพิง"
				disabled={sheltersQuery.isLoading}
				controlProps={{ id: 'volunteer-picker-shelter' }}
				class={controlClass}
			>
				{#snippet children({ item })}
					<div class="flex min-w-0 flex-col">
						<span class="truncate text-sm font-medium">{item.label}</span>
						<span class="truncate text-xs text-muted-foreground">
							{item.value}{item.province ? ` · จ.${item.province}` : ''}
						</span>
					</div>
				{/snippet}
			</Combobox>
		</div>
	{/if}

	<div class="space-y-1.5">
		<Label for="volunteer-picker-person" class="font-bold">
			อาสาสมัคร <span class="text-red-500">*</span>
		</Label>
		<Combobox
			items={volunteerItems}
			bind:value={volunteerId}
			placeholder={!shelterCode
				? 'เลือกศูนย์พักพิงก่อน'
				: ready
					? 'ค้นหาและเลือกอาสาสมัคร'
					: loadError
						? 'โหลดรายชื่ออาสาสมัครไม่สำเร็จ'
						: 'กำลังโหลดรายชื่ออาสาสมัคร...'}
			searchPlaceholder="ค้นหาจากชื่อ เบอร์โทรศัพท์ หรือรหัสอาสา..."
			emptyText="ไม่พบอาสาสมัครในศูนย์นี้"
			disabled={!ready}
			controlProps={{ id: 'volunteer-picker-person' }}
			class={controlClass}
		>
			{#snippet children({ item })}
				<div class="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-1">
					<div class="flex min-w-0 flex-col">
						<span class="truncate text-sm font-medium">{item.label}</span>
						<span class="truncate text-xs text-muted-foreground">
							{item.volunteer.volunteer_code}{item.volunteer.phone
								? ` · ${item.volunteer.phone}`
								: ''}
						</span>
					</div>
					{@render identityBadge(item.identity)}
				</div>
			{/snippet}
		</Combobox>
		{#if loadError}
			<p role="alert" class="text-sm font-medium text-destructive">{errorMessage(loadError)}</p>
		{/if}
	</div>

	{#if selected && status}
		<div
			data-testid="picked-volunteer"
			class="space-y-3 rounded-xl border border-domain-volunteer-border bg-white p-4"
		>
			<div class="flex flex-wrap items-start justify-between gap-2">
				<div class="min-w-0">
					<p class="font-semibold break-words text-foreground">{selected.label}</p>
					<p class="text-xs text-muted-foreground">
						{selected.volunteer.volunteer_code} · {selected.volunteer.phone ?? 'ไม่มีเบอร์โทรศัพท์'}
						{#if selected.volunteer.organization}· {selected.volunteer.organization}{/if}
					</p>
				</div>
				{@render identityBadge(selected.identity)}
			</div>
			{#if ready}
				<VolunteerAccountBadge {status} testId="picked-volunteer-account" />
				{#if status.kind !== 'none'}
					{#if status.kind === 'lapsed' && !isSA}
						<p class="text-sm text-muted-foreground">
							ให้ผู้ประสานงานอาสาสมัครออกสิทธิ์อีกครั้ง หรือผู้ดูแลระบบจัดการบัญชี
						</p>
					{:else}
						<Button
							variant="outline"
							class="h-11 w-full gap-1.5 sm:w-auto"
							href={resolve(
								`${usersBase}/${encodeURIComponent(status.loginName)}` as '/back-office/users'
							)}
						>
							<KeyRound class="size-4" />
							จัดการบัญชีผู้ใช้
						</Button>
					{/if}
				{:else if selected.volunteer.status === 'inactive'}
					<p class="text-sm text-muted-foreground">
						โปรไฟล์นี้ปิดใช้งานอยู่ เปิดใช้งานอีกครั้งที่หน้าอาสาสมัครก่อนจึงจะออกสิทธิ์ได้
					</p>
				{:else if selected.identity !== 'verified'}
					<Button
						class="h-11 w-full gap-1.5 bg-amber-600 text-white hover:bg-amber-700 sm:w-auto"
						onclick={() => (verifyOpen = true)}
					>
						<SearchCheck class="size-4" />
						ยืนยันตัวตนก่อนออกสิทธิ์
					</Button>
				{:else}
					<Button
						class="h-11 w-full gap-1.5 bg-primary-dark text-white hover:bg-primary-dark/90 sm:w-auto"
						onclick={() => (accessOpen = true)}
					>
						<KeyRound class="size-4" />
						เลือกตำแหน่งและออกสิทธิ์
					</Button>
				{/if}
			{/if}
		</div>
		<VolunteerAccessDialog bind:open={accessOpen} volunteer={selected.volunteer} {shelterLine} />
		<VolunteerQualificationDialog
			bind:open={verifyOpen}
			volunteer={selected.volunteer}
			{shelterLine}
		/>
	{/if}
</div>
