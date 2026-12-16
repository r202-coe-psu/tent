<script lang="ts">
	import {
		formatMasterLabelByCode,
		useMasterData,
		type MasterDataType
	} from '$lib/features/master-data';
	import { auditValueText } from '../domain/value-labels';

	let {
		masterType,
		entityType,
		field,
		value
	}: { masterType: MasterDataType; entityType: string; field: string; value: unknown } = $props();

	const master = useMasterData(() => masterType);
	const label = (code: string) => formatMasterLabelByCode(code, master.data?.items ?? []);
</script>

{auditValueText(entityType, field, value, label)}
