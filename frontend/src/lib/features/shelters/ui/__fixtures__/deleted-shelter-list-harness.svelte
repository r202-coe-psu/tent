<script lang="ts">
	import { QueryClientProvider, type QueryClient } from '@tanstack/svelte-query';
	import DeletedShelterList from '../deleted-shelter-list.svelte';
	import type { DeletedShelterSummary } from '../../data/shelters.api';

	/** Test-only parent: the list reads the site kind master data through the query client. */
	let {
		client,
		shelters,
		onopen,
		onrestore,
		onharddelete = () => {}
	}: {
		client: QueryClient;
		shelters: DeletedShelterSummary[];
		onopen: (shelter: DeletedShelterSummary) => void;
		onrestore: (shelter: DeletedShelterSummary) => void;
		onharddelete?: (shelter: DeletedShelterSummary) => void;
	} = $props();
</script>

<QueryClientProvider {client}>
	<DeletedShelterList {shelters} {onopen} {onrestore} {onharddelete} />
</QueryClientProvider>
