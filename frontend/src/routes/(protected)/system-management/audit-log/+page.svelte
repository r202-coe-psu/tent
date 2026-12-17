<script lang="ts">
	import { AuditLogView } from '$lib/features/audit-log';
	import { useShelters } from '$lib/features/shelters';

	const shelters = useShelters({ includeExternal: true });
</script>

<svelte:head>
	<title>ประวัติการแก้ไขข้อมูลทุกศูนย์ | SmartShelter Thailand</title>
</svelte:head>

<AuditLogView scope="all" shelters={shelters.data ?? []} sheltersLoading={shelters.isLoading} />
