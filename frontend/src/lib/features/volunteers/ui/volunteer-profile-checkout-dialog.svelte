<script lang="ts">
	/**
	 * "เช็คเอาต์กะที่กำลังทำ" from the volunteer profile (#1743): a check-out done for the
	 * volunteer without a scan, so it needs a reason (`manual_override`). Mounted only while open.
	 */
	import LogOut from '@lucide/svelte/icons/log-out';
	import { useQueryClient } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { Label } from '$lib/components/ui/label/index.js';
	import { Textarea } from '$lib/components/ui/textarea/index.js';
	import { EvacueeEditModalShell } from '$lib/features/people';
	import { formatThaiShortDate, formatThaiTime } from '$lib/utils/date';
	import { useCheckOut } from '../application/queries';
	import type { ShiftAssignment } from '../domain/shift-assignment.schema';
	import type { Volunteer } from '../domain/volunteer.schema';

	let {
		volunteer,
		assignment,
		jobTitle,
		onClose
	}: {
		volunteer: Volunteer;
		/** The shift the volunteer is checked in to. */
		assignment: ShiftAssignment;
		jobTitle: string;
		onClose: () => void;
	} = $props();

	const checkOutMutation = useCheckOut(useQueryClient());
	let reason = $state('');

	async function save() {
		try {
			await checkOutMutation.mutateAsync({
				id: assignment._id,
				method: 'manual_override',
				reason: reason.trim()
			});
			toast.success(`เช็คเอาต์ ${volunteer.first_name} ${volunteer.last_name} แล้ว`);
			onClose();
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'เช็คเอาต์ไม่สำเร็จ');
		}
	}
</script>

<EvacueeEditModalShell
	show
	title="เช็คเอาต์กะที่กำลังทำ"
	description="{volunteer.first_name} {volunteer.last_name}"
	titleId="volunteer-profile-checkout-title"
	icon={LogOut}
	cancelLabel="ยกเลิก"
	submitLabel="เช็คเอาต์"
	savingLabel="กำลังบันทึก..."
	saving={checkOutMutation.isPending}
	submitDisabled={reason.trim() === ''}
	{onClose}
	onSubmit={save}
>
	<div class="space-y-4">
		<div class="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
			<p class="font-semibold">{jobTitle}</p>
			<p class="tabular-nums">
				{formatThaiShortDate(assignment.date)} · {formatThaiTime(
					assignment.duty_window.start_ts
				)}–{formatThaiTime(assignment.duty_window.end_ts)}
				{#if assignment.check_in_at}
					· เช็คอิน {formatThaiTime(assignment.check_in_at)}
				{/if}
			</p>
		</div>
		<div class="space-y-1.5">
			<Label for="vp-checkout-reason" class="text-sm font-semibold text-slate-700">
				เหตุผลที่เช็คเอาต์โดยไม่สแกน<span class="text-destructive"> *</span>
			</Label>
			<Textarea id="vp-checkout-reason" bind:value={reason} rows={3} />
		</div>
	</div>
</EvacueeEditModalShell>
