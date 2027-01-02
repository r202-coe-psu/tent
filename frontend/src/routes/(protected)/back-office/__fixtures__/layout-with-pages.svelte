<script lang="ts">
	import Layout from '../+layout.svelte';
	import StaffPageShell from '$lib/components/staff-page-shell.svelte';

	let titles = $state<string[]>([]);

	export function show(next: string[]) {
		titles = next;
	}
</script>

<Layout data={{} as never} params={{} as never}>
	{#each titles as title (title)}
		<StaffPageShell {title}><div></div></StaffPageShell>
	{/each}
</Layout>
