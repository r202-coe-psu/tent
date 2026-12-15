<script lang="ts">
	import EvacueeProfileAvatar from '../evacuee-profile-avatar.svelte';

	let { initial }: { initial: string | null } = $props();
	let photoId = $state<string | null>(null);
	let started = false;
	$effect.pre(() => {
		if (!started) {
			photoId = initial;
			started = true;
		}
	});

	/** Lets a test swap the photo after mount. */
	export function setPhoto(id: string | null) {
		photoId = id;
	}
</script>

<EvacueeProfileAvatar {photoId} name="Anna" size={64} radius={12} fontSize={24} />
