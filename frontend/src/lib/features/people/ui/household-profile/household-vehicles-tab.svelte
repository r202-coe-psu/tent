<script lang="ts">
	import Bike from '@lucide/svelte/icons/bike';
	import Car from '@lucide/svelte/icons/car';
	import type { Household } from '../../domain/people';
	import ProfileCard from '../profile-tabs/profile-card.svelte';
	import HouseholdAddButton from './household-add-button.svelte';
	import HouseholdEmpty from './household-empty.svelte';
	import HouseholdField from './household-field.svelte';
	import { VEHICLE_LABEL } from './household-profile-display';

	let {
		household,
		canEdit,
		onEdit
	}: { household: Household; canEdit: boolean; onEdit: () => void } = $props();

	const vehicles = $derived(household.vehicles ?? []);
</script>

{#if vehicles.length > 0}
	<div class="grid min-w-0 grid-cols-1 items-start gap-4 @min-[800px]:grid-cols-2">
		<!-- Vehicles have no id and may repeat; the list is never reordered in place. -->
		{#each vehicles as vehicle, i (i)}
			<ProfileCard
				title={VEHICLE_LABEL[vehicle.type]}
				icon={vehicle.type === 'motorcycle' ? Bike : Car}
				tone="violet"
			>
				<dl class="m-0">
					<HouseholdField label="เลขทะเบียน" value={vehicle.license_plate} />
				</dl>
			</ProfileCard>
		{/each}
	</div>
{:else}
	<ProfileCard title="ยานพาหนะ" icon={Car} tone="violet">
		<HouseholdEmpty
			icon={Car}
			title={canEdit ? 'ยังไม่มียานพาหนะ' : 'ไม่มียานพาหนะ'}
			hint={canEdit
				? 'บันทึกรถที่ครอบครัวนำมาที่ศูนย์ พร้อมเลขทะเบียน'
				: 'ไม่มีข้อมูลยานพาหนะของครอบครัวนี้'}
			action={canEdit ? add : undefined}
		/>
	</ProfileCard>
{/if}

{#snippet add()}
	<HouseholdAddButton label="เพิ่มยานพาหนะ" onclick={onEdit} />
{/snippet}
