<script lang="ts">
	import * as Tooltip from '$lib/components/ui/tooltip';

	/** One truncated line; the full text shows in a tooltip only while the line is cut off. */
	let { text, class: className = '' }: { text: string; class?: string } = $props();

	let truncated = $state(false);

	function watchOverflow(el: HTMLElement) {
		// Reading `text` re-runs this when it changes: a new text can overflow at the same width,
		// which the ResizeObserver alone would never report.
		void text;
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
				<!-- A button (the tooltip's usual trigger) so keyboard users can open the full text too;
					it joins the tab order only while the line is cut off. -->
				<button
					{...props}
					{@attach watchOverflow}
					type="button"
					tabindex={truncated ? 0 : -1}
					class="block w-full cursor-default truncate rounded-sm text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none {className}"
				>
					{text}
				</button>
			{/snippet}
		</Tooltip.Trigger>
		<Tooltip.Content side="top" class="max-w-80 text-sm leading-relaxed">{text}</Tooltip.Content>
	</Tooltip.Root>
</Tooltip.Provider>
