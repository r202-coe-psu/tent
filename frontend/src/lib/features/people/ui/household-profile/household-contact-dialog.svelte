<script lang="ts">
	import { formatPersonName, type Evacuee, type ZoneLabelSource } from '../../domain/people';
	import HouseholdChip from './household-chip.svelte';
	import HouseholdDialog from './household-dialog.svelte';
	import { SECONDARY_BUTTON, memberZoneText, personText } from './household-profile-display';

	let {
		members,
		headId,
		zones,
		busy,
		error,
		onClose,
		onSelect
	}: {
		members: Evacuee[];
		headId: string | null;
		zones: ZoneLabelSource[];
		busy: boolean;
		error: string;
		onClose: () => void;
		onSelect: (member: Evacuee) => void;
	} = $props();
</script>

<HouseholdDialog
	title="เลือกผู้ติดต่อหลัก"
	description="คนที่ศูนย์จะติดต่อเมื่อมีเรื่องของครอบครัวนี้"
	titleId="household-contact-title"
	widthClass="max-w-[520px]"
	{busy}
	{error}
	{onClose}
>
	<ul class="m-0 flex list-none flex-col gap-2 p-0">
		{#each members as member (member._id)}
			<li
				class="flex min-h-12 items-center justify-between gap-2.5 rounded-[10px] border border-[#E2E8F0] bg-[#F8FAFC] py-2 pr-2.5 pl-3.5"
			>
				<span class="flex min-w-0 flex-col">
					<span class="font-semibold break-words text-[#0F172A]">{formatPersonName(member)}</span>
					<span class="text-sm text-[#64748B] tabular-nums">
						{personText(member)} · {memberZoneText(member, zones)}
					</span>
				</span>
				{#if member._id === headId}
					<HouseholdChip label="คนปัจจุบัน" tone="teal" />
				{:else}
					<button
						type="button"
						aria-label="เลือก {formatPersonName(member)}"
						class={SECONDARY_BUTTON}
						disabled={busy}
						onclick={() => onSelect(member)}
					>
						เลือก
					</button>
				{/if}
			</li>
		{/each}
	</ul>
	{#snippet footer()}
		<button type="button" class={SECONDARY_BUTTON} disabled={busy} onclick={onClose}>ยกเลิก</button>
	{/snippet}
</HouseholdDialog>
