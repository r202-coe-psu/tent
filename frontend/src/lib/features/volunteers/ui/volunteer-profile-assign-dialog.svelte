<script lang="ts">
	/**
	 * "มอบหมายกะ" for one volunteer (#1743): the walk-in form's job → shift picker in a right
	 * drawer. The repository checks duplicates and seats; the clash with this volunteer's other
	 * shifts is checked here with the same rule as the job roster (CR-094 FR-VOL-09), so saving
	 * waits until those shifts are loaded. Mounted only while open.
	 */
	import CalendarPlus from '@lucide/svelte/icons/calendar-plus';
	import { useQueryClient } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { EvacueeEditModalShell } from '$lib/features/people';
	import { formatThaiTime } from '$lib/utils/date';
	import { useAssignVolunteers } from '../application/queries';
	import { shiftKindFor } from '../domain/assign-roster';
	import { findTimeCollision } from '../domain/collision';
	import type { ShiftAssignment } from '../domain/shift-assignment.schema';
	import type { Volunteer } from '../domain/volunteer.schema';
	import type { LoadState } from '../domain/volunteer-profile-summary';
	import JobShiftPicker, { type JobShiftSelection } from './job-shift-picker.svelte';

	let {
		volunteer,
		assignments,
		jobTitles,
		onClose
	}: {
		volunteer: Volunteer;
		assignments: LoadState<ShiftAssignment[]>;
		jobTitles: ReadonlyMap<string, string>;
		onClose: () => void;
	} = $props();

	const assignMutation = useAssignVolunteers(useQueryClient());
	let selection = $state<JobShiftSelection | null>(null);

	const clash = $derived(
		selection && assignments.kind === 'ready'
			? findTimeCollision(selection.dutyWindow, assignments.data)
			: undefined
	);

	async function save() {
		if (!selection || clash || assignments.kind !== 'ready') return;
		const { job, shift, dutyWindow } = selection;
		try {
			await assignMutation.mutateAsync({
				job_id: job._id,
				shift_id: shift.id,
				volunteer_id: volunteer._id,
				date: shift.date,
				shift: shiftKindFor(shift),
				station: job.title,
				duty_window: dutyWindow
			});
			toast.success(`มอบหมายกะ "${job.title}" แล้ว`);
			onClose();
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'มอบหมายกะไม่สำเร็จ');
		}
	}
</script>

<EvacueeEditModalShell
	show
	title="มอบหมายกะ"
	description="{volunteer.first_name} {volunteer.last_name} · {volunteer.volunteer_code}"
	titleId="volunteer-profile-assign-title"
	placement="drawer"
	icon={CalendarPlus}
	cancelLabel="ยกเลิก"
	submitLabel="มอบหมาย"
	savingLabel="กำลังมอบหมาย..."
	saving={assignMutation.isPending}
	submitDisabled={!selection || Boolean(clash) || assignments.kind !== 'ready'}
	{onClose}
	onSubmit={save}
>
	<div class="space-y-3">
		{#if assignments.kind === 'loading'}
			<p role="status" class="text-sm text-[#64748B]">กำลังโหลดกะของอาสาคนนี้...</p>
		{:else if assignments.kind === 'error'}
			<div role="alert" class="text-sm text-destructive">
				โหลดกะของอาสาคนนี้ไม่สำเร็จ จึงยังตรวจเวลาชนไม่ได้
				<button type="button" class="min-h-11 font-semibold underline" onclick={assignments.retry}>
					ลองอีกครั้ง
				</button>
			</div>
		{/if}
		{#if clash}
			<p
				role="alert"
				class="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm font-semibold text-amber-900"
			>
				เวลาชนกับกะอื่น ({jobTitles.get(clash.job_id) ?? 'งานอาสาสมัคร'}
				{formatThaiTime(clash.duty_window.start_ts)}–{formatThaiTime(clash.duty_window.end_ts)})
			</p>
		{/if}
		<JobShiftPicker
			open
			selectedSkills={volunteer.skills}
			heading="เลือกงานและกะ"
			emptyText="ไม่มีกะงานที่เปิดรับ"
			onchange={(value) => (selection = value)}
		/>
		<p class="text-sm text-[#64748B]">ระบบตรวจว่ากะไม่ซ้อนกับกะอื่นของอาสาคนนี้ก่อนบันทึก</p>
	</div>
</EvacueeEditModalShell>
