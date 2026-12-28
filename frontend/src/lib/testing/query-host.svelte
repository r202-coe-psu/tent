<script lang="ts">
	import { QueryClient, QueryClientProvider } from '@tanstack/svelte-query';
	import type { Component } from 'svelte';

	// Test-only: mounts a component under a fresh QueryClient (no retries).
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const { component: View, props = {} }: { component: Component<any>; props?: object } = $props();
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
</script>

<QueryClientProvider {client}>
	<View {...props} />
</QueryClientProvider>
