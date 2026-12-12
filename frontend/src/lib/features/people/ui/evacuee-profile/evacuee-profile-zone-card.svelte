<script lang="ts">
	import MapPin from '@lucide/svelte/icons/map-pin';
	import type { Evacuee } from '$lib/features/people';
	import { zoneLabel } from '$lib/features/people';
	import { useShelter } from '$lib/features/shelters';
	import { shelterStore } from '$lib/stores/shelter.svelte';
	import { getShelterCode } from '$lib/db/shelter';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { EVACUEE_PROFILE_I18N } from '../_constants/evacuee-profile.i18n';
	import EvacueeProfileCard from './evacuee-profile-card.svelte';
	import { formatProfileDateTime } from './tabs/evacuee-profile-format';

	let {
		evacuee,
		shelterName,
		readonly,
		onOpenEdit
	}: {
		evacuee: Evacuee;
		shelterName: string;
		readonly: boolean;
		onOpenEdit: () => void;
	} = $props();

	const shelterQuery = useShelter(() => shelterStore.selectedShelterCode ?? getShelterCode());
	const shelterZones = $derived(shelterQuery.data?.zones ?? []);
	const t = $derived(getTranslation(EVACUEE_PROFILE_I18N, langState.current).zoneCard);
</script>

<EvacueeProfileCard
	title={t.title}
	icon={MapPin}
	tab="general"
	editAria={readonly ? undefined : t.editAria}
	{onOpenEdit}
>
	<!-- Design .fgrid: 2 columns, small gray label over bold value -->
	<div class="grid min-w-0 grid-cols-2 gap-x-6 gap-y-4">
		<div class="col-span-2 min-w-0">
			<span class="block text-[13px] font-medium text-[#64748B]">{t.shelter}</span>
			<span class="mt-0.5 block text-base font-semibold break-words text-[#0F172A]">
				{shelterName}
			</span>
		</div>
		<div class="min-w-0">
			<span class="block text-[13px] font-medium text-[#64748B]">{t.livingZone}</span>
			<span class="mt-0.5 block text-base font-semibold break-words text-[#0F172A]">
				{t.zone(zoneLabel(evacuee.current_stay.zone, shelterZones))}
			</span>
		</div>
		<div class="min-w-0">
			<span class="block text-[13px] font-medium text-[#64748B]">{t.since}</span>
			<span class="mt-0.5 block text-base font-semibold text-[#0F172A] tabular-nums">
				{formatProfileDateTime(evacuee.current_stay.since, langState.current) || '-'}
			</span>
		</div>
	</div>
</EvacueeProfileCard>
