<script lang="ts">
	/**
	 * `/back-office/volunteers/profile/[id]` — one volunteer's profile, phone-first (#1743).
	 * Thin shell: the screen lives in the feature slice, reached through the barrel. `{#key}`
	 * remounts it when the id changes so every per-volunteer query refetches.
	 */
	import { VolunteerProfilePage } from '$lib/features/volunteers';

	let { data } = $props();
</script>

<svelte:head>
	<title>โปรไฟล์อาสาสมัคร · SmartShelter</title>
</svelte:head>

<div class="w-full p-4">
	{#key data.id}
		<VolunteerProfilePage volunteerId={data.id} />
	{/key}
</div>
