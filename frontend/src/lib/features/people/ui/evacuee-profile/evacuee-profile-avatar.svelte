<script lang="ts">
	import { tick } from 'svelte';
	import { imageRepository } from '$lib/features/images';

	let {
		photoId,
		name,
		size,
		radius,
		fontSize
	}: {
		photoId: string | null | undefined;
		name: string;
		/** px, square */
		size: number;
		/** px corner radius */
		radius: number;
		/** px, size of the fallback initial */
		fontSize: number;
	} = $props();

	const initial = $derived(name.trim().charAt(0).toUpperCase());

	let thumbUrl = $state<string | null>(null);
	$effect(() => {
		const id = photoId;
		let cancelled = false;
		let objectUrl: string | null = null;
		if (!id) {
			thumbUrl = null;
			return;
		}
		imageRepository()
			.getThumbnailUrl(id)
			.then((url) => {
				if (cancelled) {
					if (url?.startsWith('blob:')) URL.revokeObjectURL(url);
					return;
				}
				objectUrl = url;
				thumbUrl = url;
			})
			.catch(() => {
				if (!cancelled) thumbUrl = null;
			});
		return () => {
			cancelled = true;
			// Drop the <img> first and revoke once that has rendered, so it never points at a
			// revoked blob (broken-image flash).
			thumbUrl = null;
			const stale = objectUrl;
			if (stale?.startsWith('blob:')) void tick().then(() => URL.revokeObjectURL(stale));
		};
	});
</script>

{#if thumbUrl}
	<img
		src={thumbUrl}
		alt={name}
		style="width:{size}px;height:{size}px;border-radius:{radius}px"
		class="box-border shrink-0 border border-[#BFD4F2] object-cover"
	/>
{:else}
	<div
		aria-hidden="true"
		style="width:{size}px;height:{size}px;border-radius:{radius}px;font-size:{fontSize}px"
		class="box-border flex shrink-0 items-center justify-center border border-[#BFD4F2] bg-[#E4F0FF] font-bold text-[#124481]"
	>
		{initial}
	</div>
{/if}
