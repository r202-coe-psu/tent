<script lang="ts">
	import Home from '@lucide/svelte/icons/home';
	import Crown from '@lucide/svelte/icons/crown';
	import { useShelter } from '$lib/features/shelters';
	import { shelterStore } from '$lib/stores/shelter.svelte';
	import { getShelterCode } from '$lib/db/shelter';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { useHousehold, useHouseholdMembers } from '../../../application/queries';
	import {
		evacueeAgeYears,
		formatPersonName,
		genderLabel,
		zoneLabel,
		type Evacuee
	} from '../../../domain/people';
	import { RELATIONS_I18N } from './relations.i18n';

	let {
		evacuee,
		profileHref
	}: {
		evacuee: Evacuee;
		/** Route-specific profile URL of one evacuee. */
		profileHref: (evacueeId: string) => string;
	} = $props();

	const t = $derived(getTranslation(RELATIONS_I18N, langState.current).householdHead);

	const householdQuery = useHousehold(() => evacuee.household_id ?? '');
	const membersQuery = useHouseholdMembers(() => evacuee.household_id ?? undefined);
	const shelterQuery = useShelter(() => shelterStore.selectedShelterCode ?? getShelterCode());

	const household = $derived(householdQuery.data ?? null);
	const members = $derived(membersQuery.data ?? []);
	const isHead = $derived(!!household && household.head_evacuee_id === evacuee._id);
	const head = $derived(
		household?.head_evacuee_id
			? (members.find((m) => m._id === household.head_evacuee_id) ?? null)
			: null
	);
	const headMeta = $derived.by(() => {
		if (!head) return '';
		const age = evacueeAgeYears(head);
		const zone = head.current_stay.zone
			? t.zone(zoneLabel(head.current_stay.zone, shelterQuery.data?.zones))
			: '';
		return [genderLabel(head.gender, langState.current), age != null ? t.age(age) : '', zone]
			.filter(Boolean)
			.join(' · ');
	});
</script>

<section class="space-y-4 rounded-xl border border-slate-200/80 bg-white p-5 shadow-2xs">
	{#if !evacuee.household_id || !household}
		<div class="flex items-center gap-2.5">
			<Home class="size-4.5 text-teal-700" aria-hidden="true" />
			<h3 class="text-base font-bold text-slate-900">{t.noHouseholdTitle}</h3>
		</div>
	{:else}
		<div class="flex items-center gap-2.5">
			<span
				class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-teal-100 text-teal-700"
			>
				<Home class="size-4.5" aria-hidden="true" />
			</span>
			<div class="min-w-0">
				<h3 class="text-base font-bold text-slate-900">{t.title(household.label)}</h3>
				<span class="text-sm text-slate-500">
					{t.subtitle(members.length, isHead ? t.roleHead : t.roleMember)}
				</span>
			</div>
		</div>

		<div class="flex items-center gap-3 rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-3">
			<span
				aria-hidden="true"
				class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-teal-100 text-teal-700"
			>
				<Crown class="size-5" />
			</span>
			<div class="min-w-0">
				<span class="block text-sm font-semibold text-teal-900">{t.headLabel}</span>
				{#if isHead}
					<p class="text-base font-bold text-slate-900">{formatPersonName(evacuee)}</p>
					<span class="block text-sm text-slate-500">{t.thisPerson}</span>
				{:else if head}
					<a
						href={profileHref(head._id)}
						class="text-base font-semibold text-sky-700 underline-offset-2 hover:underline"
					>
						{formatPersonName(head)}
					</a>
					<span class="block text-sm text-slate-500 tabular-nums">{headMeta}</span>
				{:else}
					<span class="block text-sm text-slate-500 italic">{t.noHead}</span>
				{/if}
			</div>
		</div>
	{/if}
</section>
