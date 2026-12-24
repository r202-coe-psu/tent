<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import HouseholdDialog from './household-dialog.svelte';
	import { PRIMARY_BUTTON, SECONDARY_BUTTON } from './household-profile-display';

	let {
		busy = false,
		waiting = false,
		onClose,
		onSave,
		...rest
	}: Omit<ComponentProps<typeof HouseholdDialog>, 'footer' | 'keepOpen'> & {
		/** Something the save depends on, such as a photo upload, is still running. */
		waiting?: boolean;
		onSave: () => void;
	} = $props();
</script>

<!-- A window of form fields: a stray click beside it must not throw the typing away. -->
<HouseholdDialog {...rest} {busy} {onClose} keepOpen>
	{#snippet footer()}
		<button type="button" class={SECONDARY_BUTTON} disabled={busy} onclick={onClose}>ยกเลิก</button>
		<button type="button" class={PRIMARY_BUTTON} disabled={busy || waiting} onclick={onSave}>
			{busy ? 'กำลังบันทึก...' : 'บันทึก'}
		</button>
	{/snippet}
</HouseholdDialog>
