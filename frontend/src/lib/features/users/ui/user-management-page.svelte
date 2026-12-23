<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import { authStore } from '$lib/stores/auth.svelte';
	import { resolveManagedShelterCode } from '$lib/db/shelter';
	import {
		isAppSystemAdmin,
		isSystemAdmin,
		isShelterManager,
		roleDisplayLabel,
		shelterCodesFromRoles,
		parseCompoundCapability,
		SA_GRANTABLE_CAPABILITIES,
		SYSTEM_ADMIN,
		SHELTER_MANAGER
	} from '$lib/auth/roles';
	import UserList from './user-list.svelte';
	import { useUsers, useDeleteUser } from '../application/queries';
	import {
		adminResetPassword,
		getStaffCard,
		rotateStaffCard,
		unlinkGoogleMfa,
		unlinkThaidMfa,
		type StaffCardForPrint,
		type UserSummary
	} from '../data/users.api';
	import StaffCardView from './staff-card-view.svelte';
	import { Textarea } from '$lib/components/ui/textarea/index.js';
	import { DELETE_REASON_MAX, deleteReasonError } from '../domain/delete-reason';
	import { usersKeys } from '../application/queries';
	import { usersListBaseFromPathname, withUsersView } from '../domain/user-edit-path';
	import UserPlus from '@lucide/svelte/icons/user-plus';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import Copy from '@lucide/svelte/icons/copy';
	import Check from '@lucide/svelte/icons/check';
	import ShieldAlert from '@lucide/svelte/icons/shield-alert';
	import Unlink from '@lucide/svelte/icons/unlink';
	import RotateCw from '@lucide/svelte/icons/rotate-cw';
	import StaffPageShell from '$lib/components/staff-page-shell.svelte';
	import { spatial } from '$lib/tokens';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import * as Select from '$lib/components/ui/select/index.js';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import * as AlertDialog from '$lib/components/ui/alert-dialog/index.js';
	import PaginationControls from '$lib/components/pagination-controls.svelte';
	import { useQueryClient } from '@tanstack/svelte-query';
	import { useShelters } from '$lib/features/shelters';
	import { ServiceRequestError } from '$lib/api/service';

	let {
		lockedShelterCode,
		compact = false
	}: {
		/** When set, list and forms are scoped to this shelter — no picker. */
		lockedShelterCode?: string;
		/** Embedded in shelter settings: smaller heading so it doesn't clash. */
		compact?: boolean;
	} = $props();

	const roles = $derived(authStore.user?.roles ?? []);
	const isSA = $derived(isSystemAdmin(roles));
	// The shelter being worked in (selected shelter first), not the first `shelter:` role (#477).
	const activeShelterCode = $derived(resolveManagedShelterCode());
	const effectiveLock = $derived(
		lockedShelterCode || (!isSA ? (activeShelterCode ?? undefined) : undefined)
	);
	// Sent as `?shelter_code=`: the BFF checks the manager role there. SA names none.
	const requestShelter = $derived(isSA ? undefined : effectiveLock);

	const queryClient = useQueryClient();
	const usersQuery = useUsers(
		() => true,
		() => requestShelter
	);
	const deleteMutation = useDeleteUser();
	const sheltersQuery = useShelters();

	let deleteDialogOpen = $state(false);
	/** #1681 FR-18 — required before the delete button works. */
	let deleteReason = $state('');
	const deleteReasonInvalid = $derived(deleteReasonError(deleteReason) !== null);
	let resetDialogOpen = $state(false);
	let resetResultDialogOpen = $state(false);
	let unlinkMfaDialogOpen = $state(false);
	let unlinkMfaProvider = $state<'google' | 'thaid'>('google');

	const PAGE_SIZE = 10;
	let currentPage = $state(1);

	// draft (bound to inputs)
	let queryDraft = $state('');
	let shelterDraft = $state('');
	let roleDraft = $state('');
	let typeDraft = $state('');

	// applied (used by filteredUsers)
	let queryFilter = $state('');
	let shelterFilter = $state('');
	let roleFilter = $state('');
	let typeFilter = $state('');

	let selectedUser = $state<UserSummary | null>(null);
	let userToDelete = $state<string | null>(null);
	let temporaryPassword = $state<string | null>(null);
	let copied = $state(false);
	let resetting = $state(false);
	let unlinkingMfa = $state(false);

	let staffCardDialogOpen = $state(false);
	let rotateConfirmOpen = $state(false);
	let staffCardUser = $state<UserSummary | null>(null);
	let staffCard = $state<StaffCardForPrint | null>(null);
	let staffCardLoading = $state(false);
	let staffCardMissingMessage = $state<string | null>(null);
	let rotating = $state(false);

	const shelterFilterOptions = $derived([
		{ value: '', label: 'ทั้งหมด' },
		...(sheltersQuery.data ?? []).map((s) => ({
			value: s.code,
			label: `${s.code} — ${s.name}`
		}))
	]);

	const roleFilterOptions = [
		{ value: '', label: 'ทั้งหมด' },
		...SA_GRANTABLE_CAPABILITIES.map((cap) => ({
			value: cap,
			label: roleDisplayLabel(cap)
		}))
	];

	const typeFilterOptions = [
		{ value: '', label: 'ทั้งหมด' },
		{ value: 'staff', label: 'เจ้าหน้าที่' },
		{ value: 'volunteer', label: 'อาสาสมัคร' }
	];

	function applyFilters() {
		queryFilter = queryDraft;
		shelterFilter = shelterDraft;
		roleFilter = roleDraft;
		typeFilter = typeDraft;
		currentPage = 1;
	}

	/** Match bare or compound capability — do not use hasStaffCapability (SA would match all). */
	function userMatchesRoleFilter(userRoles: readonly string[], filter: string): boolean {
		if (!filter) return true;
		if (filter === SYSTEM_ADMIN) return isAppSystemAdmin(userRoles);
		if (filter === SHELTER_MANAGER) return isShelterManager(userRoles);
		if (userRoles.includes(filter)) return true;
		return userRoles.some((r) => parseCompoundCapability(r)?.capability === filter);
	}

	function editHref(user: UserSummary): string {
		const listBase = usersListBaseFromPathname(page.url.pathname);
		const from = withUsersView(page.url.pathname, page.url.search);
		const path =
			listBase === '/system-management/users'
				? resolve(`/system-management/users/${encodeURIComponent(user.name)}`)
				: resolve(`/back-office/users/${encodeURIComponent(user.name)}`);
		return `${path}?from=${encodeURIComponent(from)}`;
	}

	function goCreate() {
		const listBase = usersListBaseFromPathname(page.url.pathname);
		const from = withUsersView(page.url.pathname, page.url.search);
		if (listBase === '/system-management/users') {
			void goto(
				resolve(
					`/system-management/users/new?from=${encodeURIComponent(from)}` as '/system-management/users/new'
				)
			);
		} else {
			void goto(
				resolve(
					`/back-office/users/new?from=${encodeURIComponent(from)}` as '/back-office/users/new'
				)
			);
		}
	}

	function confirmDelete(name: string) {
		userToDelete = name;
		deleteReason = '';
		deleteDialogOpen = true;
	}

	function handleDelete() {
		if (!userToDelete) return;
		const reasonError = deleteReasonError(deleteReason);
		if (reasonError) {
			toast.error(reasonError);
			return;
		}
		deleteMutation.mutate(
			{ name: userToDelete, reason: deleteReason.trim(), shelterCode: requestShelter },
			{
				onSuccess: () => {
					toast.success(`ลบผู้ใช้งาน "${userToDelete}" สำเร็จ`);
					deleteDialogOpen = false;
					userToDelete = null;
					deleteReason = '';
				},
				onError: (err: Error) => toast.error(err.message)
			}
		);
	}

	function handleOpenReset(user: UserSummary) {
		selectedUser = user;
		resetDialogOpen = true;
	}

	function handleOpenUnlinkMfa(user: UserSummary, provider: 'google' | 'thaid' = 'google') {
		selectedUser = user;
		unlinkMfaProvider = provider;
		unlinkMfaDialogOpen = true;
	}

	async function handleConfirmUnlinkMfa() {
		if (!selectedUser) return;
		unlinkingMfa = true;
		try {
			if (unlinkMfaProvider === 'thaid') {
				await unlinkThaidMfa(selectedUser.name, requestShelter);
				toast.success(`ถอด ThaID MFA ของ "${selectedUser.name}" แล้ว`);
			} else {
				await unlinkGoogleMfa(selectedUser.name, requestShelter);
				toast.success(`ถอด Google MFA ของ "${selectedUser.name}" แล้ว`);
			}
			unlinkMfaDialogOpen = false;
			selectedUser = null;
			await queryClient.invalidateQueries({ queryKey: usersKeys.all });
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'ถอด MFA ไม่สำเร็จ');
		} finally {
			unlinkingMfa = false;
		}
	}

	async function handleOpenStaffCard(user: UserSummary) {
		staffCardUser = user;
		staffCard = null;
		staffCardMissingMessage = null;
		staffCardLoading = true;
		staffCardDialogOpen = true;
		try {
			const card = await getStaffCard(user.name, requestShelter);
			if (staffCardUser?.name === user.name) staffCard = card;
		} catch (err) {
			if (staffCardUser?.name !== user.name) return;
			if (err instanceof ServiceRequestError && err.status === 404) {
				staffCardMissingMessage = err.message;
			} else {
				staffCardDialogOpen = false;
				toast.error(err instanceof Error ? err.message : 'ไม่สามารถเปิดบัตรเจ้าหน้าที่ได้');
			}
		} finally {
			if (staffCardUser?.name === user.name) staffCardLoading = false;
		}
	}

	function requestRotate() {
		if (staffCard) rotateConfirmOpen = true;
		else void handleRotate();
	}

	async function handleRotate() {
		if (!staffCardUser) return;
		const target = staffCardUser;
		rotating = true;
		try {
			const card = await rotateStaffCard(target.name, requestShelter);
			rotateConfirmOpen = false;
			if (staffCardUser?.name === target.name) {
				staffCard = card;
				staffCardMissingMessage = null;
			}
			toast.success(
				`ออก QR ใหม่ให้ "${target.display_name ?? target.name}" แล้ว บัตรเดิมใช้ไม่ได้`
			);
			await queryClient.invalidateQueries({ queryKey: usersKeys.all });
		} catch (err) {
			rotateConfirmOpen = false;
			toast.error(err instanceof Error ? err.message : 'ออก QR ใหม่ไม่สำเร็จ');
		} finally {
			rotating = false;
		}
	}

	const staffCardShelterName = $derived(
		effectiveLock ? (sheltersQuery.data?.find((s) => s.code === effectiveLock)?.name ?? null) : null
	);

	async function handleConfirmReset() {
		if (!selectedUser) return;
		resetting = true;
		try {
			const res = await adminResetPassword(selectedUser.name, requestShelter);
			temporaryPassword = res.temporary_password;
			resetDialogOpen = false;
			resetResultDialogOpen = true;
			toast.success(`รีเซ็ตรหัสผ่านของ "${selectedUser.name}" เรียบร้อยแล้ว`);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'ไม่สามารถรีเซ็ตรหัสผ่านได้');
		} finally {
			resetting = false;
		}
	}

	async function copyPassword() {
		if (!temporaryPassword) return;
		await navigator.clipboard.writeText(temporaryPassword);
		copied = true;
		toast.success('คัดลอกรหัสผ่านชั่วคราวแล้ว');
		setTimeout(() => (copied = false), 2500);
	}

	const deletingIsSa = $derived(
		Boolean(
			userToDelete &&
			usersQuery.data?.some((u) => u.name === userToDelete && isAppSystemAdmin(u.roles))
		)
	);

	const filteredUsers = $derived(
		usersQuery.data?.filter((u: UserSummary) => {
			if (effectiveLock && !shelterCodesFromRoles(u.roles).includes(effectiveLock)) return false;

			if (
				!effectiveLock &&
				shelterFilter &&
				!shelterCodesFromRoles(u.roles).includes(shelterFilter)
			) {
				return false;
			}

			const q = queryFilter.trim();
			if (q) {
				const qLower = q.toLowerCase();
				const matchesUsername = u.name.toLowerCase().includes(qLower);
				const matchesPhone = Boolean(u.phone?.includes(q));
				const matchesDisplayName = (u.display_name ?? '').toLowerCase().includes(qLower);
				if (!matchesUsername && !matchesPhone && !matchesDisplayName) return false;
			}

			if (!userMatchesRoleFilter(u.roles, roleFilter)) return false;

			if (typeFilter) {
				const personnelType = u.personnel_type ?? 'staff';
				if (personnelType !== typeFilter) return false;
			}

			return true;
		}) ?? []
	);

	const totalPages = $derived(Math.max(1, Math.ceil(filteredUsers.length / PAGE_SIZE)));
	const pagedUsers = $derived(
		filteredUsers.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)
	);

	$effect(() => {
		const normalizedPage = Math.max(1, Math.min(currentPage, totalPages));
		if (currentPage !== normalizedPage) currentPage = normalizedPage;
	});
