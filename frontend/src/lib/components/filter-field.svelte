<!-- Filter control with its label above it (#1063); the trigger itself shows only the value. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { Label } from '$lib/components/ui/label/index.js';
	import { cn } from '$lib/utils/shadcn.js';

	let {
		label,
		class: className,
		children
	}: {
		label: string;
		class?: string;
		children: Snippet<[{ id: string; 'aria-labelledby': string }]>;
	} = $props();

	const id = $props.id();
</script>

<div class={cn('flex min-w-0 flex-col gap-1.5', className)}>
	<Label id="{id}-label" for={id} class="text-xs font-semibold text-slate-600">{label}</Label>
	{@render children({ id, 'aria-labelledby': `${id}-label ${id}` })}
</div>
