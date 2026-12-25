<script lang="ts">
	import type { Component } from 'svelte';
	import { QueryClientProvider, type QueryClient } from '@tanstack/svelte-query';

	let {
		client,
		component: Subject,
		subjectProps = {}
	}: {
		client: QueryClient;
		component: Component<Record<string, unknown>>;
		subjectProps?: Record<string, unknown>;
	} = $props();
</script>

<QueryClientProvider {client}>
	<Subject {...subjectProps} />
</QueryClientProvider>
