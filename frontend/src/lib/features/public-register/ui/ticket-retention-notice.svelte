<script lang="ts">
	import CalendarClock from '@lucide/svelte/icons/calendar-clock';
	import { PUBLIC_BOOKING_TICKET_I18N } from '$lib/constants/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { getTranslation } from '$lib/utils/i18n';
	import { cn } from '$lib/utils/shadcn.js';

	interface Props {
		/** When this slip leaves the device, already formatted; omit where no slip exists yet. */
		removalAt?: string;
		class?: string;
	}

	const { removalAt = '', class: className }: Props = $props();

	const t = $derived(getTranslation(PUBLIC_BOOKING_TICKET_I18N, langState.current));
</script>

<!--
	The 30-day rule (#1516), said the same way before booking, on the slip and in the list. Built
	for every reader: body-size text, a heading that states the rule on its own, an icon beside
	the colour, and the warning advisory tint on all four sides.
-->
<div
	role="note"
	data-testid="ticket-retention-notice"
	class={cn(
		'flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-900 shadow-2xs',
		className
	)}
>
	<CalendarClock class="mt-0.5 size-6 shrink-0 text-amber-700" aria-hidden="true" />
	<div class="min-w-0 space-y-1">
		<p class="text-base font-bold sm:text-lg">{t.retentionTitle}</p>
		<p class="text-base leading-relaxed">{t.retentionBody}</p>
		{#if removalAt}
			<p class="text-base font-semibold">
				{t.retentionRemovalAtLabel}
				<span class="whitespace-nowrap tabular-nums" data-testid="ticket-removal-at"
					>{removalAt}</span
				>
			</p>
		{/if}
	</div>
</div>
