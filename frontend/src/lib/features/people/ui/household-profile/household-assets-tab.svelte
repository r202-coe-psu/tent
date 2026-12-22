<script lang="ts">
	import Backpack from '@lucide/svelte/icons/backpack';
	import Bike from '@lucide/svelte/icons/bike';
	import Car from '@lucide/svelte/icons/car';
	import Cat from '@lucide/svelte/icons/cat';
	import Dog from '@lucide/svelte/icons/dog';
	import PawPrint from '@lucide/svelte/icons/paw-print';
	import Plus from '@lucide/svelte/icons/plus';
	import { petSpeciesLabel, type Household } from '../../domain/people';
	import ProfileCard from '../profile-tabs/profile-card.svelte';
	import HouseholdEmpty from './household-empty.svelte';
	import { EMPTY_HINT, PRIMARY_BUTTON } from './household-profile-display';

	let {
		household,
		canEdit,
		onEdit
	}: { household: Household; canEdit: boolean; onEdit: () => void } = $props();

	const VEHICLE = {
		car: { label: 'รถยนต์', icon: Car },
		motorcycle: { label: 'รถจักรยานยนต์', icon: Bike },
		other: { label: 'อื่นๆ', icon: Car }
	} as const;
	const PET_ICON = { dog: Dog, cat: Cat, other: PawPrint } as const;

	const vehicles = $derived(household.vehicles ?? []);
	const pets = $derived(household.pets ?? []);
	const petCount = $derived(pets.reduce((sum, pet) => sum + pet.count, 0));
	const valuables = $derived(household.assets?.description?.trim() ?? '');
	const row =
		'flex items-center gap-3 rounded-[10px] border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5';
</script>

{#if vehicles.length + pets.length === 0 && !valuables}
	<ProfileCard title="ทรัพย์สินและสัตว์เลี้ยง" icon={Backpack} tone="amber">
		<HouseholdEmpty
			title="ยังไม่มีรายการ"
			hint={canEdit
				? 'บันทึกยานพาหนะ สัตว์เลี้ยง หรือของมีค่าที่ครอบครัวนำมาด้วย'
				: 'ไม่มีข้อมูลยานพาหนะ สัตว์เลี้ยง หรือของมีค่า'}
			action={canEdit ? add : undefined}
		/>
	</ProfileCard>
{:else}
	<div class="grid min-w-0 grid-cols-1 items-start gap-4 @min-[880px]:grid-cols-3">
		<ProfileCard title="ยานพาหนะ" subtitle="{vehicles.length} คัน" icon={Car} tone="amber">
			{#if vehicles.length > 0}
				<ul class="m-0 flex list-none flex-col gap-2 p-0">
					<!-- Vehicles have no id and may repeat; the list is never reordered in place. -->
					{#each vehicles as vehicle, i (i)}
						{@const { label, icon: Icon } = VEHICLE[vehicle.type]}
						<li class={row}>
							<Icon class="size-5 shrink-0 text-[#64748B]" aria-hidden="true" />
							<span class="flex min-w-0 flex-col">
								<span class="font-semibold text-[#0F172A]">{label}</span>
								<span class="text-sm break-words text-[#64748B]">
									{vehicle.license_plate ? `ทะเบียน ${vehicle.license_plate}` : 'ไม่ระบุทะเบียน'}
								</span>
							</span>
						</li>
					{/each}
				</ul>
			{:else}
				<p class={EMPTY_HINT}>ไม่มียานพาหนะ</p>
			{/if}
		</ProfileCard>

		<ProfileCard title="สัตว์เลี้ยง" subtitle="{petCount} ตัว" icon={PawPrint} tone="amber">
			{#if pets.length > 0}
				<ul class="m-0 flex list-none flex-col gap-2 p-0">
					{#each pets as pet, i (i)}
						{@const Icon = PET_ICON[pet.species]}
						<li class={row}>
							<Icon class="size-5 shrink-0 text-[#64748B]" aria-hidden="true" />
							<span class="flex min-w-0 flex-col">
								<span class="font-semibold text-[#0F172A] tabular-nums">
									{petSpeciesLabel(pet.species)}
									{pet.count} ตัว
								</span>
								<span class="text-sm break-words text-[#64748B]">
									{[pet.has_cage ? 'มีกรง' : 'ไม่มีกรง', pet.notes].filter(Boolean).join(' · ')}
								</span>
							</span>
						</li>
					{/each}
				</ul>
			{:else}
				<p class={EMPTY_HINT}>ไม่มีสัตว์เลี้ยง</p>
			{/if}
		</ProfileCard>

		<ProfileCard title="ของมีค่าและสัมภาระ" icon={Backpack} tone="amber">
			{#if valuables}
				<p class="m-0 break-words whitespace-pre-line text-[#0F172A]">{valuables}</p>
			{:else}
				<p class={EMPTY_HINT}>ไม่มีรายการ</p>
			{/if}
		</ProfileCard>
	</div>
{/if}

{#snippet add()}
	<button type="button" aria-haspopup="dialog" class={PRIMARY_BUTTON} onclick={onEdit}>
		<Plus class="size-4" />
		เพิ่มรายการ
	</button>
{/snippet}
