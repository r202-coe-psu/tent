<script lang="ts">
	import { resolve } from '$app/paths';
	import { ShelterFormPage } from '$lib/features/shelters';

	let { data } = $props();
</script>

<ShelterFormPage
	id={data.id ?? ''}
	isEdit={data.mode === 'edit' || data.mode === 'view'}
	deletedView={data.mode === 'view'}
	allowSoftDelete
	basePath={data.mode === 'view'
		? resolve('/system-management/shelters/deleted')
		: resolve('/system-management/shelters')}
	backLabel={data.mode === 'view' ? 'กลับไปศูนย์พักพิงที่ถูกลบ' : 'กลับไปจัดการศูนย์พักพิง'}
	siteKind={data.siteKind}
/>
