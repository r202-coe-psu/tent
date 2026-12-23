<script lang="ts">
	import type { Snippet } from 'svelte';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import House from '@lucide/svelte/icons/house';
	import { formatPersonName, type Evacuee, type Household } from '../../domain/people';
	import HouseholdChip from './household-chip.svelte';
	import { HOUSEHOLD_STATUS_CHIP, BUTTON, withoutHouseholdIds } from './household-profile-display';
	import { HOUSEHOLD_NAME_ID } from './household-profile-tabs';

	let {
		household,
		head,
		memberCount,
		zonesText,
		readonly,
		backLink,
		onOpenActions
	}: {
		household: Household;
		head: Evacuee | null;
		memberCount: number;
		zonesText: string;
		readonly: boolean;
		backLink?: Snippet;
		onOpenActions: () => void;
	} = $props();

	const facts = $derived(
		[
			['สมาชิก', `${memberCount} คน`],
			['ผู้ติดต่อหลัก', head ? formatPersonName(head) : readonly ? 'ไม่มี' : 'ยังไม่ระบุ'],
			['เบอร์โทร', head ? head.phone || 'ไม่ระบุ' : ''],
			['โซน', zonesText]
		].filter(([, value]) => value)
	);
	const notes = $derived(withoutHouseholdIds(household.notes ?? '').trim());
</script>

<header class="min-w-0 border-b border-[#E2E8F0] bg-white">
	<div
		class="mx-auto flex w-full max-w-7xl flex-col gap-2 px-4 pt-3 pb-5 max-[640px]:pt-1 max-[640px]:pb-4 sm:px-6 lg:px-8"
	>
		{@render backLink?.()}
		<div class="flex flex-wrap items-center justify-between gap-4">
			<div class="flex min-w-0 flex-[1_1_280px] items-center gap-4">
				<span
					aria-hidden="true"
					class="flex size-16 shrink-0 items-center justify-center rounded-xl border border-[#BFD4F2] bg-[#E4F0FF] text-[#124481] max-[640px]:hidden"
				>
					<House class="size-8" />
				</span>
				<div class="flex min-w-0 flex-col gap-1">
					<div class="flex flex-wrap items-center gap-x-2.5 gap-y-1">
						<h1
							id={HOUSEHOLD_NAME_ID}
							tabindex="-1"
							class="m-0 min-w-0 text-[26px] leading-[1.3] font-extrabold break-words text-[#0A2647] outline-none max-[640px]:text-[22px]"
						>
							{household.label}
						</h1>
						<HouseholdChip {...HOUSEHOLD_STATUS_CHIP[household.status]} dot />
						{#if household.linked_shelter_code}
							<HouseholdChip label="ครอบครัวเชื่อมโยง: ศูนย์ {household.linked_shelter_code}" />
						{/if}
					</div>
					<p class="m-0 flex flex-wrap gap-x-4 gap-y-1 text-[15px]">
						{#each facts as [label, value] (label)}
							<span class="inline-flex min-w-0 gap-1">
								<span class="shrink-0 text-[#64748B]">{label}</span>
								<span class="min-w-0 font-semibold break-words text-[#0F172A] tabular-nums"
									>{value}</span
								>
							</span>
						{/each}
					</p>
					{#if notes}
						<p class="m-0 text-[15px] break-words whitespace-pre-line text-[#334155]">
							<span class="text-[#64748B]">หมายเหตุ</span>
							{notes}
						</p>
					{/if}
				</div>
			</div>
			{#if !readonly}
				<button
					type="button"
					aria-haspopup="dialog"
					onclick={onOpenActions}
					class="{BUTTON} border-primary bg-primary text-primary-foreground hover:bg-primary/90 max-[640px]:w-full"
				>
					จัดการ
					<ChevronDown class="size-4" />
				</button>
			{/if}
		</div>
	</div>
</header>
