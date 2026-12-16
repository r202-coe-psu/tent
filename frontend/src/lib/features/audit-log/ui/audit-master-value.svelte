<script lang="ts">
	import {
		formatMasterLabelByCode,
		useMasterData,
		type MasterDataType
	} from '$lib/features/master-data';
	import { auditValueText } from '../domain/value-labels';

	let {
		masterType,
		shelterCode,
		entityType,
		field,
		value
	}: {
		masterType: MasterDataType;
		/** Where the entry was made: its shelter may have items of its own. */
		shelterCode: string | null;
		entityType: string;
		field: string;
		value: unknown;
	} = $props();

	const master = useMasterData(
		() => masterType,
		() => (shelterCode ? { scope: 'effective', shelterCode } : { scope: 'global' })
	);
	const label = (code: string) => formatMasterLabelByCode(code, master.data?.items ?? []);
</script>

{#if master.isLoading}
	<span class="font-normal text-slate-500">กำลังโหลด...</span>
{:else}
	{auditValueText(entityType, field, value, label)}
{/if}
