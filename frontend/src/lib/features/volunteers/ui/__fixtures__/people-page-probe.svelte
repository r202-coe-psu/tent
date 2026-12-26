<script lang="ts">
	/** Runs `usePeoplePage` alone and hands its result to the test. */
	import { usePeoplePage, type PeoplePageInput } from '../../application/people-queries.svelte';

	let {
		state,
		onReady
	}: {
		state: { input: PeoplePageInput };
		onReady: (page: ReturnType<typeof usePeoplePage>) => void;
	} = $props();

	const people = usePeoplePage(() => state.input);
	// svelte-ignore state_referenced_locally
	onReady(people);
</script>
