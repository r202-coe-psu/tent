<script lang="ts">
	import { useAuditHouseholdLabel } from '../application/queries';
	import { auditValueText } from '../domain/value-labels';

	let {
		householdId,
		shelterCode,
		entityType,
		field
	}: {
		householdId: string;
		shelterCode: string | null;
		entityType: string;
		field: string;
	} = $props();

	const household = useAuditHouseholdLabel(
		() => householdId,
		() => shelterCode
	);
	const fallback = $derived(auditValueText(entityType, field, householdId));
</script>

{#if household.isLoading}
	<span class="font-normal text-slate-500">กำลังโหลด...</span>
{:else if household.data}
	{household.data}
	<span class="block text-xs font-normal text-slate-500">{fallback}</span>
{:else}
	{fallback}
{/if}
