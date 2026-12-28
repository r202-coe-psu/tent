<script lang="ts">
	import type { Component } from 'svelte';
	import CircleX from '@lucide/svelte/icons/circle-x';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import GitMerge from '@lucide/svelte/icons/git-merge';
	import House from '@lucide/svelte/icons/house';
	import MapPin from '@lucide/svelte/icons/map-pin';
	import type { Household } from '../../domain/people';
	import HouseholdChip from './household-chip.svelte';
	import HouseholdDialog from './household-dialog.svelte';
	import {
		HOUSEHOLD_STATUS_CHIP,
		SECONDARY_BUTTON,
		zonesChipText
	} from './household-profile-display';

	let {
		household,
		memberCount,
		zonesText,
		canMoveZone,
		canCancel,
		cancelCount,
		onClose,
		onMerge,
		onMoveZone,
		onCancel
	}: {
		household: Household;
		memberCount: number;
		zonesText: string;
		canMoveZone: boolean;
		canCancel: boolean;
		/** Members still waiting to arrive: the ones a cancellation applies to. */
		cancelCount: number;
		onClose: () => void;
		onMerge: () => void;
		onMoveZone: () => void;
		onCancel: () => void;
	} = $props();
</script>

{#snippet action(
	Icon: Component<{ class?: string }>,
	label: string,
	hint: string,
	run: () => void,
	opts: { disabled?: boolean; danger?: boolean } = {}
)}
	<button
		type="button"
		disabled={opts.disabled}
		onclick={run}
		class={[
			'flex min-h-16 w-full cursor-pointer items-center gap-3 rounded-[10px] border bg-white px-3.5 py-2.5 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:bg-[#F8FAFC]',
			opts.danger
				? 'border-red-200 text-[#B91C1C] enabled:hover:bg-red-50'
				: 'border-[#CBD5E1] text-[#0F172A] enabled:hover:bg-slate-50 disabled:text-[#64748B]'
		]}
	>
		<Icon class="size-5 shrink-0" />
		<span class="flex min-w-0 flex-1 flex-col">
			<span class="text-base font-semibold">{label}</span>
			<span class="text-sm text-[#64748B]">{hint}</span>
		</span>
		{#if !opts.disabled}
			<ChevronRight class="size-[18px] shrink-0 text-[#94A3B8]" />
		{/if}
	</button>
{/snippet}

<HouseholdDialog title="จัดการครอบครัว" titleId="household-actions-title" {onClose}>
	<div class="flex items-start gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
		<span
			aria-hidden="true"
			class="flex size-[46px] shrink-0 items-center justify-center rounded-[10px] bg-[#E4F0FF] text-[#124481]"
		>
			<House class="size-6" />
		</span>
		<div class="flex min-w-0 flex-col gap-1.5">
			<span class="text-base font-bold break-words text-[#0F172A]">{household.label}</span>
			<span class="flex flex-wrap gap-1.5">
				<HouseholdChip {...HOUSEHOLD_STATUS_CHIP[household.status]} dot />
				<HouseholdChip label="สมาชิก {memberCount} คน" />
				{#if zonesText}<HouseholdChip label={zonesChipText(zonesText)} />{/if}
			</span>
		</div>
	</div>
	<div class="flex flex-col gap-2">
		{@render action(GitMerge, 'รวมครอบครัว', 'ย้ายสมาชิกของครอบครัวอื่นมารวมที่นี่', onMerge)}
		{@render action(
			MapPin,
			'ย้ายโซน',
			canMoveZone ? 'ย้ายสมาชิกที่พักอยู่ไปโซนเดียวกัน' : 'ใช้ได้เมื่อมีสมาชิกเข้าพักแล้ว',
			onMoveZone,
			{ disabled: !canMoveZone }
		)}
		{#if canCancel}
			{@render action(
				CircleX,
				'ยกเลิกการลงทะเบียนล่วงหน้า',
				cancelCount > 0
					? `ยกเลิกสมาชิกที่ลงทะเบียนล่วงหน้าหรือจอง ${cancelCount} คน`
					: memberCount > 0
						? 'สมาชิกทุกคนถูกยกเลิกแล้ว เหลือปิดครอบครัว'
						: 'ครอบครัวนี้ยังไม่มีสมาชิก',
				onCancel,
				{ danger: true }
			)}
		{/if}
	</div>
	{#snippet footer()}
		<button type="button" class={SECONDARY_BUTTON} onclick={onClose}>ปิด</button>
	{/snippet}
</HouseholdDialog>
