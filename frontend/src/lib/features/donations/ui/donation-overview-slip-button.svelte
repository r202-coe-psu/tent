<script lang="ts">
	import Eye from '@lucide/svelte/icons/eye';
	import { Button } from '$lib/components/ui/button/index.js';

	interface Props {
		onclick: () => void;
		label?: string;
		/** What it opens, read out after the label: many buttons on the page share one label. */
		about: string;
	}

	let { onclick, label = 'ดูใบบริจาค', about }: Props = $props();
</script>

<Button
	variant="outline"
	aria-haspopup="dialog"
	class="h-11 shrink-0 gap-1.5 rounded-lg border-slate-300 bg-white px-3.5 text-sm font-semibold text-primary hover:text-primary"
	{onclick}
>
	<Eye class="size-4" aria-hidden="true" />
	{label} <span class="sr-only">{about}</span>
</Button>
