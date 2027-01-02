<script lang="ts">
	import { resolve } from '$app/paths';
	import { useQueryClient } from '@tanstack/svelte-query';
	import Plus from '@lucide/svelte/icons/plus';
	import { Button } from '$lib/components/ui/button/index.js';
	import { IncidentList, startIncidentLiveQuery } from '$lib/features/incidents';
	import { getShelterCode } from '$lib/db/shelter';
	import StaffPageShell from '$lib/components/staff-page-shell.svelte';

	const queryClient = useQueryClient();
	const shelterCode = $derived(getShelterCode());

	// Reactivity comes from the shelter DB changes feed — never poll.
	$effect(() => {
		const handle = startIncidentLiveQuery(queryClient);
		return () => handle.stop();
	});
</script>

<svelte:head>
	<title>บันทึกเหตุการณ์ประจำวัน | SmartShelter Thailand</title>
</svelte:head>

<StaffPageShell
	title="บันทึกเหตุการณ์ประจำวัน"
	description="เจ้าหน้าที่รักษาความปลอดภัยและผู้จัดการศูนย์เปิดบันทึกได้ และเป็นผู้รับผิดชอบเคสทันที — ค่าเริ่มต้นแสดงเคสที่ยังไม่ปิดสำหรับส่งเวร"
>
	{#snippet actions()}
		<Button
			href={resolve('/back-office/incidents/new')}
			class="min-h-11 w-full gap-2 rounded-xl font-semibold shadow-sm sm:w-auto"
		>
			<Plus class="h-4.5 w-4.5" />
			บันทึกเหตุการณ์ใหม่
		</Button>
	{/snippet}

	<IncidentList {shelterCode} />
</StaffPageShell>
