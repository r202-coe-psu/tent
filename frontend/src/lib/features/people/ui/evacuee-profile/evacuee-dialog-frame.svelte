<script lang="ts">
	import type { Snippet } from 'svelte';
	import ModalEscapeListener from '../shared/modal-escape-listener.svelte';

	let {
		show,
		titleId,
		widthClass = 'max-w-[440px]',
		escapeDisabled = false,
		onClose,
		children
	}: {
		show: boolean;
		titleId: string;
		/** Desktop max width (the boards use 420px for photo, 440px for actions / QR). */
		widthClass?: string;
		escapeDisabled?: boolean;
		onClose: () => void;
		children: Snippet;
	} = $props();
</script>

{#if show}
	<ModalEscapeListener open={show} disabled={escapeDisabled} onEscape={onClose} />
	<div class="fixed inset-0 z-50 flex items-center justify-center p-4 min-[641px]:p-6">
		<div
			aria-hidden="true"
			class="absolute inset-0 bg-[rgba(15,23,42,0.5)]"
			onclick={() => !escapeDisabled && onClose()}
		></div>
		<div
			role="dialog"
			aria-modal="true"
			aria-labelledby={titleId}
			class="relative box-border max-h-[92vh] w-full overflow-y-auto rounded-2xl bg-white p-5 shadow-[0_16px_40px_rgba(15,23,42,0.24)] max-[640px]:max-h-full max-[640px]:max-w-none {widthClass}"
		>
			{@render children()}
		</div>
	</div>
{/if}
