<script lang="ts">
	import House from '@lucide/svelte/icons/house';
	import MapPin from '@lucide/svelte/icons/map-pin';
	import Plus from '@lucide/svelte/icons/plus';
	import { DEFAULT_HOUSING_TYPE_ITEMS_TH } from '../../domain/housing-type-ui';
	import type { Household } from '../../domain/people';
	import ProfileCard from '../profile-tabs/profile-card.svelte';
	import HouseholdChip from './household-chip.svelte';
	import HouseholdEmpty from './household-empty.svelte';
	import HouseholdField from './household-field.svelte';
	import { PRIMARY_BUTTON, hasAddress } from './household-profile-display';

	let {
		household,
		canEdit,
		onEdit
	}: { household: Household; canEdit: boolean; onEdit: () => void } = $props();

	const join = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' ');
	const housingType = $derived(
		DEFAULT_HOUSING_TYPE_ITEMS_TH.find((i) => i.value === household.housing_type)?.label
	);
	const filled = $derived(
		hasAddress(household) || Boolean(household.municipality_zone || household.community)
	);
</script>

<div class="grid min-w-0 grid-cols-1 items-start gap-4 @min-[880px]:grid-cols-2">
	<ProfileCard
		title="ที่อยู่"
		icon={MapPin}
		tone="sky"
		editAria="แก้ไขที่อยู่"
		onOpenEdit={canEdit && filled ? onEdit : undefined}
	>
		{#if filled}
			<dl class="m-0 grid grid-cols-2 gap-x-6 gap-y-4">
				<HouseholdField
					label="บ้านเลขที่ / หมู่"
					value={join(household.address_no, household.village_no && `หมู่ ${household.village_no}`)}
				/>
				<HouseholdField label="ตำบล" value={household.subdistrict} />
				<HouseholdField label="อำเภอ" value={household.district} />
				<HouseholdField
					label="จังหวัด / รหัสไปรษณีย์"
					value={join(household.province, household.postal_code)}
				/>
				<HouseholdField label="เขตเทศบาล" value={household.municipality_zone} />
				<HouseholdField label="ชุมชน" value={household.community} />
			</dl>
		{:else}
			<HouseholdEmpty
				title="ยังไม่มีที่อยู่"
				hint={canEdit
					? 'เพิ่มที่อยู่เพื่อให้ระบบช่วยตรวจครอบครัวที่ลงทะเบียนซ้ำ'
					: 'ไม่มีข้อมูลที่อยู่ของครอบครัวนี้'}
				action={canEdit ? add : undefined}
			/>
		{/if}
	</ProfileCard>

	<ProfileCard title="ลักษณะที่อยู่อาศัย" icon={House} tone="sky" action={viewOnly}>
		<dl class="m-0 grid grid-cols-2 gap-x-6 gap-y-4">
			<HouseholdField label="ประเภทที่อยู่อาศัย" value={housingType} />
			<HouseholdField label="จุดสังเกต" value={household.residence_landmark} />
		</dl>
		{#if household.housing_type === 'apartment_dorm'}
			<dl class="m-0 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-[#E2E8F0] pt-4">
				<HouseholdField label="ชื่อหอพัก" value={household.dorm_name} />
				<HouseholdField label="อาคาร" value={household.dorm_building} />
				<HouseholdField label="ชั้น" value={household.dorm_floor} />
				<HouseholdField label="ห้อง" value={household.dorm_room} />
			</dl>
		{/if}
	</ProfileCard>
</div>

{#snippet viewOnly()}
	<HouseholdChip label="แสดงอย่างเดียว" />
{/snippet}

{#snippet add()}
	<button type="button" aria-haspopup="dialog" class={PRIMARY_BUTTON} onclick={onEdit}>
		<Plus class="size-4" />
		เพิ่มที่อยู่
	</button>
{/snippet}
