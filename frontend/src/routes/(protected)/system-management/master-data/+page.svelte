<script lang="ts">
	import { resolve } from '$app/paths';
	import { MasterDataConfigPage } from '$lib/features/master-data';
	import { SkillReviewTopUp } from '$lib/features/volunteers';

	let topUp = $state<ReturnType<typeof SkillReviewTopUp>>();
</script>

<svelte:head>
	<title>Master Data — SmartShelter</title>
	<meta name="description" content="จัดการรายการมาตรฐานที่ใช้ซ้ำในฟอร์ม" />
</svelte:head>

<MasterDataConfigPage
	basePath={resolve('/system-management/master-data')}
	scope="global"
	title="Master Data"
	description="จัดการรายการมาตรฐานที่ใช้ซ้ำในฟอร์ม · แก้ไขแล้วมีผลทันที"
	onSaved={(type) => {
		if (type === 'volunteer_skills') void topUp?.afterSave();
	}}
>
	{#snippet notice(type)}
		{#if type === 'volunteer_skills'}
			<SkillReviewTopUp bind:this={topUp} scope="global" />
		{/if}
	{/snippet}
</MasterDataConfigPage>
