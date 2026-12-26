<script lang="ts">
	import { tick, untrack } from 'svelte';
	import Cat from '@lucide/svelte/icons/cat';
	import Dog from '@lucide/svelte/icons/dog';
	import PawPrint from '@lucide/svelte/icons/paw-print';
	import type { AuthorContext } from '$lib/db/model';
	import { useSaveImage } from '$lib/features/images';
	import type { PetGroup } from '../../domain/people';
	import HouseholdPetFields from './household-pet-fields.svelte';
	import {
		PET_KIND_LABEL,
		draftLabels,
		draftToPet,
		isMissingCount,
		isMissingSpecies,
		newPetDraft,
		petToDraft,
		type PetDraft,
		type PetKind
	} from './household-pets';
	import HouseholdSaveDialog from './household-save-dialog.svelte';
	import { EMPTY_HINT, SECONDARY_BUTTON } from './household-profile-display';

	let {
		pets,
		author,
		busy,
		error,
		onClose,
		onSave
	}: {
		pets: PetGroup[];
		/** Who an uploaded photo is stored under. */
		author: () => AuthorContext;
		busy: boolean;
		error: string;
		onClose: () => void;
		onSave: (pets: PetGroup[]) => void;
	} = $props();

	const ADD = [
		{ kind: 'dog', icon: Dog },
		{ kind: 'cat', icon: Cat },
		{ kind: 'other', icon: PawPrint }
	] as const;

	const saveImage = useSaveImage();
	let nextId = untrack(() => pets.length);
	let drafts = $state<PetDraft[]>(untrack(() => pets.map(petToDraft)));
	let showErrors = $state(false);
	let uploadingId = $state<number | null>(null);
	let uploadError = $state('');
	const labels = $derived(draftLabels(drafts));

	async function add(kind: PetKind) {
		const id = nextId++;
		drafts.push(newPetDraft(kind, id));
		await tick();
		focusField(kind === 'other' ? 'species' : 'name', id);
	}

	const focusField = (name: string, id: number) =>
		document.getElementById(`household-pet-${name}-${id}`)?.focus();

	async function pickPhoto(id: number, file: File) {
		uploadingId = id;
		uploadError = '';
		try {
			const { _id } = await saveImage.mutateAsync({ file, ctx: author() });
			const draft = drafts.find((d) => d.id === id);
			if (draft) draft.imageUrl = _id;
		} catch (e) {
			uploadError = `อัปโหลดรูปไม่สำเร็จ: ${e instanceof Error ? e.message : String(e)}`;
		} finally {
			uploadingId = null;
		}
	}

	function remove(id: number) {
		uploadError = '';
		drafts = drafts.filter((d) => d.id !== id);
	}

	async function save() {
		uploadError = '';
		const invalid = drafts.find((d) => isMissingSpecies(d) || isMissingCount(d));
		if (invalid) {
			showErrors = true;
			await tick();
			focusField(isMissingCount(invalid) ? 'count' : 'species', invalid.id);
			return;
		}
		onSave($state.snapshot(drafts).map(draftToPet));
	}
</script>

<HouseholdSaveDialog
	title="แก้ไขสัตว์เลี้ยง"
	description="บันทึกหนึ่งรายการต่อสัตว์หนึ่งตัว"
	titleId="household-pets-title"
	widthClass="max-w-[720px]"
	stickyFooter
	{busy}
	waiting={uploadingId !== null}
	error={uploadError || error}
	{onClose}
	onSave={save}
>
	{#each drafts as draft, i (draft.id)}
		<HouseholdPetFields
			bind:pet={drafts[i]!}
			label={labels[i]!}
			disabled={busy || uploadingId !== null}
			uploading={uploadingId === draft.id}
			{showErrors}
			onPickPhoto={(file) => pickPhoto(draft.id, file)}
			onRemove={() => remove(draft.id)}
		/>
	{:else}
		<p class={EMPTY_HINT}>ยังไม่มีสัตว์เลี้ยง เลือกชนิดด้านล่างเพื่อเพิ่ม</p>
	{/each}
	<div class="flex flex-col gap-2">
		<h3 class="m-0 text-base font-bold text-[#0F172A]">เพิ่มสัตว์เลี้ยง</h3>
		<div class="flex flex-wrap gap-2">
			{#each ADD as { kind, icon: Icon } (kind)}
				<button
					type="button"
					class={SECONDARY_BUTTON}
					disabled={busy || uploadingId !== null}
					onclick={() => add(kind)}
				>
					<Icon class="size-[18px]" aria-hidden="true" />
					{PET_KIND_LABEL[kind]}
				</button>
			{/each}
		</div>
	</div>
</HouseholdSaveDialog>
