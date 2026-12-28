<script lang="ts" generics="T extends string">
	/**
	 * One-choice chip row (#1520), e.g. the attendance filter of a job's on-shift list. Exactly one
	 * chip is pressed; pressing another moves the choice.
	 */
	let {
		value = $bindable(),
		options,
		label,
		testid
	}: {
		value: T;
		options: { value: T; label: string }[];
		/** Accessible name of the group. */
		label: string;
		testid?: string;
	} = $props();
</script>

<div role="group" aria-label={label} class="flex flex-wrap gap-1.5" data-testid={testid}>
	{#each options as opt (opt.value)}
		<button
			type="button"
			aria-pressed={value === opt.value}
			class="min-h-8 rounded-full border px-3 text-xs font-medium transition-colors {value ===
			opt.value
				? 'border-primary bg-primary text-primary-foreground'
				: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
			onclick={() => (value = opt.value)}
		>
			{opt.label}
		</button>
	{/each}
</div>
