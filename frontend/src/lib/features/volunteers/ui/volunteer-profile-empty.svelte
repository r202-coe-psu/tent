<script lang="ts">
	/** An empty list of the volunteer profile: what is missing and what would fill it. */
	import Inbox from '@lucide/svelte/icons/inbox';

	let { title, hint }: { title: string; hint?: string } = $props();
</script>

<div class="rounded-xl border border-dashed border-[#CBD5E1] bg-white p-6 text-center">
	<span
		class="mx-auto flex size-10 items-center justify-center rounded-full bg-slate-100 text-slate-500"
		aria-hidden="true"
	>
		<Inbox class="size-5" />
	</span>
	<p class="mt-2 text-sm font-bold break-words text-slate-900">{title}</p>
	{#if hint}<p class="mt-1 text-sm break-words text-slate-600">{hint}</p>{/if}
</div>
