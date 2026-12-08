<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { MealCoveragePanel } from '$lib/features/distribution';
	import { KioskBannerCallDialog, type CallBannerPrefill } from '$lib/features/kiosk-banners';
	import { shelterStore } from '$lib/stores/shelter.svelte';

	let callOpen = $state(false);
	// Raw, not a deep proxy: it goes into `history.pushState`, which cannot clone a proxy.
	let callPrefill = $state.raw<CallBannerPrefill | null>(null);

	function openCall(prefill: CallBannerPrefill) {
		callPrefill = prefill;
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
		{#if shelterStore.selectedShelterCode && callPrefill}
			<KioskBannerCallDialog
				bind:open={callOpen}
				shelterCode={shelterStore.selectedShelterCode}
				prefill={callPrefill}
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
		{/if}
	{/key}
</div>
