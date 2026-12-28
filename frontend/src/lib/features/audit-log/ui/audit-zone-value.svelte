<script lang="ts">
	import { useAuditZoneNames } from '../application/queries';
	import { auditValueText } from '../domain/value-labels';

	let {
		shelterCode,
		entityType,
		field,
		value
	}: {
		/** The entry's shelter: its zones name the codes. */
		shelterCode: string | null;
		entityType: string;
		field: string;
		value: unknown;
	} = $props();

	const zones = useAuditZoneNames(() => shelterCode);
	const zoneName = (code: string) => {
		const lower = code.toLowerCase();
		return zones.data?.find((z) => z.code.toLowerCase() === lower)?.name?.trim() || code;
	};
</script>

{#if zones.isLoading}
	<span class="font-normal text-slate-500">กำลังโหลด...</span>
{:else}
	{auditValueText(entityType, field, value, zoneName)}
{/if}
