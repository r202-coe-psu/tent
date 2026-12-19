<script lang="ts">
	/**
	 * Close / reopen a volunteer profile (#882, CR-221 FR-20 / A1-6): the trash button, the
	 * "reopen" button, the reason it may be blocked, and the confirm dialog. Shared by the people
	 * tab row and the mobile profile's action sheet so both keep the same guards.
	 */
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import { toast } from 'svelte-sonner';
	import { useQueryClient } from '@tanstack/svelte-query';
	import { canAccessVolunteerBackoffice, isShelterManager, isSystemAdmin } from '$lib/auth/roles';
	import { authStore } from '$lib/stores/auth.svelte';
	import { shelterStore } from '$lib/stores/shelter.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as AlertDialog from '$lib/components/ui/alert-dialog/index.js';
	import { useDeactivateVolunteer, useReactivateVolunteer } from '../application/queries';
	import {
		closeProfileAccessNotice,
		closeProfileBlockedReason,
		type VolunteerAccessStatus
	} from '../domain/volunteer-access-status';
	import type { Volunteer } from '../domain/volunteer.schema';

	let {
		volunteer,
		accessStatus = { kind: 'none' },
		layout = 'icon',
		onChanged
	}: {
		volunteer: Volunteer;
		/** Computed by the host (`volunteerAccessStatus`) — this control only renders it. */
		accessStatus?: VolunteerAccessStatus;
		/** `icon`: compact row of the people table. `list`: full-width labelled buttons. */
		layout?: 'icon' | 'list';
		/** Called after a close or reopen succeeded. */
		onChanged?: () => void;
	} = $props();

	const fullName = $derived(`${volunteer.first_name} ${volunteer.last_name}`.trim());

	// Re-activating a deactivated profile (#882, CR FR-12): SA / SM / volunteer_coordinator.
	const canReactivate = $derived(
		canAccessVolunteerBackoffice(authStore.user?.roles ?? [], shelterStore.selectedShelterCode)
	);
	let deleteDialogOpen = $state(false);

	const queryClient = useQueryClient();
	const deactivateMutation = useDeactivateVolunteer(queryClient);
	const reactivateMutation = useReactivateVolunteer(queryClient);

	// CR-221 FR-20: closing the profile takes the coordinator grants away (worker sweep, about 5
	// minutes; reopening before it runs keeps them) but not a role a shelter manager gave.
	const closeNotice = $derived(closeProfileAccessNotice(accessStatus));
	// CR-221 A1-6: a role a shelter manager gave makes closing the profile the manager's call.
	const closeBlockedReason = $derived.by(() => {
		const roles = authStore.user?.roles ?? [];
		const isManager = isSystemAdmin(roles) || isShelterManager(roles, volunteer.shelter_code);
		return closeProfileBlockedReason(accessStatus, isManager);
	});
	const closeDisabled = $derived(
		deactivateMutation.isPending || volunteer.status === 'inactive' || closeBlockedReason !== null
	);

	function reactivate() {
		reactivateMutation.mutate(volunteer._id, {
			onSuccess: () => {
				toast.success(`เปิดใช้งานอาสาสมัคร ${fullName} อีกครั้งแล้ว`);
				onChanged?.();
			},
			onError: (error) =>
				toast.error(error instanceof Error ? error.message : 'เปิดใช้งานอาสาสมัครไม่สำเร็จ')
		});
	}

	function confirmDeactivate(event: MouseEvent) {
		event.preventDefault();
		deactivateMutation.mutate(volunteer._id, {
			onSuccess: () => {
				deleteDialogOpen = false;
				toast.success(`ปิดใช้งานอาสาสมัคร ${fullName} แล้ว`);
				onChanged?.();
			},
			onError: (error) => {
				toast.error(error instanceof Error ? error.message : 'ปิดใช้งานอาสาสมัครไม่สำเร็จ');
			}
		});
	}
</script>

