<script lang="ts">
	import type { Snippet } from 'svelte';
	import { Dialog } from 'bits-ui';

	let {
		show,
		titleId,
		widthClass = 'max-w-[440px]',
		escapeDisabled = false,
		outsideDisabled = escapeDisabled,
		onClose,
		children
	}: {
		show: boolean;
		titleId: string;
		/** Desktop max width (the boards use 420px for photo, 440px for actions / QR). */
		widthClass?: string;
		escapeDisabled?: boolean;
		/** Block closing by a click beside the window. */
		outsideDisabled?: boolean;
		onClose: () => void;
		children: Snippet;
	} = $props();
</script>

<!-- bits-ui owns focus trap, initial / returned focus and the body scroll lock -->
<Dialog.Root
	open={show}
	onOpenChange={(open) => {
		if (!open) onClose();
	}}
>
	<Dialog.Portal>
		<Dialog.Overlay class="fixed inset-0 z-50 bg-[rgba(15,23,42,0.5)]" />
		<Dialog.Content
			aria-labelledby={titleId}
			escapeKeydownBehavior={escapeDisabled ? 'ignore' : 'close'}
			interactOutsideBehavior={outsideDisabled ? 'ignore' : 'close'}
			class="fixed top-1/2 left-1/2 z-50 box-border max-h-[92vh] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl bg-white p-5 shadow-md outline-none max-[640px]:max-w-none min-[641px]:w-[calc(100%-3rem)] {widthClass}"
		>
			{@render children()}
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
