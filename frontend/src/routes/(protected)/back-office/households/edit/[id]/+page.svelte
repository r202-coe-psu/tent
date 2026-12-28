<script lang="ts">
	import { resolve } from '$app/paths';
	import BackLink from '$lib/components/back-link.svelte';
	import { HouseholdProfileView } from '$lib/features/people';

	let { data } = $props();
</script>

<svelte:head>
	<title>ข้อมูลครอบครัว · SmartShelter</title>
</svelte:head>

{#key data.id}
	<HouseholdProfileView householdId={data.id}>
		{#snippet backLink()}
			<BackLink
				href={resolve('/back-office/evacuee-management?tab=household')}
				label="กลับไปรายการครอบครัว"
				keepOriginAcrossQuery
				class="-ml-3 gap-1 text-sm font-medium text-[#475569] [&_svg]:size-4"
			/>
		{/snippet}
	</HouseholdProfileView>
{/key}