{#if layout === 'icon'}
	<div class="flex items-center gap-1.5">
		{#if volunteer.status === 'inactive' && canReactivate}
			<Button
				size="sm"
				variant="outline"
				class="flex-1 gap-1.5 border-emerald-300 text-emerald-700 hover:bg-emerald-50"
				onclick={reactivate}
				disabled={reactivateMutation.isPending}
			>
				<RotateCcw class="h-3.5 w-3.5" />
				{reactivateMutation.isPending ? 'กำลังเปิดใช้งาน...' : 'เปิดใช้งานอีกครั้ง'}
			</Button>
		{/if}

		<Button
			size="icon"
			variant="outline"
			class="shrink-0 border-rose-200 text-rose-600 hover:bg-rose-50"
			aria-label="ปิดใช้งานอาสาสมัคร"
			aria-describedby={closeBlockedReason ? `volunteer-close-blocked-${volunteer._id}` : undefined}
			onclick={() => (deleteDialogOpen = true)}
			disabled={closeDisabled}
		>
			<Trash2 class="h-4 w-4" />
		</Button>
	</div>
{:else}
	<div class="flex flex-col gap-2">
		{#if volunteer.status === 'inactive'}
			{#if canReactivate}
				<Button
					variant="outline"
					class="min-h-11 w-full gap-2 border-emerald-300 text-emerald-700 hover:bg-emerald-50"
					onclick={reactivate}
					disabled={reactivateMutation.isPending}
				>
					<RotateCcw class="size-4" />
					{reactivateMutation.isPending ? 'กำลังเปิดใช้งาน...' : 'เปิดใช้งานอีกครั้ง'}
				</Button>
			{/if}
		{:else}
			<Button
				variant="outline"
				class="min-h-11 w-full gap-2 border-rose-200 text-rose-700 hover:bg-rose-50"
				aria-describedby={closeBlockedReason
					? `volunteer-close-blocked-${volunteer._id}`
					: undefined}
				onclick={() => (deleteDialogOpen = true)}
				disabled={closeDisabled}
			>
				<Trash2 class="size-4" />
				ปิดใช้งานอาสาสมัคร
			</Button>
		{/if}
	</div>
{/if}
{#if closeBlockedReason && volunteer.status !== 'inactive'}
	<p id={`volunteer-close-blocked-${volunteer._id}`} class="text-xs text-muted-foreground">
		{closeBlockedReason}
	</p>
{/if}

<AlertDialog.Root bind:open={deleteDialogOpen}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>ยืนยันการปิดใช้งานอาสาสมัคร?</AlertDialog.Title>
			<AlertDialog.Description>
				โปรไฟล์ <span class="font-semibold text-foreground">{fullName}</span>
				(<code class="text-xs">{volunteer.volunteer_code}</code>) จะเปลี่ยนสถานะเป็น
				<code class="text-xs">inactive</code> และเก็บประวัติไว้ในระบบ อาสาสมัครจะไม่สามารถรับงานใหม่ได้จนกว่าจะเปิดใช้งานอีกครั้ง
			</AlertDialog.Description>
		</AlertDialog.Header>
		{#if closeNotice.revokesGrants}
			<p class="text-sm text-muted-foreground" data-testid="close-revokes-grants">
				ถ้าไม่เปิดใช้งานคืนภายใน 5 นาที สิทธิ์ใช้งานระบบที่ผู้ประสานงานออกให้จะถูกถอนอัตโนมัติ
			</p>
		{/if}
		{#if closeNotice.keepsManagerRole}
			<p
				role="alert"
				class="text-sm font-medium text-destructive"
				data-testid="close-keeps-manager-role"
			>
				ยังมีสิทธิ์ที่ผู้จัดการศูนย์ให้ ต้องให้ผู้จัดการศูนย์ถอน
			</p>
		{/if}
		<AlertDialog.Footer>
			<AlertDialog.Cancel disabled={deactivateMutation.isPending}>ยกเลิก</AlertDialog.Cancel>
			<AlertDialog.Action
				class="bg-destructive text-destructive-foreground hover:bg-destructive/90"
				onclick={confirmDeactivate}
				disabled={deactivateMutation.isPending}
			>
				{deactivateMutation.isPending ? 'กำลังปิดใช้งาน...' : 'ยืนยันการปิดใช้งาน'}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
