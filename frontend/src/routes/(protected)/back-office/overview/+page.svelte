<script lang="ts">
	import { ShelterOverviewPage } from '$lib/features/shelter-overview';
	import { shelterStore } from '$lib/stores/shelter.svelte';
</script>

<svelte:head>
	<title>ภาพรวมศูนย์ · SmartShelter</title>
</svelte:head>

{#if shelterStore.selectedShelterCode}
	{#key shelterStore.selectedShelterCode}
		<ShelterOverviewPage shelterCode={shelterStore.selectedShelterCode} />
	{/key}
{:else}
	<div class="flex items-center justify-center py-24 text-muted-foreground">
		กำลังโหลดข้อมูลศูนย์พักพิง...
	</div>
{/if}
