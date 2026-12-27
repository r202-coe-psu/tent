<script lang="ts">
	import { TONE_BADGE, TONE_FILL, type Tone } from './styles';

	let { tone, label }: { tone: Tone; label: string } = $props();
</script>

<span
	class="inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium {TONE_BADGE[
		tone
	]}"
>
	<span class="h-1.5 w-1.5 rounded-full {TONE_FILL[tone]}" aria-hidden="true"></span>
	{label}
</span>
