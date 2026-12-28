<script lang="ts">
	import Backpack from '@lucide/svelte/icons/backpack';
	import type { Household } from '../../domain/people';
	import ProfileCard from '../profile-tabs/profile-card.svelte';
	import HouseholdAddButton from './household-add-button.svelte';
	import HouseholdEmpty from './household-empty.svelte';
	import HouseholdPhoto from './household-photo.svelte';

	let {
		household,
		canEdit,
		onEdit
	}: { household: Household; canEdit: boolean; onEdit: () => void } = $props();

	const description = $derived(household.assets?.description?.trim() ?? '');
	const imageUrl = $derived(household.assets?.image_url?.trim() || null);
</script>

<ProfileCard title="ของมีค่าและสัมภาระ" icon={Backpack} tone="amber">
	{#if description || imageUrl}
		<div class="flex min-w-0 flex-wrap items-start gap-4">
			{#if imageUrl}
				<HouseholdPhoto {imageUrl} alt="รูปทรัพย์สินของครอบครัว" />
			{/if}
			<p
				class={[
					'm-0 min-w-0 flex-[1_1_12rem] text-base break-words whitespace-pre-line',
					description ? 'text-[#0F172A]' : 'text-[#64748B]'
				]}
			>
				{description || 'ไม่มีรายละเอียด'}
			</p>
		</div>
	{:else}
		<HouseholdEmpty
			icon={Backpack}
			title={canEdit ? 'ยังไม่มีทรัพย์สิน' : 'ไม่มีทรัพย์สิน'}
			hint={canEdit
				? 'บันทึกของมีค่าและสัมภาระที่ครอบครัวนำมาด้วย'
				: 'ไม่มีข้อมูลของมีค่าหรือสัมภาระของครอบครัวนี้'}
			action={canEdit ? add : undefined}
		/>
	{/if}
</ProfileCard>

{#snippet add()}
	<HouseholdAddButton label="เพิ่มทรัพย์สิน" onclick={onEdit} />
{/snippet}
