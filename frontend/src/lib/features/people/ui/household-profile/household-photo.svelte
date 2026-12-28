<script lang="ts">
	import ImageOff from '@lucide/svelte/icons/image-off';
	import EvacueePhoto from '../shared/evacuee-photo.svelte';

	let {
		imageUrl,
		alt,
		sizeClass = 'size-28!'
	}: { imageUrl: string | null; alt: string; sizeClass?: string } = $props();
</script>

{#if imageUrl}
	<EvacueePhoto photoId={imageUrl} {alt} class={sizeClass} />
{:else}
	<span
		class={[
			'flex shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] text-[#64748B]',
			sizeClass
		]}
	>
		<ImageOff class="size-6" aria-hidden="true" />
		<span class="text-sm">ไม่มีรูป</span>
	</span>
{/if}
