<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';

	/** Opens the popup with the whole list a card only shows the start of. */
	let { label, onclick }: { label: string; onclick: () => void } = $props();
</script>

<Button
	variant="ghost"
	aria-haspopup="dialog"
	class="h-11 w-full rounded-lg text-sm font-semibold text-domain-donation-text hover:bg-domain-donation-subtle hover:text-domain-donation-text"
	{onclick}
>
	{label}
</Button>
