<script lang="ts">
	import { QueryClientProvider, type QueryClient } from '@tanstack/svelte-query';
	import ShelterHardDeleteDialog from '../shelter-hard-delete-dialog.svelte';

	/** Test-only parent: gives the real dialog the query client the test drives. */
	let {
		client,
		ondeleted
	}: {
		client: QueryClient;
		ondeleted?: () => void;
	} = $props();
	let open = $state(true);
</script>

<QueryClientProvider {client}>
	<ShelterHardDeleteDialog bind:open code="SH010" name="ศูนย์วัดใหม่" {ondeleted} />
	<span data-testid="open">{open}</span>
</QueryClientProvider>
