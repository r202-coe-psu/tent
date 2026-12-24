<script lang="ts">
	import type { MemberPhotoUploadMode } from '../../domain/unified-registration';
	import {
		recallPhotoPreview,
		rememberPhotoPreview,
		resolvePhotoPreviewUrl
	} from './registration-photo-preview';

	/** A list row's number, or the photo's thumbnail once one is uploaded. */
	let {
		number,
		photoId = null,
		previewUrl = null,
		mode = 'none'
	}: {
		number: number;
		/** Stored photo ref, resolved to a preview when `previewUrl` is not given. */
		photoId?: string | null;
		previewUrl?: string | null;
		mode?: MemberPhotoUploadMode | 'pet-onsite' | 'pet-public';
	} = $props();

	let resolvedUrl = $state<string | null>(null);

	$effect(() => {
		const id = photoId;
		const resolveMode = mode;
		resolvedUrl = null;
		if (previewUrl || !id) return;
		let cancelled = false;
		void resolvePhotoPreviewUrl(id, resolveMode).then((url) => {
			const fresh = isFreshObjectUrl(id, url);
			if (cancelled) {
				if (fresh) URL.revokeObjectURL(url);
				return;
			}
			if (!fresh) {
				resolvedUrl = url;
				return;
			}
			const cached = recallPhotoPreview(id);
			if (cached) {
				URL.revokeObjectURL(url);
				resolvedUrl = cached;
				return;
			}
			rememberPhotoPreview(id, url);
			resolvedUrl = url;
		});
		return () => {
			cancelled = true;
		};
	});

	function isFreshObjectUrl(id: string, url: string | null): url is string {
		return !!url && url.startsWith('blob:') && url !== id && url !== recallPhotoPreview(id);
	}

	const src = $derived(previewUrl ?? resolvedUrl);
</script>

{#if src}
	<img
		{src}
		alt=""
		class="size-12 shrink-0 rounded-lg border border-slate-200 object-cover"
		data-testid="wizard-row-thumb"
	/>
{:else}
	<span
		class="flex size-8 shrink-0 items-center justify-center rounded-full bg-domain-registration-subtle text-sm font-bold text-domain-registration-text tabular-nums"
	>
		{number}
	</span>
{/if}
