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
			class="-ml-3 gap-1 text-sm font-medium text-[#475569] [&_svg]:size-4"
		/>
	{/snippet}
</EvacueeProfilePage>
