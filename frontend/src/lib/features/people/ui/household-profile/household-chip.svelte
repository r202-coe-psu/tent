<script lang="ts">
	import { CHIP_CLASS, CHIP_TONE_CLASS, type ChipTone } from '../profile-tabs/profile-tabs';

	let {
		label,
		tone = 'slate',
		dot = false
	}: { label: string; tone?: ChipTone; dot?: boolean } = $props();
</script>

<span class={[CHIP_CLASS, CHIP_TONE_CLASS[tone], 'shrink-0 text-[13px] whitespace-nowrap']}>
	{#if dot}
		<span class="size-1.5 shrink-0 rounded-full bg-current opacity-70" aria-hidden="true"></span>
	{/if}
	{label}
</span>
