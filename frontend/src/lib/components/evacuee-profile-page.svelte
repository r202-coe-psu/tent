<script lang="ts">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import { EvacueeFoodPanel } from '$lib/features/distribution';
	import { EvacueeIncidentsPanel } from '$lib/features/incidents';
	import {
		ConsentGiverCard,
		EmergencyContactOfList,
		EvacueeProfileView,
		HouseholdHeadSummary
	} from '$lib/features/people';
	import { EvacueeReferralsPanel } from '$lib/features/referrals';
	import { shelterStore } from '$lib/stores/shelter.svelte';

	let {
		evacueeId,
		profileHref = (id: string) =>
			resolve('/back-office/evacuee-management/edit/evacuee/[id]', { id }),
		backLink
	}: {
		evacueeId: string;
		profileHref?: (id: string) => string;
		backLink?: Snippet;
	} = $props();

	const fullName = (e: { first_name?: string; last_name?: string }) =>
		[e.first_name, e.last_name].filter(Boolean).join(' ');
</script>

<EvacueeProfileView {evacueeId} {backLink}>
	{#snippet generalExtra({ evacuee })}
		<EvacueeReferralsPanel
			evacueeId={evacuee._id}
			evacueeName={fullName(evacuee)}
			shelterCode={shelterStore.selectedShelterCode ?? null}
		/>
	{/snippet}
	{#snippet familyExtra({ evacuee })}
		<HouseholdHeadSummary {evacuee} {profileHref} />
		<EmergencyContactOfList {evacuee} {profileHref} />
	{/snippet}
	{#snippet foodPanel({ evacuee })}
		<EvacueeFoodPanel {evacuee} {profileHref} />
	{/snippet}
	{#snippet incidentsPanel({ evacuee })}
		<EvacueeIncidentsPanel evacueeId={evacuee._id} evacueeName={fullName(evacuee)} />
	{/snippet}
	{#snippet consentExtra({ evacuee })}
		<ConsentGiverCard {evacuee} {profileHref} />
	{/snippet}
</EvacueeProfileView>
