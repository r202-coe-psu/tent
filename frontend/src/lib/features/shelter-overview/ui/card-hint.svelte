<script lang="ts">
	import Info from '@lucide/svelte/icons/info';
	import * as Popover from '$lib/components/ui/popover';
	import { FOCUS, type HintRow } from './styles';

	/** How a card's number is counted. A popover, not a tooltip: it must open by tap too. */
	let { title, rows }: { title: string; rows: readonly HintRow[] } = $props();
</script>

<Popover.Root>
	<!-- In the bottom right corner of the card, which must be `relative`. 44px for touch. -->
	<Popover.Trigger
		openOnHover
		openDelay={150}
		class="absolute right-1 bottom-1 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-slate-500 hover:text-slate-800 {FOCUS}"
		aria-label="คำอธิบาย{title}"
	>
		<Info class="size-4" aria-hidden="true" />
	</Popover.Trigger>
	<!-- `fixed`: an absolute box past the edge widens the page on a phone before it is moved in. -->
	<Popover.Content
		side="bottom"
		align="end"
		sideOffset={-6}
		strategy="fixed"
		collisionPadding={16}
		class="max-w-[calc(100vw-2rem)] p-3 leading-relaxed text-slate-700"
	>
		<dl class="space-y-2">
			{#each rows as row (row.term)}
				<div>
					<dt class="font-semibold text-slate-900">{row.term}</dt>
					<dd>{row.detail}</dd>
				</div>
			{/each}
		</dl>
	</Popover.Content>
</Popover.Root>
