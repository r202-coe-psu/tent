<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import EvacueeProfilePage from '$lib/components/evacuee-profile-page.svelte';
	import { shelterStore, persistSelectedShelter } from '$lib/stores/shelter.svelte';

	const shelter = $derived(page.params.shelter ?? '');
	const evacueeId = $derived(page.params.evacueeId ?? '');

	const shelterReady = $derived(
		!!shelter && (shelterStore.selectedShelterCode ?? '').toUpperCase() === shelter.toUpperCase()
	);

	// Sync workspace shelter from the URL before EvacueeProfileView queries CouchDB,
	// so the first paint never hits the previously selected shelter DB.
	$effect.pre(() => {
		const code = shelter.trim();
		if (!code) return;
		const current = shelterStore.selectedShelterCode ?? '';
		if (current.toUpperCase() === code.toUpperCase()) return;
		shelterStore.selectedShelterCode = code;
		persistSelectedShelter(code);
	});
</script>

<svelte:head>
	<title>ข้อมูลผู้พักพิง · Pre-registration · SmartShelter</title>
</svelte:head>

{#if shelterReady && evacueeId}
	<div class="contents" style="--profile-sticky-top: 4rem">
		<EvacueeProfilePage {evacueeId}>
			{#snippet backLink()}
				<button
					type="button"
					onclick={() => goto(resolve('/system-management/pre-registrations'))}
					class="inline-flex min-h-11 cursor-pointer items-center gap-1 self-start text-sm font-medium text-white/90 transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
				>
					<ArrowLeft class="size-4" />
					<span>ย้อนกลับ</span>
				</button>
			{/snippet}
		</EvacueeProfilePage>
	</div>
{/if}
