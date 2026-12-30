<script lang="ts">
	import { toast } from 'svelte-sonner';
	import ImageUp from '@lucide/svelte/icons/image-up';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import X from '@lucide/svelte/icons/x';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { EVACUEE_PROFILE_I18N } from '../_constants/evacuee-profile.i18n';
	import type { CropRect } from '$lib/utils/image-compress';
	import EvacueeDialogFrame from './evacuee-dialog-frame.svelte';
	import EvacueePhotoCropper from './evacuee-photo-cropper.svelte';
	import { PROFILE_PHOTO_TYPES, profilePhotoProblem } from './evacuee-photo-file';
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
		/** Both resolve to whether the change was saved; the modal stays open either way. */
		onPick: (file: File, crop: CropRect) => Promise<boolean>;
		onRemove: () => Promise<boolean>;
	} = $props();

	const t = $derived(getTranslation(EVACUEE_PROFILE_I18N, langState.current).photoModal);
	const shell = $derived(getTranslation(EVACUEE_PROFILE_I18N, langState.current).editShell);

	let uploadInput = $state<HTMLInputElement | null>(null);
	/** Removing a photo is destructive: the first click only asks, the second one removes. */
	let confirmingRemove = $state(false);
	/** Chosen file waiting to be cropped. */
	let cropFile = $state.raw<File | null>(null);

	$effect(() => {
		if (show) return;
		confirmingRemove = false;
		cropFile = null;
	});

	function picked(event: Event & { currentTarget: HTMLInputElement }) {
		const file = event.currentTarget.files?.[0];
		event.currentTarget.value = '';
		if (!file) return;
		const problem = profilePhotoProblem(file);
		if (problem) {
			toast.error(problem === 'type' ? t.badType : t.tooLarge);
			return;
		}
		cropFile = file;
	}

	async function saveCrop(crop: CropRect) {
		if (cropFile && (await onPick(cropFile, crop))) cropFile = null;
	}

	async function remove() {
		if (await onRemove()) confirmingRemove = false;
	}

	const actionButton =
		'flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] border text-base font-semibold focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60';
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
				class="-mt-2 -mr-2.5 inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-[10px] text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50"
			>
				<X class="size-5" />
			</button>
		</div>

		{#if cropFile}
			<EvacueePhotoCropper
				file={cropFile}
				{saving}
				onCancel={() => (cropFile = null)}
				onConfirm={saveCrop}
				onUnreadable={() => {
					cropFile = null;
					toast.error(t.unreadable);
				}}
			/>
		{:else}
			<div class="flex justify-center py-2">
				<EvacueeProfileAvatar {photoId} {name} size={160} radius={20} fontSize={64} />
			</div>

			<p class="text-center text-sm text-[#64748B]">{t.hint}</p>

			<input
				bind:this={uploadInput}
				type="file"
				accept={PROFILE_PHOTO_TYPES.join(',')}
				class="sr-only"
				tabindex="-1"
				onchange={picked}
			/>

			{#if saving}
				<p
					role="status"
					class="flex items-center justify-center gap-2 text-sm font-semibold text-[#0A2647]"
				>
					<LoaderCircle class="size-4 animate-spin" />
					{t.saving}
				</p>
			{/if}

			{#if confirmingRemove}
				<div
					role="alertdialog"
					aria-label={t.removeConfirm}
					class="flex flex-col gap-2 rounded-[10px] border border-[#FECACA] bg-[#FEF2F2] p-3"
				>
					<p class="text-sm font-semibold text-[#991B1B]">{t.removeConfirm}</p>
					<div class="flex flex-col gap-2 min-[641px]:flex-row-reverse">
						<button
							type="button"
							disabled={saving}
							onclick={remove}
							class="{actionButton} border-[#B91C1C] bg-[#B91C1C] text-white"
						>
							{t.removeConfirmYes}
						</button>
						<button
							type="button"
							disabled={saving}
							onclick={() => (confirmingRemove = false)}
							class="{actionButton} border-[#CBD5E1] bg-white text-[#0F172A]"
						>
							{t.removeCancel}
						</button>
					</div>
				</div>
			{:else}
				<div class="flex flex-col gap-2">
					<button
						type="button"
						disabled={saving}
						onclick={() => uploadInput?.click()}
						class="{actionButton} border-primary bg-primary text-primary-foreground hover:bg-primary/90"
					>
						<ImageUp class="size-[18px]" />
						{t.upload}
					</button>
					{#if photoId}
						<button
							type="button"
							disabled={saving}
							onclick={() => (confirmingRemove = true)}
							class="{actionButton} border-transparent bg-transparent text-[#B91C1C]"
						>
							{t.remove}
						</button>
					{/if}
				</div>
			{/if}
		{/if}
	</div>
</EvacueeDialogFrame>
