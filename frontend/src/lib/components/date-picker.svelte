<script lang="ts">
	/**
	 * Date picker — Popover + shadcn `Calendar`, bound to a plain `YYYY-MM-DD`
	 * string so callers keep storing dates the way `schema.md` defines them
	 * (no `DateValue` leaking into domain code).
	 *
	 * Mirrors the picker already used in `components/form/donor-time-selection-form.svelte`;
	 * this is the reusable extraction of it.
	 */
	import CalendarIcon from '@lucide/svelte/icons/calendar';
	import { CalendarDate, type DateValue } from '@internationalized/date';
	import { Calendar } from '$lib/components/ui/calendar/index.js';
	import * as Popover from '$lib/components/ui/popover/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { cn } from '$lib/utils/shadcn.js';
	import { langState } from '$lib/states/i18n.svelte';
	import { formatThaiShortDate } from '$lib/utils/date';
	import type { Snippet } from 'svelte';

	let {
		value = $bindable(''),
		placeholder,
		disabled = false,
		id,
		min,
		max,
		invalid = false,
		describedby,
		format = formatThaiShortDate,
		footer,
		class: className = ''
	}: {
		/** `YYYY-MM-DD`, or `''` when nothing is chosen. */
		value?: string;
		placeholder?: string;
		disabled?: boolean;
		id?: string;
		/** Earliest / latest pickable day, `YYYY-MM-DD`; days outside are disabled in the calendar. */
		min?: string;
		max?: string;
		invalid?: boolean;
		describedby?: string;
		/** How the chosen day reads on the button; defaults to a numeric พ.ศ. date (`5/9/2569`). */
		format?: (iso: string) => string;
		/** Extra controls under the calendar (e.g. a "no day" choice); `close` shuts the popover. */
		footer?: Snippet<[close: () => void]>;
		class?: string;
	} = $props();

	let open = $state(false);

	const defaultPlaceholder = $derived(langState.current === 'en' ? 'Select date' : 'เลือกวันที่');

	/** `''` / malformed input must not throw — the field starts empty. */
	function toDateValue(iso: string): DateValue | undefined {
		const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
		if (!match) return undefined;
		const [, y, m, d] = match;
		const parsed = new CalendarDate(Number(y), Number(m), Number(d));
		// Reject a non-existent day (CalendarDate would balance 2026-02-29).
		return parsed.toString() === iso ? parsed : undefined;
	}

	const selected = $derived(toDateValue(value));
	const minValue = $derived(min ? toDateValue(min) : undefined);
	const maxValue = $derived(max ? toDateValue(max) : undefined);
</script>

<Popover.Root bind:open>
	<Popover.Trigger {disabled}>
		{#snippet child({ props })}
			<Button
				{...props}
				{id}
				type="button"
				variant="outline"
				{disabled}
				aria-invalid={invalid ? true : undefined}
				aria-describedby={describedby}
				class={cn(
					'!h-11 w-full justify-start px-3 font-normal',
					!selected && 'text-muted-foreground',
					className
				)}
			>
				<CalendarIcon class="mr-2 size-4 opacity-60" />
				{selected ? format(value) : (placeholder ?? defaultPlaceholder)}
			</Button>
		{/snippet}
	</Popover.Trigger>
	<Popover.Content class="w-auto p-0">
		<Calendar
			type="single"
			locale={langState.current === 'en' ? 'en-US-u-ca-buddhist' : 'th-TH'}
			weekdayFormat={langState.current === 'en' ? 'short' : 'narrow'}
			value={selected}
			{minValue}
			{maxValue}
			onValueChange={(next) => {
				value = next ? next.toString() : '';
				open = false;
			}}
		/>
		{#if footer}
			<div class="border-t p-2">{@render footer(() => (open = false))}</div>
		{/if}
	</Popover.Content>
</Popover.Root>