</script>

{#snippet userFiltersAndTable()}
	<div class={spatial.container.staffPageCard}>
		<form
			class="border-b border-slate-200/80 p-4 sm:p-6"
			onsubmit={(e) => {
				e.preventDefault();
				applyFilters();
			}}
		>
			<div
				class={[
					'grid w-full grid-cols-1 gap-3 sm:grid-cols-2',
					!effectiveLock ? 'lg:grid-cols-5' : 'lg:grid-cols-4'
				]}
			>
				<div class="w-full min-w-0 space-y-2 sm:col-span-2">
					<label for="user-query-filter" class="text-xs font-semibold text-foreground">ค้นหา</label>
					<Input
						id="user-query-filter"
						type="search"
						placeholder="ชื่อผู้ใช้ เบอร์โทร หรือชื่อ-สกุล"
						bind:value={queryDraft}
						class="h-11 min-h-11 rounded-xl border-input bg-background px-3 shadow-xs"
					/>
				</div>

				{#if !effectiveLock}
					<div class="w-full min-w-0 space-y-2">
						<label for="user-shelter-filter" class="text-xs font-semibold text-foreground"
							>ศูนย์พักพิง</label
						>
						<Select.Root type="single" bind:value={shelterDraft}>
							<Select.Trigger
								id="user-shelter-filter"
								class="h-11 min-h-11 w-full min-w-0 rounded-xl border-input bg-background px-3 shadow-xs data-[size=default]:h-11"
								aria-label="ศูนย์พักพิง"
							>
								<span class="truncate">
									{shelterFilterOptions.find((option) => option.value === shelterDraft)?.label ??
										'ทั้งหมด'}
								</span>
							</Select.Trigger>
							<Select.Content>
								{#each shelterFilterOptions as option (option.value)}
									<Select.Item value={option.value} label={option.label} />
								{/each}
							</Select.Content>
						</Select.Root>
					</div>
				{/if}

				<div class="w-full min-w-0 space-y-2">
					<label for="user-role-filter" class="text-xs font-semibold text-foreground">บทบาท</label>
					<Select.Root type="single" bind:value={roleDraft}>
						<Select.Trigger
							id="user-role-filter"
							class="h-11 min-h-11 w-full min-w-0 rounded-xl border-input bg-background px-3 shadow-xs data-[size=default]:h-11"
							aria-label="บทบาท"
						>
							<span class="truncate">
								{roleFilterOptions.find((option) => option.value === roleDraft)?.label ?? 'ทั้งหมด'}
							</span>
						</Select.Trigger>
						<Select.Content>
							{#each roleFilterOptions as option (option.value)}
								<Select.Item value={option.value} label={option.label} />
							{/each}
						</Select.Content>
					</Select.Root>
				</div>

				<div class="w-full min-w-0 space-y-2">
					<label for="user-type-filter" class="text-xs font-semibold text-foreground">ประเภท</label>
					<Select.Root type="single" bind:value={typeDraft}>
						<Select.Trigger
							id="user-type-filter"
							class="h-11 min-h-11 w-full min-w-0 rounded-xl border-input bg-background px-3 shadow-xs data-[size=default]:h-11"
							aria-label="ประเภท"
						>
							<span class="truncate">
								{typeFilterOptions.find((option) => option.value === typeDraft)?.label ?? 'ทั้งหมด'}
							</span>
						</Select.Trigger>
						<Select.Content>
							{#each typeFilterOptions as option (option.value)}
								<Select.Item value={option.value} label={option.label} />
							{/each}
						</Select.Content>
					</Select.Root>
				</div>
			</div>

			<div class="mt-3 flex justify-end">
				<Button
					type="submit"
					class="btn-primary-brand h-11 w-full rounded-xl px-6 font-semibold sm:w-auto"
				>
					ค้นหา
				</Button>
			</div>
		</form>

		{#if usersQuery.isLoading}
			<div class="p-8 text-center text-sm text-muted-foreground">กำลังโหลดข้อมูลผู้ใช้งาน...</div>
		{:else if usersQuery.isError}
			<div class="p-8 text-center text-sm text-destructive">
				Error: {usersQuery.error?.message}
			</div>
		{:else}
			<UserList
				users={pagedUsers}
				{isSA}
				{editHref}
				ondelete={confirmDelete}
				onresetpassword={handleOpenReset}
				onstaffcard={handleOpenStaffCard}
				onunlinkmfa={handleOpenUnlinkMfa}
				pending={deleteMutation.isPending || unlinkingMfa}
			/>
			<PaginationControls
				bind:page={currentPage}
				count={filteredUsers.length}
				perPage={PAGE_SIZE}
			/>
		{/if}
	</div>
{/snippet}

{#if compact}
	<div class="max-w-none">
		<div class="mb-4 flex flex-col items-stretch justify-between gap-4 sm:flex-row sm:items-center">
			<div class="flex min-w-0 items-center gap-4">
				<div class="shrink-0 text-blue-900/80">
					<UserPlus class="h-6 w-6" />
				</div>
				<div class="min-w-0">
					<h2 class="text-lg font-bold">จัดการผู้ใช้งานและสิทธิ์</h2>
					<p class="mt-1 text-sm text-muted-foreground">เพิ่ม แก้ไข และกำหนดสิทธิ์ผู้ใช้งาน</p>
				</div>
			</div>

			<Button
				class="btn-primary-brand w-full shrink-0 rounded-lg px-5 py-5 font-semibold sm:w-auto"
				onclick={goCreate}
			>
				<span class="mr-2">+</span> เพิ่มผู้ใช้ใหม่
			</Button>
		</div>

		{@render userFiltersAndTable()}
	</div>
{:else}
	<StaffPageShell
		title="จัดการผู้ใช้งานและสิทธิ์"
		description="เพิ่ม แก้ไข และกำหนดสิทธิ์ผู้ใช้งาน"
	>
		{#snippet actions()}
			<Button
				class="btn-primary-brand shrink-0 rounded-lg px-5 py-5 font-semibold"
				onclick={goCreate}
			>
				<span class="mr-2">+</span> เพิ่มผู้ใช้ใหม่
			</Button>
		{/snippet}

		{@render userFiltersAndTable()}
	</StaffPageShell>
{/if}

<!-- Unlink MFA Confirmation Dialog -->
<Dialog.Root bind:open={unlinkMfaDialogOpen}>
	<Dialog.Content class="rounded-2xl p-6 sm:max-w-[440px]">
		<Dialog.Header>
			<Dialog.Title class="flex items-center gap-2 text-lg font-bold text-red-700">
				<Unlink class="size-5" /> ถอดการผูก {unlinkMfaProvider === 'thaid' ? 'ThaID' : 'Google'} MFA
			</Dialog.Title>
			<Dialog.Description class="pt-2 text-sm leading-relaxed text-slate-600">
				จะถอดการผูก {unlinkMfaProvider === 'thaid' ? 'ThaID' : 'Google'} ของ
				<strong class="text-slate-900">{selectedUser?.display_name ?? selectedUser?.name}</strong>
				{#if unlinkMfaProvider === 'thaid' && (selectedUser?.mfa_thaid_name || selectedUser?.mfa_thaid_pid_masked)}
					({[selectedUser.mfa_thaid_name, selectedUser.mfa_thaid_pid_masked]
						.filter(Boolean)
						.join(' • ')})
				{:else if unlinkMfaProvider === 'google' && selectedUser?.mfa_google_email}
					({selectedUser.mfa_google_email})
				{/if}
				— หลังถอดแล้วผู้ใช้จะไม่ต้องยืนยันตัวตนด้วย {unlinkMfaProvider === 'thaid'
					? 'ThaID'
					: 'Google'} จนกว่าจะผูกใหม่
			</Dialog.Description>
		</Dialog.Header>
		<div class="mt-4 flex justify-end gap-3">
			<Button
				type="button"
				variant="outline"
				onclick={() => {
					unlinkMfaDialogOpen = false;
					selectedUser = null;
				}}
			>
				ยกเลิก
			</Button>
			<Button variant="destructive" disabled={unlinkingMfa} onclick={handleConfirmUnlinkMfa}>
				{#if unlinkingMfa}กำลังถอด...{:else}ยืนยันถอด MFA{/if}
			</Button>
		</div>
	</Dialog.Content>
</Dialog.Root>

<!-- Staff Card Dialog -->
<Dialog.Root bind:open={staffCardDialogOpen}>
	<Dialog.Content class="max-h-[90dvh] overflow-y-auto rounded-2xl p-6 sm:max-w-[460px]">
		<Dialog.Header>
			<Dialog.Title class="text-lg font-bold text-slate-900">บัตรเจ้าหน้าที่</Dialog.Title>
			<Dialog.Description class="pt-1 text-sm text-slate-600">
				บัตรนี้ใช้ได้กับทุกศูนย์ ใช้สแกนยืนยันตัวตนเจ้าหน้าที่
			</Dialog.Description>
		</Dialog.Header>

		{#if staffCardLoading}
			<p class="py-8 text-center text-sm text-slate-500" role="status">กำลังโหลดบัตร...</p>
		{:else if staffCard}
			<StaffCardView
				payload={staffCard.payload}
				displayName={staffCard.display_name}
				shelterName={staffCardShelterName}
			/>
		{:else if staffCardMissingMessage}
			<p class="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
				{staffCardMissingMessage}
			</p>
		{/if}

		{#if !staffCardLoading && (staffCard || staffCardMissingMessage)}
			<div class="flex justify-end pt-2">
				<Button
					variant="outline"
					class="min-h-11 w-full gap-1.5 sm:w-auto"
					disabled={rotating}
					onclick={requestRotate}
				>
					<RotateCw class="size-4" aria-hidden="true" />
					{#if rotating}กำลังออก QR ใหม่...{:else}ออก QR ใหม่{/if}
				</Button>
			</div>
		{/if}
	</Dialog.Content>
</Dialog.Root>

<AlertDialog.Root bind:open={rotateConfirmOpen}>
	<AlertDialog.Content class="rounded-2xl p-6 sm:max-w-[420px]">
		<AlertDialog.Header>
			<AlertDialog.Title class="text-lg font-bold text-red-700"
				>ยืนยันการออก QR ใหม่</AlertDialog.Title
			>
			<AlertDialog.Description class="pt-2 text-sm leading-relaxed text-slate-600">
				บัตรเดิมของ
				<strong class="text-slate-900">{staffCardUser?.display_name ?? staffCardUser?.name}</strong>
				จะใช้ไม่ได้ทันทีทุกศูนย์ และต้องพิมพ์บัตรใหม่แจกให้เจ้าหน้าที่
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer class="mt-2 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
			<AlertDialog.Cancel class="min-h-11" disabled={rotating}>ยกเลิก</AlertDialog.Cancel>
			<AlertDialog.Action
				class="min-h-11 bg-red-600 text-white hover:bg-red-700"
				disabled={rotating}
				onclick={(e: MouseEvent) => {
					e.preventDefault();
					void handleRotate();
				}}
			>
				{#if rotating}กำลังออก QR ใหม่...{:else}ยืนยันออก QR ใหม่{/if}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

<!-- Reset Password Confirmation Dialog -->
<Dialog.Root bind:open={resetDialogOpen}>
	<Dialog.Content class="rounded-2xl p-6 sm:max-w-[440px]">
		<Dialog.Header>
			<Dialog.Title class="flex items-center gap-2 text-lg font-bold text-amber-700">
				<KeyRound class="size-5" /> ยืนยันการรีเซ็ตรหัสผ่านชั่วคราว
			</Dialog.Title>
			<Dialog.Description class="pt-2 text-sm leading-relaxed text-slate-600">
				ระบบจะสร้างรหัสผ่านชั่วคราวแบบจำง่าย (Memorable Passphrase) ให้กับผู้ใช้งาน
				<strong class="text-slate-900">{selectedUser?.display_name ?? selectedUser?.name}</strong>
				และจะบังคับให้ผู้ใช้ต้องตั้งรหัสผ่านใหม่ทันทีเมื่อเข้าสู่ระบบ
			</Dialog.Description>
		</Dialog.Header>
		<div class="mt-4 flex justify-end gap-3">
			<Button
				type="button"
				variant="outline"
				onclick={() => {
					resetDialogOpen = false;
					selectedUser = null;
				}}
			>
				ยกเลิก
			</Button>
			<Button
				class="bg-amber-600 text-white hover:bg-amber-700"
				disabled={resetting}
				onclick={handleConfirmReset}
			>
				{#if resetting}กำลังรีเซ็ต...{:else}ยืนยันรีเซ็ตรหัสผ่าน{/if}
			</Button>
		</div>
	</Dialog.Content>
</Dialog.Root>

<!-- Reset Result Dialog -->
<Dialog.Root bind:open={resetResultDialogOpen}>
	<Dialog.Content class="rounded-2xl p-6 sm:max-w-[460px]">
		<Dialog.Header>
			<Dialog.Title class="flex items-center gap-2 text-lg font-bold text-emerald-700">
				✓ รหัสผ่านชั่วคราวถูกสร้างเรียบร้อยแล้ว
			</Dialog.Title>
			<Dialog.Description class="pt-2 text-sm text-slate-600">
				กรุณาคัดลอกหรือแจ้งรหัสผ่านชั่วคราวนี้ให้แก่ผู้ใช้งานเพื่อนำไปเข้าสู่ระบบ
			</Dialog.Description>
		</Dialog.Header>

		<div
			class="my-4 rounded-xl border-2 border-dashed border-amber-300 bg-amber-50/70 p-4 text-center"
		>
			<span class="text-xs font-bold tracking-wider text-amber-800 uppercase"
				>รหัสผ่านชั่วคราว (One-Time Passphrase)</span
			>
			<div
				class="mt-2 font-mono text-2xl font-extrabold tracking-wide break-all text-slate-900 select-all"
			>
				{temporaryPassword}
			</div>
		</div>

		<div class="flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
			<ShieldAlert class="mt-0.5 size-4 shrink-0 text-amber-600" />
			<span>ผู้ใช้งานจะต้องตั้งรหัสผ่านใหม่ของตนเองทันทีในการเข้าสู่ระบบครั้งถัดไป</span>
		</div>

		<div class="mt-5 flex flex-col-reverse justify-end gap-3 sm:flex-row">
			<Button type="button" variant="outline" class="gap-1.5" onclick={copyPassword}>
				{#if copied}
					<Check class="size-4 text-emerald-600" />
					<span class="text-emerald-700">คัดลอกแล้ว</span>
				{:else}
					<Copy class="size-4" />
					<span>คัดลอกรหัสผ่าน</span>
				{/if}
			</Button>
			<Button
				class="btn-primary-brand"
				onclick={() => {
					resetResultDialogOpen = false;
					temporaryPassword = null;
					selectedUser = null;
				}}
			>
				เสร็จสิ้น
			</Button>
		</div>
	</Dialog.Content>
</Dialog.Root>

<!-- Delete Dialog -->
<Dialog.Root bind:open={deleteDialogOpen}>
	<Dialog.Content class="rounded-2xl p-6 sm:max-w-[400px]">
		<Dialog.Header>
			<Dialog.Title class="text-lg font-bold text-red-600">ยืนยันการลบผู้ใช้งาน</Dialog.Title>
			<Dialog.Description class="pt-2 text-sm text-slate-500">
				คุณแน่ใจหรือไม่ว่าต้องการลบผู้ใช้งาน <strong class="text-slate-900">{userToDelete}</strong>?
				ผู้ใช้จะเข้าระบบไม่ได้จนกว่าจะกู้คืนบัญชี
				{#if deletingIsSa}
					<span class="mt-2 block font-medium text-amber-700"
						>บัญชีนี้เป็นผู้ดูแลระบบ — ลบได้เฉพาะเมื่อยังมี SA คนอื่นในระบบ</span
					>
				{/if}
			</Dialog.Description>
		</Dialog.Header>
		<div class="mt-2 space-y-1.5">
			<label for="delete-user-reason" class="text-sm font-semibold text-slate-900">
				เหตุผลที่ลบ <span class="text-destructive">*</span>
			</label>
			<Textarea
				id="delete-user-reason"
				bind:value={deleteReason}
				maxlength={DELETE_REASON_MAX}
				rows={3}
				disabled={deleteMutation.isPending}
				aria-describedby="delete-user-reason-hint"
				placeholder="เช่น ลาออกจากการเป็นอาสาสมัคร"
			/>
			<p id="delete-user-reason-hint" class="text-xs text-muted-foreground">
				ไม่ต้องใส่ข้อมูลส่วนบุคคลหรือข้อมูลสุขภาพ เหตุผลนี้จะแสดงในประวัติการปิดบัญชี
			</p>
		</div>
		<div class="mt-2 flex flex-col-reverse justify-end gap-3 pt-4 sm:flex-row sm:gap-4">
			<Button
				type="button"
				variant="outline"
				onclick={() => {
					deleteDialogOpen = false;
					userToDelete = null;
					deleteReason = '';
				}}
			>
				ยกเลิก
			</Button>
			<Button
				variant="destructive"
				disabled={deleteMutation.isPending || deleteReasonInvalid}
				onclick={handleDelete}
				class="bg-red-600 text-white hover:bg-red-700"
			>
				{#if deleteMutation.isPending}กำลังลบ...{:else}ยืนยันการลบ{/if}
			</Button>
		</div>
	</Dialog.Content>
</Dialog.Root>
