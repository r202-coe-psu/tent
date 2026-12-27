<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { useQueryClient } from '@tanstack/svelte-query';
	import BackLink from '$lib/components/back-link.svelte';
	import StaffPageShell from '$lib/components/staff-page-shell.svelte';
	import { IncidentDetail, startIncidentLiveQuery } from '$lib/features/incidents';
	import { getShelterCode } from '$lib/db/shelter';

	const queryClient = useQueryClient();
	const shelterCode = $derived(getShelterCode());
	const id = $derived(page.params.id ?? '');

	// Reactivity comes from the shelter DB changes feed — never poll.
	$effect(() => {
		const handle = startIncidentLiveQuery(queryClient);
		return () => handle.stop();
	});
</script>

<svelte:head>
	<title>รายละเอียดเหตุการณ์ | SmartShelter Thailand</title>
</svelte:head>

<StaffPageShell title="รายละเอียดเหตุการณ์" maxWidth="7xl">
	{#snippet backLink()}
		<BackLink
			href={resolve('/back-office/incidents')}
			label="กลับไปบันทึกเหตุการณ์ประจำวัน"
			class="-ml-3 rounded-xl"
		/>
	{/snippet}

	{#key id}
		<IncidentDetail {shelterCode} {id} />
	{/key}
</StaffPageShell>
