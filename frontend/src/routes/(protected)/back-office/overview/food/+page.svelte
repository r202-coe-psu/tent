<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { MealCoveragePanel } from '$lib/features/distribution';
	import { KioskBannerCallDialog, type CallBannerCandidate } from '$lib/features/kiosk-banners';
	import { shelterStore } from '$lib/stores/shelter.svelte';

	let callOpen = $state(false);
	let callCandidates = $state.raw<CallBannerCandidate[] | null>(null);
	// Bumped per open so the dialog starts again from step 1 with nobody ticked.
	let callSession = $state(0);

	function openCall(candidates: CallBannerCandidate[]) {
		callCandidates = candidates;
		callSession += 1;
		callOpen = true;
	}
</script>

<svelte:head>
	<title>ภาพรวมการแจกจ่ายอาหาร · SmartShelter</title>
</svelte:head>

<div class="p-4 sm:p-6">
	{#key shelterStore.selectedShelterCode}
		<MealCoveragePanel
			shelterCode={shelterStore.selectedShelterCode ?? undefined}
			onOpenPerson={(id) => goto(resolve(`/back-office/evacuee-management/edit/evacuee/${id}`))}
			onCallBanner={openCall}
		/>
		<!-- Mounted on the first call only, so the page does not load kiosk groups and devices up front. -->
		{#if shelterStore.selectedShelterCode && callCandidates}
			{#key callSession}
				<KioskBannerCallDialog
					bind:open={callOpen}
					shelterCode={shelterStore.selectedShelterCode}
					candidates={callCandidates}
					onconfirm={({ groupId, screen, prefill }) => {
						callOpen = false;
						// Names stay out of the URL: the prefill rides in history state.
						goto(
							resolve(
								`/back-office/kiosks/banners/new?group=${encodeURIComponent(groupId)}&screen=${screen}`
							),
							{ state: { bannerPrefill: prefill } }
						);
					}}
				/>
			{/key}
		{/if}
	{/key}
</div>
