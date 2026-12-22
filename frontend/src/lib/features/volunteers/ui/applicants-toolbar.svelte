<script lang="ts">
	/**
	 * Search + shift picker + "ล้างตัวกรอง" over a job's applicants lists (#1520). The same three
	 * controls stay in the same place on every tab; clearing is always on screen and disabled while
	 * nothing is set, so the row never changes shape.
	 */
	import Search from '@lucide/svelte/icons/search';
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import * as Select from '$lib/components/ui/select/index.js';
	import FilterField from '$lib/components/filter-field.svelte';

	let {
		search = $bindable(''),
		shift = $bindable('all'),
		shiftOptions,
		canClear,
		onclear
	}: {
		search?: string;
		/** `'all'`, `'today'` or a `job.shifts[].id`. */
		shift?: string;
		/** The first option is shown when `shift` matches none. */
		shiftOptions: { value: string; label: string }[];
		/** Whether any filter, on any tab, is set. */
		canClear: boolean;
		onclear: () => void;
	} = $props();

	const shiftLabel = $derived(
		(shiftOptions.find((o) => o.value === shift) ?? shiftOptions[0])?.label ?? ''
	);
	// `data-[size=default]:h-10` beats the trigger's own default height (#1520).
	const selectTriggerClass =
		'h-10 data-[size=default]:h-10 w-full min-w-0 rounded-xl bg-background px-3 shadow-xs';
</script>

<div
	role="search"
	aria-label="ค้นหาและกรองผู้สมัคร"
	class="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end"
	data-testid="applicants-toolbar"
>
	<div class="relative min-w-0 flex-1">
		<Search
			class="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground"
		/>
		<Input
			type="search"
			placeholder="ค้นหาชื่อ นามสกุล ชื่อเล่น เบอร์โทร หรือรหัส V-xxx"
			aria-label="ค้นหาผู้สมัคร"
			bind:value={search}
			class="h-10 rounded-xl bg-background pl-9 shadow-xs"
		/>
	</div>
	<div class="flex items-end gap-2">
		<FilterField label="กะ / วันที่" class="flex-1 sm:w-72 sm:flex-none">
			{#snippet children(field)}
				<Select.Root type="single" bind:value={shift}>
					<Select.Trigger {...field} class={selectTriggerClass}>
						<span class="inline-flex min-w-0 items-center gap-2">
							<CalendarDays class="h-4 w-4 shrink-0 text-muted-foreground" />
							<span class="truncate" data-testid="applicants-shift-label">{shiftLabel}</span>
						</span>
					</Select.Trigger>
					<Select.Content>
						{#each shiftOptions as opt (opt.value)}
							<Select.Item value={opt.value} label={opt.label} />
						{/each}
					</Select.Content>
				</Select.Root>
			{/snippet}
		</FilterField>
		<Button
			type="button"
			variant="ghost"
			size="sm"
			class="h-10 shrink-0"
			disabled={!canClear}
			onclick={onclear}
		>
			ล้างตัวกรอง
		</Button>
	</div>
</div>
