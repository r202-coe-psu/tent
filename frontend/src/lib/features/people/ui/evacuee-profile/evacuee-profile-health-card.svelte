<script lang="ts">
	import Heart from '@lucide/svelte/icons/heart';
	import PersonStanding from '@lucide/svelte/icons/person-standing';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import type { Evacuee, Medical, Screening } from '$lib/features/people';
	import { ewarSymptomLabel } from '$lib/features/people';
	import {
		CR112_VULNERABLE_GROUP_ACTIVE,
		formatMasterLabel,
		formatMasterLabelByCode,
		useMasterData
	} from '$lib/features/master-data';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { EVACUEE_PROFILE_I18N } from '../_constants/evacuee-profile.i18n';
	import EvacueeProfileCard from './evacuee-profile-card.svelte';
	import { PROFILE_CHIP_CLASS, PROFILE_CHIP_TONE } from './tabs/evacuee-profile-tab-style';

	let {
		evacuee,
		medical,
		screening,
		readonly,
		onOpenEdit
	}: {
		evacuee: Evacuee;
		medical: Medical | null;
		screening: Screening | null;
		readonly: boolean;
		onOpenEdit: () => void;
	} = $props();

	const t = $derived(getTranslation(EVACUEE_PROFILE_I18N, langState.current).healthCard);

	const chronicDiseaseQuery = useMasterData(() => 'chronic_disease');
	/** #649 — conditions hold `chronic_disease` codes or free text. */
	// Dedupe after mapping: legacy data may hold both `diabetes` and "เบาหวาน".
	const conditionLabels = $derived([
		...new Set(
			(medical?.conditions ?? []).map(
				(c) =>
					formatMasterLabelByCode(c, chronicDiseaseQuery.data?.items ?? [], langState.current) || c
			)
		)
	]);

	const allergyQuery = useMasterData(() => 'allergy');
	/** #648 — allergies hold `allergy` codes or free text. */
	// Deduped after mapping, like conditions: the labels key the {#each} below.
	const allergyLabels = $derived([
		...new Set(
			(medical?.allergies ?? []).map(
				(a) => formatMasterLabelByCode(a, allergyQuery.data?.items ?? [], langState.current) || a
			)
		)
	]);

	const vulnerableGroupQuery = useMasterData(() => 'vulnerable_group');
	function vulnerableLabel(code: string): string {
		const fromMaster = vulnerableGroupQuery.data?.items.find((i) => i.code === code);
		if (fromMaster) return formatMasterLabel(fromMaster, langState.current);
		const fallback = CR112_VULNERABLE_GROUP_ACTIVE.find((i) => i.code === code);
		return fallback ? formatMasterLabel(fallback, langState.current) : code;
	}

	const careTrack = $derived(medical?.track ?? screening?.track ?? 'normal');
	const isFastTrack = $derived(careTrack === 'fast_track');
	const hasEwarSymptoms = $derived(!!screening && screening.symptoms.length > 0);
	const vulnerableGroupLabels = $derived([
		...new Set((evacuee.vulnerable_groups ?? []).map((code) => vulnerableLabel(code)))
	]);
	const specialNeeds = $derived([...new Set(evacuee.special_needs ?? [])]);

	const bloodGroup = $derived(
		medical?.blood_group && medical.blood_group !== 'unknown' ? medical.blood_group : null
	);
</script>

