<script lang="ts">
	import { resolve } from '$app/paths';
	import BackLink from '$lib/components/back-link.svelte';
	import EvacueeProfilePage from '$lib/components/evacuee-profile-page.svelte';

	let { data } = $props();
</script>

<svelte:head>
	<title>ข้อมูลผู้พักพิง · SmartShelter</title>
</svelte:head>

<EvacueeProfilePage evacueeId={data.id}>
	{#snippet backLink()}
		<BackLink
			href={resolve('/back-office/evacuee-management?tab=evacuee')}
			label="กลับไปรายชื่อผู้เข้าพัก"
			class="-ml-3 gap-1 text-sm font-medium text-white/90 hover:bg-white/10 hover:text-white focus-visible:ring-white [&_svg]:size-4"
		/>
	{/snippet}
</EvacueeProfilePage>
