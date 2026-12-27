<script lang="ts">
	import { DonationOverviewPanel } from '$lib/features/donations';
	import { shelterStore } from '$lib/stores/shelter.svelte';
</script>

<svelte:head>
	<title>ภาพรวมของบริจาค · SmartShelter</title>
</svelte:head>

<div class="p-4 sm:p-6">
	{#key shelterStore.selectedShelterCode}
		{#if shelterStore.selectedShelterCode}
			<DonationOverviewPanel shelterCode={shelterStore.selectedShelterCode} />
		{:else}
			<p class="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600">
				เลือกศูนย์พักพิงเพื่อดูภาพรวมของบริจาค
			</p>
		{/if}
	{/key}
</div>
