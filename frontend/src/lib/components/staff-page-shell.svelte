<script lang="ts">
	import type { Snippet } from 'svelte';
	import { cn } from '$lib/utils/shadcn.js';
	import { spatial, typography } from '$lib/tokens';
	import { usePageHeader } from '$lib/components/page-header-context.svelte';

	// Tables and boards use `full`; forms and detail pages use at most `7xl`. Always left-aligned,
	// so the title starts at the same place on every staff page.
	const maxWidthClass = {
		full: '',
		'7xl': 'max-w-7xl',
		'6xl': 'max-w-6xl',
		'3xl': 'max-w-3xl'
	} as const;

	let {
		title,
		description,
		maxWidth = 'full',
		class: className = '',
		backLink,
		meta,
		actions,
		children
	}: {
		title: string;
		description?: string;
		maxWidth?: keyof typeof maxWidthClass;
		class?: string;
		backLink?: Snippet;
		meta?: Snippet;
		actions?: Snippet;
		children: Snippet;
	} = $props();

	// The back-office bar also names the page; claiming leaves this title as the only `<h1>`.
	const pageHeader = usePageHeader();
	$effect(() => pageHeader?.claimTitle());
</script>

<main class={cn(spatial.container.staffPage, maxWidthClass[maxWidth], className)}>
	<header
		class={cn(
			'flex flex-col gap-4',
			actions ? 'sm:flex-row sm:items-start sm:justify-between' : undefined
		)}
	>
		<div class="min-w-0 space-y-2">
			{#if backLink}
				<div>{@render backLink()}</div>
			{/if}
			<h1 class={typography.scale.h1Staff.classes}>{title}</h1>
			{#if description}
				<p class="text-base text-slate-600">{description}</p>
			{/if}
			{#if meta}
				<div>{@render meta()}</div>
			{/if}
		</div>
		{#if actions}
			<div class="flex shrink-0 flex-wrap items-center gap-2">
				{@render actions()}
			</div>
		{/if}
	</header>

	{@render children()}
</main>
