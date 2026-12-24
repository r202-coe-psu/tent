<script lang="ts">
	import FilePenLine from '@lucide/svelte/icons/file-pen-line';
	import History from '@lucide/svelte/icons/history';
	import UserPlus from '@lucide/svelte/icons/user-plus';
	import { EntityHistory } from '$lib/features/audit-log';
	import { formatThaiDateTime } from '$lib/utils/date';
	import type { Household } from '../../domain/people';
	import ProfileCard from '../profile-tabs/profile-card.svelte';

	let {
		household,
		canSeeChanges,
		shelterCode,
		valueText
	}: {
		household: Household;
		/** The change list is for shelter managers and up; the summary is for everyone. */
		canSeeChanges: boolean;
		shelterCode: string | null;
		valueText: (field: string, value: unknown) => string | null;
	} = $props();

	const edited = $derived(household.updated_at !== household.created_at);
</script>

<div
	class={[
		'grid min-w-0 grid-cols-1 items-start gap-4',
		canSeeChanges && '@min-[880px]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]'
	]}
>
	<ProfileCard title="สรุปประวัติ" icon={History} tone="slate">
		<ol class="m-0 flex list-none flex-col gap-4 p-0">
			{#if edited && household.updated_at}
				<li class="flex items-start gap-3">
					<FilePenLine class="mt-0.5 size-5 shrink-0 text-[#0369A1]" aria-hidden="true" />
					<div class="min-w-0">
						<p class="m-0 font-semibold text-[#0F172A]">แก้ไขข้อมูลล่าสุด</p>
						<p class="m-0 text-sm text-[#64748B] tabular-nums">
							{formatThaiDateTime(household.updated_at)}
						</p>
					</div>
				</li>
			{/if}
			<li class="flex items-start gap-3">
				<UserPlus class="mt-0.5 size-5 shrink-0 text-emerald-700" aria-hidden="true" />
				<div class="min-w-0">
					<p class="m-0 font-semibold text-[#0F172A]">ลงทะเบียนครอบครัว</p>
					<p class="m-0 text-sm break-words text-[#64748B] tabular-nums">
						{formatThaiDateTime(household.created_at)} · โดย {household.created_by || 'ระบบ'}
					</p>
				</div>
			</li>
		</ol>
	</ProfileCard>
	{#if canSeeChanges}
		<EntityHistory
			entityType="household"
			entityId={household._id}
			{shelterCode}
			hideEntity
			{valueText}
			emptyText="ยังไม่มีการแก้ไขที่บันทึกไว้ การแก้ไขก่อนที่ระบบเริ่มบันทึก และการเปลี่ยนจากตู้ kiosk การรับเข้าจากคิวกลาง และการปิดศูนย์ จะไม่แสดงที่นี่"
		/>
	{/if}
</div>
