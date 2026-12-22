<script lang="ts">
	/**
	 * One stand-in for the picker, the create forms and the batch cards. It names itself from
	 * the props the page passed, and lets the test finish a create with every evacuee failed.
	 */
	type Done = (r: { created: unknown[]; failed: { evacuee_id: string; error: string }[] }) => void;
	let {
		options,
		selected,
		failed,
		referralType,
		onDone,
		onBatchDone
	}: {
		options?: string[];
		selected?: string | null;
		failed?: { evacuee_id: string; error: string }[];
		referralType?: string;
		onDone?: Done;
		onBatchDone?: Done;
	} = $props();

	const name = $derived(
		options
			? 'picker'
			: failed
				? 'batch-cards'
				: onDone
					? 'm5-form'
					: `form-${referralType ?? 'unknown'}`
	);
	const finish = $derived(onDone ?? onBatchDone);
</script>

<div
	data-testid={name}
	data-selected={selected ?? ''}
	data-failed={failed?.map((f) => f.evacuee_id).join(',') ?? ''}
>
	{#if finish}
		<button
			type="button"
			onclick={() => finish({ created: [], failed: [{ evacuee_id: `${name}-ev`, error: 'x' }] })}
		>
			fail-all
		</button>
	{/if}
</div>
