<script lang="ts">
	import Camera from '@lucide/svelte/icons/camera';
	import ImageUp from '@lucide/svelte/icons/image-up';
	import X from '@lucide/svelte/icons/x';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { EVACUEE_PROFILE_I18N } from '../_constants/evacuee-profile.i18n';
	import EvacueeDialogFrame from './evacuee-dialog-frame.svelte';
	import EvacueeProfileAvatar from './evacuee-profile-avatar.svelte';

	let {
		show,
		name,
		photoId,
		saving,
		onClose,
		onPick,
		onRemove
	}: {
		show: boolean;
		name: string;
		photoId: string | null | undefined;
		saving: boolean;
		onClose: () => void;
		onPick: (file: File) => void;
		onRemove: () => void;
	} = $props();

	const t = $derived(getTranslation(EVACUEE_PROFILE_I18N, langState.current).photoModal);
	const shell = $derived(getTranslation(EVACUEE_PROFILE_I18N, langState.current).editShell);

	let cameraInput = $state<HTMLInputElement | null>(null);
	let uploadInput = $state<HTMLInputElement | null>(null);

	function picked(event: Event & { currentTarget: HTMLInputElement }) {
		const file = event.currentTarget.files?.[0];
		event.currentTarget.value = '';
		if (file) onPick(file);
	}

	const actionButton =
		'flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] border text-[15px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7] disabled:cursor-not-allowed disabled:opacity-60';
</script>

<EvacueeDialogFrame
	{show}
	titleId="evacuee-photo-modal-title"
	widthClass="max-w-[420px]"
	escapeDisabled={saving}
	{onClose}
>
	<div class="flex flex-col gap-4">
		<div class="flex items-start justify-between gap-3">
			<div class="min-w-0">
				<h2 id="evacuee-photo-modal-title" class="text-lg font-bold text-[#0F172A]">{t.title}</h2>
				<p class="mt-0.5 text-sm break-words text-[#64748B]">{name}</p>
			</div>
			<button
				type="button"
				aria-label={shell.close}
				title={shell.close}
				disabled={saving}
				onclick={onClose}
				class="-mt-2 -mr-2.5 inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-[10px] text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A] disabled:opacity-50"
			>
				<X class="size-5" />
			</button>
		</div>

		<div class="flex justify-center py-2">
			<EvacueeProfileAvatar {photoId} {name} size={160} radius={20} fontSize={64} />
		</div>

		<p class="text-center text-[13px] text-[#64748B]">{t.hint}</p>

		<input
			bind:this={cameraInput}
			type="file"
			accept="image/*"
			capture="user"
			class="sr-only"
			tabindex="-1"
			onchange={picked}
		/>
		<input
			bind:this={uploadInput}
			type="file"
			accept="image/*"
			class="sr-only"
			tabindex="-1"
			onchange={picked}
		/>

		<div class="flex flex-col gap-2">
			<button
				type="button"
				disabled={saving}
				onclick={() => cameraInput?.click()}
				class="{actionButton} border-[#0A2647] bg-[#0A2647] text-white"
			>
				<Camera class="size-[18px]" />
				{t.takePhoto}
			</button>
			<button
				type="button"
				disabled={saving}
				onclick={() => uploadInput?.click()}
				class="{actionButton} border-[#CBD5E1] bg-white text-[#0F172A]"
			>
				<ImageUp class="size-[18px]" />
				{t.upload}
			</button>
			{#if photoId}
				<button
					type="button"
					disabled={saving}
					onclick={onRemove}
					class="{actionButton} border-transparent bg-transparent text-[#B91C1C]"
				>
					{t.remove}
				</button>
			{/if}
		</div>
	</div>
</EvacueeDialogFrame>
