<script lang="ts">
	import GitMerge from '@lucide/svelte/icons/git-merge';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { isHouseholdReadOnly, type Household } from '../../domain/people';
	import HouseholdChip from './household-chip.svelte';
	import HouseholdDialog from './household-dialog.svelte';
	import {
		EMPTY_HINT,
		SECONDARY_BUTTON,
		householdAddressText,
		withoutHouseholdIds
	} from './household-profile-display';

	const MAX_RESULTS = 15;

	let {
		household,
		households,
		duplicateIds,
		memberCount,
		loading,
		failed,
		onClose,
		onPick
	}: {
		household: Household;
		households: Household[];
		/** Families at what looks like the same address: listed first, with a badge. */
		duplicateIds: string[];
		memberCount: (householdId: string) => number;
		/** The family list is still on its way, or could not be fetched. */
		loading: boolean;
		failed: boolean;
		onClose: () => void;
		onPick: (source: Household) => void;
	} = $props();

	let search = $state('');

	const found = $derived.by(() => {
		const query = search.trim().toLowerCase();
		const isDuplicate = (h: Household) => duplicateIds.includes(h._id);
		return households
			.filter(
				(h) =>
					h._id !== household._id &&
					!isHouseholdReadOnly(h.status) &&
					`${h.label} ${householdAddressText(h)} ${withoutHouseholdIds(h.notes ?? '')}`
						.toLowerCase()
						.includes(query)
			)
			.sort((a, b) => Number(isDuplicate(b)) - Number(isDuplicate(a)));
	});
</script>

<HouseholdDialog
	title="รวมครอบครัว"
	description="เลือกครอบครัวที่จะนำมารวมเข้ากับ {household.label}"
	titleId="household-merge-title"
	widthClass="max-w-[640px]"
	{onClose}
>
	<div class="flex flex-col gap-1.5">
		<Label for="household-merge-search" class="text-[15px] font-semibold text-[#0F172A]">
			ค้นหาครอบครัว
		</Label>
		<Input
			id="household-merge-search"
			bind:value={search}
			autocomplete="off"
			placeholder="ชื่อครอบครัว ที่อยู่ หรือหมายเหตุ"
			class="h-12 rounded-[10px] text-base"
		/>
	</div>
	{#if loading}
		<p role="status" class={EMPTY_HINT}>กำลังโหลดรายชื่อครอบครัว...</p>
	{:else if failed}
		<p role="alert" class={EMPTY_HINT}>โหลดรายชื่อครอบครัวไม่สำเร็จ ลองเปิดหน้านี้ใหม่</p>
	{:else if found.length === 0}
		<p class={EMPTY_HINT}>ไม่พบครอบครัวที่ตรงกับคำค้น</p>
	{/if}
	<ul class="m-0 flex list-none flex-col gap-2 p-0">
		{#each found.slice(0, MAX_RESULTS) as family (family._id)}
			{@const duplicate = duplicateIds.includes(family._id)}
			<li
				class={[
					'flex flex-wrap items-center justify-between gap-x-3.5 gap-y-2.5 rounded-[10px] border p-3.5',
					duplicate ? 'border-amber-200 bg-amber-50' : 'border-[#E2E8F0] bg-white'
				]}
			>
				<div class="flex min-w-0 flex-[1_1_200px] flex-col gap-0.5">
					<span class="flex flex-wrap items-center gap-x-2 gap-y-1">
						<span class="font-bold break-words text-[#0F172A]">{family.label}</span>
						{#if duplicate}<HouseholdChip label="ที่อยู่อาจซ้ำ" tone="amber" dot />{/if}
					</span>
					<span class="text-sm break-words text-[#475569]">{householdAddressText(family)}</span>
					<span class="text-sm text-[#475569] tabular-nums">
						สมาชิก {memberCount(family._id)} คน
					</span>
				</div>
				<button
					type="button"
					aria-label="รวม {family.label} เข้าที่นี่"
					class={SECONDARY_BUTTON}
					onclick={() => onPick(family)}
				>
					<GitMerge class="size-4" />
					รวมเข้าที่นี่
				</button>
			</li>
		{/each}
	</ul>
	{#if found.length > MAX_RESULTS}
		<p class="m-0 text-sm text-[#64748B]">
			แสดง {MAX_RESULTS} จาก {found.length} ครอบครัว พิมพ์เพิ่มเพื่อค้นให้แคบลง
		</p>
	{/if}
	{#snippet footer()}
		<button type="button" class={SECONDARY_BUTTON} onclick={onClose}>ปิด</button>
	{/snippet}
</HouseholdDialog>
