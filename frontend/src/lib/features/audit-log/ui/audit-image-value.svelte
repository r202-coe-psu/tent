<script lang="ts">
	import { imageRepository } from '$lib/features/images';

	let { imageId, shelterCode }: { imageId: string; shelterCode: string | null } = $props();

	let thumbUrl = $state<string | null>(null);
	let fullUrl = $state<string | null>(null);
	let status = $state<'loading' | 'ready' | 'missing'>('loading');
	let expanded = $state(false);

	$effect(() => {
		const repo = imageRepository(shelterCode ?? undefined);
		let url: string | null = null;
		let cancelled = false;
		status = 'loading';
		repo
			.getThumbnailUrl(imageId)
			.then((u) => {
				if (cancelled) {
					if (u) URL.revokeObjectURL(u);
					return;
				}
				url = u;
				thumbUrl = u;
				status = u ? 'ready' : 'missing';
			})
			.catch(() => {
				if (!cancelled) status = 'missing';
			});
		return () => {
			cancelled = true;
			if (url) URL.revokeObjectURL(url);
			thumbUrl = null;
		};
	});

	$effect(() => {
		if (!expanded) return;
		const repo = imageRepository(shelterCode ?? undefined);
		let url: string | null = null;
		let cancelled = false;
		repo
			.getFullImageUrl(imageId)
			.then((u) => {
				if (cancelled) {
					if (u) URL.revokeObjectURL(u);
					return;
				}
				url = u;
				fullUrl = u;
			})
			.catch(() => {});
		return () => {
			cancelled = true;
			if (url) URL.revokeObjectURL(url);
			fullUrl = null;
		};
	});
</script>

{#if status === 'loading'}
	<div
		class="size-20 animate-pulse rounded-md bg-slate-100"
		role="status"
		aria-label="กำลังโหลดรูป"
	></div>
{:else if status === 'missing'}
	<div class="space-y-1">
		<div
			class="flex size-20 items-center justify-center rounded-md border border-dashed border-slate-300 bg-slate-50 text-xs font-normal text-slate-500"
		>
			ไม่พบรูป
		</div>
		<p class="text-xs font-normal wrap-anywhere text-slate-400">{imageId}</p>
	</div>
{:else}
	<button
		type="button"
		class="block cursor-zoom-in rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
		aria-expanded={expanded}
		aria-label={expanded ? 'ย่อรูป' : 'ดูรูปขนาดเต็ม'}
		onclick={() => (expanded = !expanded)}
	>
		{#if expanded && fullUrl}
			<img src={fullUrl} alt="รูปถ่าย" class="max-h-72 w-full rounded-md object-contain" />
		{:else}
			<img
				src={thumbUrl}
				alt="รูปถ่าย"
				class="size-20 rounded-md border border-slate-200 object-cover"
			/>
		{/if}
	</button>
{/if}
