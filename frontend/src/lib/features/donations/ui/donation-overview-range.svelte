<script lang="ts">
	import { parseDate } from '@internationalized/date';
	import { DateRangePicker } from '$lib/components/ui/date-picker';
	import * as Select from '$lib/components/ui/select/index.js';
	import type { DayRange } from '../domain/donation-overview';
	import {
		OVERVIEW_PRESETS,
		OVERVIEW_PRESET_LABELS,
		type OverviewPreset
	} from './donation-overview-view';

	interface Props {
		preset: OverviewPreset;
		/** The picked range of the `custom` preset; empty until one is picked. */
		customRange: DayRange | undefined;
		/** Latest selectable day (Bangkok today). */
		today: string;
		/** The range on screen: a first switch to `custom` starts from it. */
		current: DayRange | null;
	}

	let { preset = $bindable(), customRange = $bindable(), today, current }: Props = $props();

	function selectPreset(value: string) {
		const next = OVERVIEW_PRESETS.find((option) => option === value);
		if (!next) return;
		if (next === 'custom' && !customRange && current) customRange = { ...current };
		preset = next;
	}
</script>

<Select.Root type="single" bind:value={() => preset, selectPreset}>
	<Select.Trigger
		aria-labelledby="donation-overview-range"
		class="w-44 border-slate-200 px-3 text-slate-900 shadow-2xs data-[size=default]:h-11"
	>
		<span class="truncate">{OVERVIEW_PRESET_LABELS[preset]}</span>
	</Select.Trigger>
	<Select.Content>
		{#each OVERVIEW_PRESETS as option (option)}
			<Select.Item value={option} label={OVERVIEW_PRESET_LABELS[option]} />
		{/each}
	</Select.Content>
</Select.Root>
{#if preset === 'custom'}
	<div class="w-72 max-w-full">
		<DateRangePicker
			ariaLabel="ช่วงวันที่ของภาพรวมของบริจาค"
			from={customRange?.from}
			to={customRange?.to}
			maxValue={parseDate(today)}
			onRangeChange={(next) => (customRange = next)}
			class="h-11 rounded-lg bg-white"
		/>
	</div>
{/if}
