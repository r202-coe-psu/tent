<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import { PRIMARY_BUTTON } from './household-profile-display';

	let { label, onclick }: { label: string; onclick: () => void } = $props();
</script>

<button type="button" aria-haspopup="dialog" class={PRIMARY_BUTTON} {onclick}>
	<Plus class="size-4" />
	{label}
</button>
