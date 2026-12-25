<script lang="ts">
	/**
	 * `/back-office/volunteers/profile/[id]` — one volunteer's profile, phone-first (#1743).
	 * Thin shell: the screen lives in the feature slice, reached through the barrel. The meal
	 * history is the distribution feature's panel (the same one the evacuee profile shows) and the
	 * account form is the users feature's, both composed here. `{#key}` remounts the page when the id changes so every per-volunteer query refetches.
	 */
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { getShelterCode } from '$lib/db/shelter';
	import { EvacueeFoodPanel } from '$lib/features/distribution';
	import { evacueeProfilePath } from '$lib/features/people';
	import { UserEditPage } from '$lib/features/users';
	import { VolunteerProfilePage } from '$lib/features/volunteers';

	let { data } = $props();
</script>

<svelte:head>
	<title>โปรไฟล์อาสาสมัคร · SmartShelter</title>
</svelte:head>

{#key data.id}
	<VolunteerProfilePage volunteerId={data.id}>
		{#snippet foodPanel({ volunteer })}
			<EvacueeFoodPanel
				dateFilter
				evacuee={{
					_id: volunteer._id,
					first_name: volunteer.first_name,
					last_name: volunteer.last_name
				}}
				profileHref={(id) =>
					resolve(evacueeProfilePath(id, page.url, page.params.shelter ?? getShelterCode()) as '/')}
			/>
		{/snippet}
		{#snippet accountEditor({ loginName, shelterCode, onDone })}
			<UserEditPage name={loginName} lockedShelterCode={shelterCode} {onDone} />
		{/snippet}
	</VolunteerProfilePage>
{/key}
