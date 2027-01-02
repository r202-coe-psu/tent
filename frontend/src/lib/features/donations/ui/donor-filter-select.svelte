<script lang="ts">
	import { Label } from '$lib/components/ui/label/index.js';
	import * as Select from '$lib/components/ui/select/index.js';

	/** Labelled select of the donor-profile filters; `''` = no filter, named by `allLabel`. */
	let {
		label,
		allLabel,
		options,
		value = $bindable('')
	}: {
		label: string;
		allLabel: string;
		options: readonly { value: string; label: string }[];
		value?: string;
	} = $props();

	const id = $props.id();
	const ALL = 'all';
	const selected = $derived(options.find((o) => o.value === value)?.label ?? allLabel);
</script>

<div class="min-w-0 space-y-1.5">
	<Label id="{id}-label" for={id} class="text-sm font-semibold text-slate-700">{label}</Label>
	<Select.Root
		type="single"
		bind:value={() => value || ALL, (next) => (value = next === ALL ? '' : next)}
	>
		<Select.Trigger
			{id}
			aria-labelledby="{id}-label {id}"
			class="w-full min-w-0 bg-white text-sm data-[size=default]:h-11"
		>
			<span class="truncate">{selected}</span>
		</Select.Trigger>
		<Select.Content>
			<Select.Item value={ALL} label={allLabel} />
			{#each options as option (option.value)}
				<Select.Item value={option.value} label={option.label} />
			{/each}
		</Select.Content>
	</Select.Root>
</div>
