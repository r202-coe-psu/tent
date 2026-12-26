<script lang="ts">
	import Package from '@lucide/svelte/icons/package';
	import {
		isHouseholdReadOnly,
		petSpeciesLabel,
		type Household,
		type PetGroup
	} from '../../domain/people';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { EVACUEE_PROFILE_I18N } from '../_constants/evacuee-profile.i18n';
	import EvacueeProfileCard from './evacuee-profile-card.svelte';

	let {
		household,
		readonly,
		onOpenAssetModal
	}: {
		household: Household | null;
		readonly: boolean;
		onOpenAssetModal: () => void;
	} = $props();

	const t = $derived(getTranslation(EVACUEE_PROFILE_I18N, langState.current).assetsCard);

	const canEdit = $derived(!!household && !readonly && !isHouseholdReadOnly(household.status));
	const vehicleLines = $derived(
		(household?.vehicles ?? []).map((vehicle) =>
			[t.vehicleTypes[vehicle.type], vehicle.license_plate && t.licensePlate(vehicle.license_plate)]
				.filter(Boolean)
				.join(' · ')
		)
	);
	const petLines = $derived(
		(household?.pets ?? []).map((pet: PetGroup) =>
			[
				`${petSpeciesLabel(pet.species, langState.current)}${pet.count > 1 ? ` ×${pet.count}` : ''}`,
				pet.has_cage ? t.hasCage : null,
				pet.notes?.trim() || null
			]
				.filter(Boolean)
				.join(' · ')
		)
	);
	const valuables = $derived(household?.assets?.description?.trim() || null);
</script>

<EvacueeProfileCard
	title={t.title}
	icon={Package}
	tab="general"
	editAria={canEdit ? t.editAria : undefined}
	onOpenEdit={onOpenAssetModal}
>
	{#if !household}
		<p class="text-sm text-[#64748B]">{t.noHousehold}</p>
	{:else}
		<!-- Design .fgrid: pets + belongings side by side (wide card), vehicles full width -->
		<div class="@container min-w-0">
			<div class="grid min-w-0 grid-cols-1 gap-x-6 gap-y-4 @min-[420px]:grid-cols-2">
				{#snippet field(label: string, lines: string[])}
					<span class="block text-[13px] font-medium text-[#64748B]">{label}</span>
					{#each lines as line, i (`${i}-${line}`)}
						<span class="mt-0.5 block text-base font-semibold break-words text-[#0F172A]">
							{line}
						</span>
					{:else}
						<span class="mt-0.5 block text-base font-semibold text-[#0F172A]">{t.noItems}</span>
					{/each}
				{/snippet}
				<div class="min-w-0">{@render field(t.pets, petLines)}</div>
				<div class="min-w-0">{@render field(t.valuables, valuables ? [valuables] : [])}</div>
				<div class="min-w-0 @min-[420px]:col-span-2">{@render field(t.vehicles, vehicleLines)}</div>
			</div>
		</div>
	{/if}
</EvacueeProfileCard>
