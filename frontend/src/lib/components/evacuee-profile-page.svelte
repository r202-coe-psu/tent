<script lang="ts">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { isPageOffered, useModuleStatus } from '$lib/features/deploy-modules';
	import { EvacueeFoodPanel } from '$lib/features/distribution';
	import { EvacueeIncidentsPanel } from '$lib/features/incidents';
	import {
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

	const moduleStatusQuery = useModuleStatus();
	// An edge has no referrals to show or start (FR-29).
	const referralsOffered = $derived(
		isPageOffered('/back-office/referrals', moduleStatusQuery.data)
	);

	const fullName = (e: { first_name?: string; last_name?: string }) =>
		[e.first_name, e.last_name].filter(Boolean).join(' ');
</script>

<EvacueeProfileView {evacueeId} {backLink}>
	{#snippet generalExtra({ evacuee })}
		{#if referralsOffered}
			<EvacueeReferralsPanel
				evacueeId={evacuee._id}
				evacueeName={fullName(evacuee)}
				shelterCode={getShelterCode()}
			/>
		{/if}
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
</EvacueeProfileView>