<!-- Design: two cards side by side (auto-fit 340px, gap 20); stacked below that width -->
<div class="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(340px,100%),1fr))] gap-5">
	<EvacueeProfileCard
		title={t.title}
		icon={Heart}
		tab="health"
		editAria={readonly ? undefined : t.editAria}
		{onOpenEdit}
	>
		<!-- Design .fgrid (2 columns): label 13/500 slate, value 16/600 ink -->
		<div class="grid min-w-0 grid-cols-2 gap-x-6 gap-y-4 max-[640px]:gap-x-4 max-[640px]:gap-y-3">
			<div class="min-w-0">
				<span class="block text-[13px] font-medium text-[#64748B]">{t.conditions}</span>
				<span class="mt-0.5 block text-base font-semibold break-words text-[#0F172A]">
					{conditionLabels.length ? conditionLabels.join(', ') : t.noConditions}
				</span>
			</div>
			<div class="min-w-0">
				<span class="block text-[13px] font-medium text-[#64748B]">{t.bloodGroup}</span>
				<span class="mt-0.5 block text-base font-semibold break-words text-[#0F172A]">
					{bloodGroup ?? t.unspecified}
				</span>
			</div>
			<div class="col-span-full min-w-0">
				<span class="block text-[13px] font-medium text-[#64748B]">{t.medications}</span>
				<span class="mt-0.5 block text-base font-semibold break-words text-[#0F172A]">
					{medical?.medications?.length ? medical.medications.join(', ') : t.unspecified}
				</span>
			</div>
			<div class="col-span-full min-w-0">
				<span class="block text-[13px] font-medium text-[#64748B]">{t.allergies}</span>
				{#if allergyLabels.length}
					<span class="mt-1.5 flex flex-wrap gap-2">
						{#each allergyLabels as label (label)}
							<span class={PROFILE_CHIP_CLASS} style={PROFILE_CHIP_TONE.amber}>
								<TriangleAlert class="size-3" aria-hidden="true" />
								{label}
							</span>
						{/each}
					</span>
				{:else}
					<span class="mt-0.5 block text-base font-semibold text-[#0F172A]">{t.unspecified}</span>
				{/if}
			</div>

			<!-- Extra clinical detail the design omits; shown only when the data has it -->
			{#if isFastTrack}
				<div class="col-span-full min-w-0">
					<span class="block text-[13px] font-medium text-[#64748B]">{t.careTrack}</span>
					<span class="mt-1.5 flex flex-wrap gap-2">
						<span class={PROFILE_CHIP_CLASS} style={PROFILE_CHIP_TONE.rose}>{t.fastTrack}</span>
					</span>
				</div>
			{/if}
			{#if hasEwarSymptoms}
				<div class="col-span-full min-w-0">
					<span class="block text-[13px] font-medium text-[#64748B]">{t.ewar}</span>
					<span class="mt-1.5 flex flex-wrap gap-2">
						{#each [...new Set(screening!.symptoms)] as sym (sym)}
							<span class={PROFILE_CHIP_CLASS} style={PROFILE_CHIP_TONE.rose}>
								{ewarSymptomLabel(sym, langState.current)}
							</span>
						{/each}
					</span>
					<span class="mt-1.5 block text-[13px] font-medium text-[#B91C1C]">{t.shouldIsolate}</span>
				</div>
			{/if}
			{#if screening?.notes}
				<div class="col-span-full min-w-0">
					<span class="block text-[13px] font-medium text-[#64748B]">{t.generalSymptoms}</span>
					<span class="mt-0.5 block text-base font-semibold break-words text-[#0F172A]">
						{screening.notes}
					</span>
				</div>
			{/if}
			{#if medical?.notes}
				<div class="col-span-full min-w-0">
					<span class="block text-[13px] font-medium text-[#64748B]">{t.careNotes}</span>
					<span class="mt-0.5 block text-base font-semibold break-words text-[#0F172A]">
						{medical.notes}
					</span>
				</div>
			{/if}
		</div>
	</EvacueeProfileCard>

	<!-- Vulnerable groups and special needs are saved by the same health form -->
	<EvacueeProfileCard
		title={t.vulnerableTitle}
		icon={PersonStanding}
		tab="health"
		editAria={readonly ? undefined : t.editAria}
		{onOpenEdit}
	>
		<div class="grid min-w-0 grid-cols-2 gap-x-6 gap-y-4 max-[640px]:gap-x-4 max-[640px]:gap-y-3">
			<div class="col-span-full min-w-0">
				<span class="block text-[13px] font-medium text-[#64748B]">{t.vulnerableGroups}</span>
				{#if vulnerableGroupLabels.length > 0}
					<span class="mt-1.5 flex flex-wrap gap-2">
						{#each vulnerableGroupLabels as label (label)}
							<span class={PROFILE_CHIP_CLASS} style={PROFILE_CHIP_TONE.rose}>
								{label}
							</span>
						{/each}
					</span>
				{:else}
					<span class="mt-0.5 block text-base font-semibold text-[#0F172A]">
						{t.noVulnerableGroups}
					</span>
				{/if}
			</div>
			<div class="col-span-full min-w-0">
				<span class="block text-[13px] font-medium text-[#64748B]">{t.specialNeeds}</span>
				{#if specialNeeds.length > 0}
					<span class="mt-1.5 flex flex-wrap gap-2">
						{#each specialNeeds as need (need)}
							<span class={PROFILE_CHIP_CLASS} style={PROFILE_CHIP_TONE.sky}>{need}</span>
						{/each}
					</span>
				{:else}
					<span class="mt-0.5 block text-base font-semibold text-[#0F172A]">
						{t.noSpecialNeeds}
					</span>
				{/if}
			</div>
		</div>
	</EvacueeProfileCard>
</div>
