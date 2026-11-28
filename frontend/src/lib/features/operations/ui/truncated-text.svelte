<script lang="ts">
	import * as Tooltip from '$lib/components/ui/tooltip';

	/** One truncated line; the full text shows in a tooltip only while the line is cut off. */
	let { text, class: className = '' }: { text: string; class?: string } = $props();

	let truncated = $state(false);

	function watchOverflow(el: HTMLElement) {
		const measure = () => (truncated = el.scrollWidth > el.clientWidth);
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(el);
		return () => observer.disconnect();
	}
</script>

<Tooltip.Provider delayDuration={200}>
	<Tooltip.Root disabled={!truncated}>
		<Tooltip.Trigger>
			{#snippet child({ props })}
				<p {...props} {@attach watchOverflow} class="truncate {className}">{text}</p>
			{/snippet}
		</Tooltip.Trigger>
		<Tooltip.Content side="top" class="max-w-80 text-sm leading-relaxed">{text}</Tooltip.Content>
	</Tooltip.Root>
</Tooltip.Provider>
