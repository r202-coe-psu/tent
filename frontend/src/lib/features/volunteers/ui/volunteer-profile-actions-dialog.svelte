<script lang="ts">
	/**
	 * "การดำเนินการ" of the volunteer profile (#1743), laid out like the evacuee profile's actions
	 * modal: who this is, then full-width buttons. The access and close buttons keep their own
	 * permission checks (`volunteer-access-actions`, `volunteer-close-controls`) — nothing here
	 * decides who may do what. The form actions close this dialog and are opened by the page.
	 */
	import CalendarPlus from '@lucide/svelte/icons/calendar-plus';
	import LogOut from '@lucide/svelte/icons/log-out';
	import Pencil from '@lucide/svelte/icons/pencil';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { PROFILE_CHIP_CLASS, PROFILE_CHIP_TONE } from '$lib/features/people';
	import { identityVerificationStatus } from '../domain/verification';
	import type { VolunteerAccessStatus } from '../domain/volunteer-access-status';
	import type { Volunteer } from '../domain/volunteer.schema';
	import VolunteerAccessActions from './volunteer-access-actions.svelte';
	import VolunteerCloseControls from './volunteer-close-controls.svelte';

	let {
		open = $bindable(false),
		volunteer,
		shelterLine,
		accessStatus,
		canCheckOut,
		onAssign,
		onCheckOut,
		onEdit
	}: {
		open?: boolean;
		volunteer: Volunteer;
		shelterLine: string;
		accessStatus: VolunteerAccessStatus;
		/** A shift is checked in right now. */
		canCheckOut: boolean;
		onAssign: () => void;
		onCheckOut: () => void;
		onEdit: () => void;
	} = $props();

	const fullName = $derived(`${volunteer.first_name} ${volunteer.last_name}`.trim());

	function run(action: () => void) {
		open = false;
		action();
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="max-h-[92vh] overflow-y-auto sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>การดำเนินการ</Dialog.Title>
			<Dialog.Description class="sr-only">ปฏิบัติการกับ {fullName}</Dialog.Description>
		</Dialog.Header>

		<div class="flex items-start gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
			<span
				class="grid size-12 shrink-0 place-items-center rounded-xl text-xl font-bold"
				style="background:#E4F0FF;color:#124481"
				aria-hidden="true"
			>
				{volunteer.first_name.trim().charAt(0) || '?'}
			</span>
			<div class="flex min-w-0 flex-col gap-1.5">
				<span class="text-base font-bold break-words text-[#0F172A]">{fullName}</span>
				<span class="flex flex-wrap gap-1.5">
					{#if volunteer.status === 'inactive'}
						<span class={PROFILE_CHIP_CLASS} style={PROFILE_CHIP_TONE.red}>ปิดใช้งาน</span>
					{:else if volunteer.checked_in}
						<span class={PROFILE_CHIP_CLASS} style={PROFILE_CHIP_TONE.green}>
							กำลังปฏิบัติงาน
						</span>
					{/if}
					<span class={PROFILE_CHIP_CLASS} style={PROFILE_CHIP_TONE.slate}>
						{volunteer.volunteer_code}
					</span>
					{#if identityVerificationStatus(volunteer) === 'verified'}
						<span class={PROFILE_CHIP_CLASS} style={PROFILE_CHIP_TONE.sky}>ยืนยันตัวตนแล้ว</span>
					{/if}
				</span>
			</div>
		</div>

		<div class="space-y-2">
			<p class="text-xs font-bold text-[#64748B]">ปฏิบัติการ</p>
			{#if volunteer.status !== 'inactive'}
				<Button variant="outline" class="min-h-11 w-full gap-2" onclick={() => run(onAssign)}>
					<CalendarPlus class="size-4" />
					มอบหมายกะ
				</Button>
			{/if}
			{#if canCheckOut}
				<Button
					variant="outline"
					class="min-h-11 w-full gap-2 border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100"
					onclick={() => run(onCheckOut)}
				>
					<LogOut class="size-4" />
					เช็คเอาต์กะที่กำลังทำ
				</Button>
			{/if}
			<Button variant="outline" class="min-h-11 w-full gap-2" onclick={() => run(onEdit)}>
				<Pencil class="size-4" />
				แก้ไขข้อมูลส่วนบุคคล
			</Button>
			<VolunteerAccessActions
				{volunteer}
				status={accessStatus}
				{shelterLine}
				class="[&_:is(a,button)]:min-h-11 [&_:is(a,button)]:w-full [&_:is(a,button)]:text-sm"
			/>
			<VolunteerCloseControls
				{volunteer}
				{accessStatus}
				layout="list"
				onChanged={() => (open = false)}
			/>
			<Button variant="ghost" class="min-h-11 w-full" onclick={() => (open = false)}>ปิด</Button>
		</div>
	</Dialog.Content>
</Dialog.Root>
