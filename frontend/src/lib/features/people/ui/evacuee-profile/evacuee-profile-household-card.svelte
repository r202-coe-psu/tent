<script lang="ts">
	import Home from '@lucide/svelte/icons/home';
	import Pencil from '@lucide/svelte/icons/pencil';
	import { Button } from '$lib/components/ui/button/index.js';
	import { useMasterData, formatMasterLabel } from '$lib/features/master-data';
	import { isHouseholdReadOnly, type Evacuee, type Household } from '../../domain/people';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { EVACUEE_PROFILE_I18N } from '../_constants/evacuee-profile.i18n';
	import EvacueeProfileCard from './evacuee-profile-card.svelte';
	import { PROFILE_CHIP_CLASS, PROFILE_CHIP_TONE } from './tabs/evacuee-profile-tab-style';

	let {
		evacuee,
		household,
		readonly,
		onOpenAddressModal,
		onOpenHouseholdModal
	}: {
		evacuee: Evacuee;
		household: Household | null;
		readonly: boolean;
		onOpenAddressModal: () => void;
		onOpenHouseholdModal: () => void;
	} = $props();

	const housingTypeQuery = useMasterData(() => 'housing_type');

	const t = $derived(getTranslation(EVACUEE_PROFILE_I18N, langState.current).householdCard);

	const isHead = $derived(!!household && household.head_evacuee_id === evacuee._id);

	const housingTypeLabel = $derived.by(() => {
		const code = household?.housing_type;
		if (!code) return null;
		const item = (housingTypeQuery.data?.items ?? []).find((i) => i.code === code);
		return item ? formatMasterLabel(item, langState.current) : code;
	});

	const addressLine = $derived.by(() => {
		if (!household) return null;
		const parts = [
			household.address_no || '',
			household.village_no || '',
			household.subdistrict ? t.subdistrict(household.subdistrict) : '',
			household.district ? t.district(household.district) : '',
			household.province ? t.province(household.province) : '',
			household.postal_code || ''
		]
			.map((p) => p.trim())
			.filter(Boolean);
		return parts.length > 0 ? parts.join(' ') : null;
	});
</script>

<EvacueeProfileCard
	title={t.title}
	icon={Home}
	tab="family"
	editAria={readonly ? undefined : t.editAffiliationAria}
	onOpenEdit={onOpenHouseholdModal}
>
	{#if !household}
		<div
			class="rounded-[10px] border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-4 py-6 text-center"
		>
			<p class="text-sm font-semibold text-[#0F172A]">{t.noHouseholdTitle}</p>
			<p class="mt-1 text-sm text-[#64748B]">{t.noHouseholdBody}</p>
			{#if !readonly}
				<Button class="mt-4" variant="outline" onclick={onOpenHouseholdModal}>
					{t.linkHousehold}
				</Button>
			{/if}
		</div>
	{:else}
		<div class="@container flex min-w-0 flex-col gap-4">
			<div class="flex flex-wrap items-start justify-between gap-2">
				<div class="min-w-0">
					<span class="block text-[13px] font-medium text-[#64748B]">{t.householdName}</span>
					<span class="mt-0.5 block text-base font-semibold break-words text-[#0F172A]">
						{household.label || '—'}
					</span>
				</div>
				<div class="flex flex-wrap items-center gap-1.5">
					<span class={[PROFILE_CHIP_CLASS, PROFILE_CHIP_TONE.sky]}>
						{t.householdStatus[household.status] ?? household.status}
					</span>
					<span
						class={[PROFILE_CHIP_CLASS, isHead ? PROFILE_CHIP_TONE.green : PROFILE_CHIP_TONE.slate]}
					>
						{isHead ? t.roleHead : t.roleMember}
					</span>
				</div>
			</div>

			<div class="grid min-w-0 grid-cols-1 gap-x-6 gap-y-4 @min-[420px]:grid-cols-2">
				{#if housingTypeLabel}
					<div class="min-w-0">
						<span class="block text-[13px] font-medium text-[#64748B]">{t.housingType}</span>
						<span class="mt-0.5 block text-base font-semibold break-words text-[#0F172A]">
							{housingTypeLabel}
						</span>
					</div>
				{/if}
				{#if household.residence_landmark}
					<div class="min-w-0">
						<span class="block text-[13px] font-medium text-[#64748B]">{t.landmark}</span>
						<span class="mt-0.5 block text-base font-semibold break-words text-[#0F172A]">
							{household.residence_landmark}
						</span>
					</div>
				{/if}
				{#if household.municipality_zone || household.community}
					<div class="min-w-0 @min-[420px]:col-span-2">
						<span class="block text-[13px] font-medium text-[#64748B]">{t.zoneCommunity}</span>
						<span class="mt-0.5 block text-base font-semibold break-words text-[#0F172A]">
							{#if household.municipality_zone}
								{t.zone(household.municipality_zone)}
							{/if}
							{#if household.community}
								{household.municipality_zone ? ' · ' : ''}{t.community(household.community)}
							{/if}
						</span>
					</div>
				{/if}
			</div>

			<div class="flex min-w-0 flex-col gap-2 border-t border-[#E2E8F0] pt-3">
				<div class="flex items-center justify-between gap-2">
					<span class="text-[13px] font-medium text-[#64748B]">{t.address}</span>
					{#if !readonly && !isHouseholdReadOnly(household.status)}
						<button
							type="button"
							onclick={onOpenAddressModal}
							class="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-[10px] px-2 py-1 text-sm font-semibold text-[#124481] transition-colors hover:bg-[#F1F5F9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7]"
						>
							<Pencil class="size-3.5" />
							{t.editAddress}
						</button>
					{/if}
				</div>
				<span class="block text-base font-semibold break-words text-[#0F172A]">
					{#if addressLine}
						{addressLine}
					{:else}
						<span class="font-medium text-[#64748B] italic">{t.noAddress}</span>
					{/if}
				</span>
			</div>

			{#if household.notes}
				<div class="min-w-0 border-t border-[#E2E8F0] pt-3">
					<span class="block text-[13px] font-medium text-[#64748B]">{t.notes}</span>
					<span class="mt-0.5 block text-base font-semibold break-words text-[#0F172A]">
						{household.notes}
					</span>
				</div>
			{/if}
		</div>
	{/if}
</EvacueeProfileCard>
