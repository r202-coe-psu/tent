<script lang="ts">
	import { Slider } from 'bits-ui';
	import ZoomIn from '@lucide/svelte/icons/zoom-in';
	import ZoomOut from '@lucide/svelte/icons/zoom-out';
	import type { CropRect } from '$lib/utils/image-compress';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { EVACUEE_PROFILE_I18N } from '../_constants/evacuee-profile.i18n';
	import {
		clampCropView,
		cropSize,
		initialCropView,
		maxCropZoom,
		toCropRect,
		type CropView,
		type ImageSize
	} from './evacuee-photo-crop';

	let {
		file,
		saving,
		onCancel,
		onConfirm,
		onUnreadable
	}: {
		file: File;
		saving: boolean;
		onCancel: () => void;
		onConfirm: (crop: CropRect) => void;
		/** The browser cannot decode the file (e.g. HEIC outside Safari). */
		onUnreadable: () => void;
	} = $props();

	const t = $derived(getTranslation(EVACUEE_PROFILE_I18N, langState.current).photoModal);

	let url = $state('');
	let image = $state.raw<ImageSize | null>(null);
	let view = $state.raw<CropView>({ zoom: 1, cx: 0, cy: 0 });
	let frameWidth = $state(0);
	/** Last pointer position while dragging. */
	let drag = $state.raw<{ x: number; y: number } | null>(null);

	/** Screen pixels per source pixel. */
	const scale = $derived(image ? frameWidth / cropSize(image, view.zoom) : 0);
	const maxZoom = $derived(image ? maxCropZoom(image) : 1);

	$effect(() => {
		const objectUrl = URL.createObjectURL(file);
		url = objectUrl;
		image = null;
		return () => URL.revokeObjectURL(objectUrl);
	});

	function loaded(event: Event & { currentTarget: EventTarget & Element }) {
		const { naturalWidth, naturalHeight } = event.currentTarget as HTMLImageElement;
		if (!naturalWidth || !naturalHeight) return onUnreadable();
		image = { width: naturalWidth, height: naturalHeight };
		view = initialCropView(image);
	}

	function change(next: Partial<CropView>) {
		if (image && !saving) view = clampCropView(image, { ...view, ...next });
	}

	/** Moves the picture under the frame by screen pixels. */
	function moveBy(dx: number, dy: number) {
		if (scale) change({ cx: view.cx - dx / scale, cy: view.cy - dy / scale });
	}

	/** A second finger lifting must not end the first one's drag. */
	function endDrag(event: PointerEvent) {
		if (event.isPrimary) drag = null;
	}

	const ARROWS: Record<string, [number, number]> = {
		ArrowLeft: [-10, 0],
		ArrowRight: [10, 0],
		ArrowUp: [0, -10],
		ArrowDown: [0, 10]
	};

	function onKeydown(event: KeyboardEvent) {
		const step = ARROWS[event.key];
		if (!step) return;
		event.preventDefault();
		moveBy(...step);
	}

	const actionButton =
		'flex min-h-12 w-full cursor-pointer items-center justify-center rounded-[10px] border text-base font-semibold focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60';
</script>

<div class="flex flex-col gap-4">
	<button
		type="button"
		aria-label={t.cropFrame}
		disabled={saving}
		bind:clientWidth={frameWidth}
		onpointerdown={(event) => {
			if (saving || !event.isPrimary || event.button !== 0) return;
			event.currentTarget.setPointerCapture(event.pointerId);
			drag = { x: event.clientX, y: event.clientY };
		}}
		onpointermove={(event) => {
			if (!drag || !event.isPrimary) return;
			moveBy(event.clientX - drag.x, event.clientY - drag.y);
			drag = { x: event.clientX, y: event.clientY };
		}}
		onpointerup={endDrag}
		onpointercancel={endDrag}
		onlostpointercapture={() => (drag = null)}
		onkeydown={onKeydown}
		class={[
			'relative mx-auto block aspect-square w-full max-w-[300px] touch-none overflow-hidden rounded-2xl bg-slate-100 select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none',
			drag ? 'cursor-grabbing' : 'cursor-grab'
		]}
	>
		{#if url}
			<img
				src={url}
				alt=""
				draggable="false"
				onload={loaded}
				onerror={onUnreadable}
				style:width="{(image?.width ?? 0) * scale}px"
				style:height="{(image?.height ?? 0) * scale}px"
				style:transform="translate({frameWidth / 2 - view.cx * scale}px, {frameWidth / 2 -
					view.cy * scale}px)"
				class="absolute top-0 left-0 max-w-none"
			/>
		{/if}
	</button>

	<p class="text-center text-sm text-slate-500">{t.cropHint}</p>

	<div class="flex items-center gap-3 text-slate-500">
		<ZoomOut class="size-5 shrink-0" aria-hidden="true" />
		<Slider.Root
			type="single"
			value={view.zoom}
			onValueChange={(zoom) => change({ zoom })}
			min={1}
			max={Math.max(maxZoom, 1.01)}
			step={0.01}
			disabled={saving || maxZoom === 1}
			class="relative flex h-11 w-full touch-none items-center select-none data-disabled:opacity-50"
		>
			<span class="relative h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
				<Slider.Range class="absolute h-full bg-primary" />
			</span>
			<Slider.Thumb
				index={0}
				aria-label={t.cropZoom}
				class="block size-6 cursor-pointer rounded-full border-2 border-primary bg-white focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
			/>
		</Slider.Root>
		<ZoomIn class="size-5 shrink-0" aria-hidden="true" />
	</div>

	<div class="flex flex-col gap-2">
		<button
			type="button"
			disabled={saving || !image}
			onclick={() => image && onConfirm(toCropRect(image, view))}
			class="{actionButton} border-primary bg-primary text-primary-foreground hover:bg-primary/90"
		>
			{saving ? t.saving : t.cropSave}
		</button>
		<button
			type="button"
			disabled={saving}
			onclick={onCancel}
			class="{actionButton} border-slate-300 bg-white text-slate-900"
		>
			{t.cropBack}
		</button>
	</div>
</div>
