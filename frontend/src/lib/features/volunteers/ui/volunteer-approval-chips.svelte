<script module lang="ts">
	export type ApprovalChip = 'all' | 'identity' | 'skill_cert' | 'shift';
</script>

<script lang="ts">
	/**
	 * "รออนุมัติ" pill sub-filter row (owner-approved mockup, 2026-08-28) — only
	 * shown while `VolunteerStatPills`' `pending` pill is selected.
	 *
	 * Identity and controlled-skill counts read the volunteer verification records;
	 * job approval remains on Job Details > Applicants.
	 */
	let {
		countAll,
		countIdentity,
		countSkillCert,
		countShift = 0,
		selected = $bindable<ApprovalChip>('all')
	}: {
		/** `null` = the count could not be read: shown as "—", never as 0. */
		countAll: number | null;
		countIdentity: number | null;
		countSkillCert: number | null;
		countShift?: number;
		selected?: ApprovalChip;
	} = $props();

	const chips = $derived([
		{ key: 'all' as const, label: 'ต้องตรวจทั้งหมด', value: countAll, disabled: false },
		{ key: 'identity' as const, label: 'รอยืนยันตัวตน', value: countIdentity, disabled: false },
		{
			key: 'skill_cert' as const,
			label: 'รอตรวจใบรับรองทักษะ',
			value: countSkillCert,
			disabled: false
		},
		{ key: 'shift' as const, label: 'รอเข้ากะ', value: countShift, disabled: countShift === 0 }
	]);
</script>

<div
	role="group"
	aria-label="กรองตามสิ่งที่ต้องตรวจ"
	class="flex flex-wrap gap-1.5"
	data-testid="people-approval-chips"
>
	{#each chips as chip (chip.key)}
		<button
			type="button"
			disabled={chip.disabled}
			aria-pressed={selected === chip.key}
			onclick={() => (selected = chip.key)}
			class="min-h-8 rounded-full border px-3 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 {selected ===
			chip.key
				? 'border-primary bg-primary text-primary-foreground'
				: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
		>
			{chip.label}
			<span class="tabular-nums">({chip.value ?? '—'})</span>
		</button>
	{/each}
</div>
