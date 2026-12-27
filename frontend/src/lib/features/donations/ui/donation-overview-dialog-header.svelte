<script lang="ts">
	import X from '@lucide/svelte/icons/x';
	import { buttonVariants } from '$lib/components/ui/button/index.js';
	import * as Dialog from '$lib/components/ui/dialog/index.js';

	/**
	 * Title row of the popups of this tab, with the `size-11` close of the design. The dialog around
	 * it hides the built-in one.
	 */
	let { title, description }: { title: string; description: string } = $props();
</script>

<div class="flex items-start justify-between gap-3">
	<div class="min-w-0">
		<Dialog.Description class="text-xs font-semibold text-slate-500"
			>{description}</Dialog.Description
		>
		<Dialog.Title class="mt-0.5 text-xl leading-snug font-bold break-words text-slate-900">
			{title}
		</Dialog.Title>
	</div>
	<Dialog.Close
		aria-label="ปิด"
		class={buttonVariants({
			variant: 'outline',
			class: 'size-11 shrink-0 rounded-lg border-slate-200 bg-white p-0 text-slate-700'
		})}
	>
		<X class="size-[18px]" aria-hidden="true" />
	</Dialog.Close>
</div>
