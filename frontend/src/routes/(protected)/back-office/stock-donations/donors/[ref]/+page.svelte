<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import BackLink from '$lib/components/back-link.svelte';
	import { DonorProfileView } from '$lib/features/donations';

	const ref = $derived(page.params.ref ?? '');
</script>

<svelte:head>
	<title>โปรไฟล์ผู้บริจาค · SmartShelter</title>
</svelte:head>

<div class="flex w-full flex-1 flex-col gap-4 bg-[#F8FAFC] p-3.5 sm:p-6">
	<BackLink
		href={resolve('/back-office/stock-donations')}
		label="กลับไปรายการของบริจาค"
		class="rounded-xl"
	/>
	{#key ref}
		<DonorProfileView {ref} />
	{/key}
</div>
