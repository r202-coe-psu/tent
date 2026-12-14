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

{#if truncated}
	<Tooltip.Provider delayDuration={200}>
		<Tooltip.Root>
			<Tooltip.Trigger>
				{#snippet child({ props })}
					<!-- Only a cut-off line becomes a focusable trigger, so keyboard users can read it. -->
					<button
						{...props}
						{@attach watchOverflow}
						type="button"
						class="block w-full cursor-default truncate rounded-sm text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none {className}"
					>
						{text}
					</button>
				{/snippet}
			</Tooltip.Trigger>
			<Tooltip.Content side="top" class="max-w-80 text-sm leading-relaxed">{text}</Tooltip.Content>
		</Tooltip.Root>
	</Tooltip.Provider>
{:else}
	<span {@attach watchOverflow} class="block truncate {className}">{text}</span>
{/if}
