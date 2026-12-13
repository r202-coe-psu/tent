<script lang="ts">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { EvacueeFoodPanel } from '$lib/features/distribution';
	import { EvacueeIncidentsPanel } from '$lib/features/incidents';
	import {
		ConsentGiverCard,
		EmergencyContactOfList,
		EvacueeProfileView,
		evacueeProfilePath
	} from '$lib/features/people';
	import { EvacueeReferralsPanel } from '$lib/features/referrals';
	import { getShelterCode } from '$lib/db/shelter';

	let {
		evacueeId,
		profileHref = (id: string) =>
			resolve(evacueeProfilePath(id, page.url, page.params.shelter ?? getShelterCode()) as '/'),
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
			shelterCode={getShelterCode()}
		/>
	{/snippet}
	{#snippet familyExtra({ evacuee })}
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
