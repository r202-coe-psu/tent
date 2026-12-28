<script lang="ts">
	import type { Snippet } from 'svelte';
	import HouseholdDialog from './household-dialog.svelte';
	import { DANGER_BUTTON, PRIMARY_BUTTON, SECONDARY_BUTTON } from './household-profile-display';

	let {
		title,
		titleId,
		confirmLabel,
		danger = false,
		busy,
		error,
		onBack,
		onClose,
		onConfirm,
		children
	}: {
		title: string;
		titleId: string;
		confirmLabel: string;
		danger?: boolean;
		busy: boolean;
		error: string;
		/** Returns to the window this one was opened from. */
		onBack: () => void;
		onClose: () => void;
		onConfirm: () => void;
		children: Snippet;
	} = $props();
</script>

<HouseholdDialog {title} {titleId} {busy} {error} {onClose}>
	<p class="m-0 text-base leading-relaxed break-words text-[#334155]">{@render children()}</p>
	{#snippet footer()}
		<button type="button" class={SECONDARY_BUTTON} disabled={busy} onclick={onBack}>กลับ</button>
		<button
			type="button"
			class={danger ? DANGER_BUTTON : PRIMARY_BUTTON}
			disabled={busy}
			onclick={onConfirm}
		>
			{busy ? 'กำลังบันทึก...' : confirmLabel}
		</button>
	{/snippet}
</HouseholdDialog>
