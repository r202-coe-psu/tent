<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import BackLink from '$lib/components/back-link.svelte';
	import StaffPageShell from '$lib/components/staff-page-shell.svelte';
	import { IncidentCreateForm, type ShelterIncident } from '$lib/features/incidents';

	function openCreated(incident: ShelterIncident) {
		goto(resolve(`/back-office/incidents/${encodeURIComponent(incident._id)}`));
	}
</script>

<svelte:head>
	<title>บันทึกเหตุการณ์ใหม่ | SmartShelter Thailand</title>
</svelte:head>

<StaffPageShell
	title="บันทึกเหตุการณ์ใหม่"
	description="ไม่จำเป็นต้องผูกกับผู้เข้าพัก และระบุคู่กรณีภายหลังได้หากยังไม่ทราบตัวตน"
	maxWidth="7xl"
>
	{#snippet backLink()}
		<BackLink
			href={resolve('/back-office/incidents')}
			label="กลับไปบันทึกเหตุการณ์ประจำวัน"
			class="-ml-3"
		/>
	{/snippet}

	<IncidentCreateForm oncreated={openCreated} />
</StaffPageShell>
