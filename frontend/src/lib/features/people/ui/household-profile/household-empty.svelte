<script lang="ts">
	import type { Snippet } from 'svelte';

	let { title, hint, action }: { title: string; hint: string; action?: Snippet } = $props();
</script>

<div
	class="flex flex-col items-center gap-3 rounded-[10px] border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-4 py-6 text-center"
>
	<div>
		<p class="m-0 text-base font-semibold text-[#0F172A]">{title}</p>
		<p class="m-0 mt-1 text-[15px] text-[#64748B]">{hint}</p>
	</div>
	{@render action?.()}
</div>
