<script lang="ts">
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import PawPrint from '@lucide/svelte/icons/paw-print';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Loader2 from '@lucide/svelte/icons/loader-2';
	import Camera from '@lucide/svelte/icons/camera';
	import X from '@lucide/svelte/icons/x';
	import Check from '@lucide/svelte/icons/check';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import { onDestroy, tick, untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Checkbox } from '$lib/components/ui/checkbox/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { Textarea } from '$lib/components/ui/textarea/index.js';
	import { authStore } from '$lib/stores/auth.svelte';
	import { getShelterCode } from '$lib/db/shelter';
	import { useSaveImage } from '$lib/features/images';
	import {
		uploadShelterBookingPhoto,
		uploadUnassignedPhoto
	} from '$lib/features/public-register/data/public-register.api';
	import { compressImage } from '$lib/utils/image-compress';
	import { langState } from '$lib/states/i18n.svelte';
	import { getTranslation } from '$lib/utils/i18n';
	import { PUBLIC_BOOKING_FORM_I18N, REGISTRATION_WIZARD_I18N } from '$lib/constants/i18n';
	import { PETS_MAX_COUNT, isMeaningfulOtherPetNotes } from '../../domain/people';
	import type { UnifiedRegistrationChannel } from '../../domain/unified-registration';
	import {
		forgetPhotoPreview,
		rememberPhotoPreview,
		resolvePhotoPreviewUrl
	} from './registration-photo-preview';
	import * as Accordion from '$lib/components/ui/accordion/index.js';
	import { createPetCard, type PetCardItem } from './unified-registration-pets';

	let {
		petItems = $bindable<PetCardItem[]>(),
		pending = false,
		showPetPhotoUpload = false,
		channel = 'onsite',
		enableUnassignedPhoto = false,
		shelterCode = '',
		existingPets = [],
		petErrors = {},
		validationSeq = 0,
		variant = 'section',
		petsAnswer = $bindable<'no' | 'yes' | null>(null),
		editingPetId = null,
		flaggedPets = new Set<number>(),
		stacked = false,
		pageOpen = $bindable(false),
		onbeginedit,
		onsync
	}: {
		petItems: PetCardItem[];
		pending?: boolean;
		showPetPhotoUpload?: boolean;
		channel?: UnifiedRegistrationChannel;
		enableUnassignedPhoto?: boolean;
		shelterCode?: string;
		existingPets?: Array<{ species: string; name?: string; count?: number; details?: string }>;
		/** Pet card index → message (species missing for「อื่นๆ」). */
		petErrors?: Record<number, string>;
		/** Bumped on every failed submit so the collapsed section re-opens when it holds an error. */
		validationSeq?: number;
		variant?: 'section' | 'wizard';
		petsAnswer?: 'no' | 'yes' | null;
		editingPetId?: number | null;
		flaggedPets?: ReadonlySet<number>;
		/** Wizard below `lg`: list and editor are separate pages. */
		stacked?: boolean;
		/** Stacked wizard: the editor page is showing (the wizard footer reads it). */
		pageOpen?: boolean;
		onbeginedit?: (id: number, isNew: boolean) => void;
		onsync?: () => void;
	} = $props();

	const t = $derived(getTranslation(PUBLIC_BOOKING_FORM_I18N, langState.current));
	const tw = $derived(getTranslation(REGISTRATION_WIZARD_I18N, langState.current));
	const editingPet = $derived(
		variant === 'wizard' && editingPetId !== null
			? (petItems.find((p) => p.id === editingPetId) ?? null)
			: null
	);
	const editingPetIndex = $derived(editingPet ? petItems.indexOf(editingPet) : -1);
	/** Stacked (below `lg`): the wizard shows a list page and a nested editor page. */
	const showPetPage = $derived(variant === 'wizard' && stacked && pageOpen && editingPet !== null);

	async function setPetPage(open: boolean) {
		pageOpen = open;
		if (!stacked) return;
		await tick();
		document.getElementById('unified-pets')?.scrollIntoView({ block: 'start' });
	}

	function openPet(id: number) {
		onbeginedit?.(id, false);
		void setPetPage(true);
	}
	const showPetList = $derived(petsAnswer === 'yes' || petItems.length > 0);
	const totalPetCount = $derived(petItems.length);
	const existingPetCount = $derived(
		existingPets.reduce((sum, p) => sum + (Number(p.count) || 1), 0)
	);
	const petSlotsFull = $derived(existingPetCount + petItems.length >= PETS_MAX_COUNT);
	const familyPetTotal = $derived(existingPetCount + totalPetCount);
	/** Public numbers pets across the whole family (already registered + new). */
	const petSequenceOffset = $derived(channel === 'public' ? existingPetCount : 0);
	const petSequenceTotal = $derived(channel === 'public' ? familyPetTotal : totalPetCount);

	let nextPetId = untrack(() => Math.max(0, ...petItems.map((p) => p.id), 0) + 1);
	let uploadingPetId = $state<number | null>(null);
	let accordionValue = $state<string[]>(untrack(() => (petItems.length > 0 ? ['pets'] : [])));

	const hasPetError = $derived(Object.values(petErrors).some(Boolean));
	$effect(() => {
		void validationSeq;
		if (hasPetError && !untrack(() => accordionValue).includes('pets')) {
			accordionValue = [...untrack(() => accordionValue), 'pets'];
		}
	});

	function safeQuery<T>(fn: () => T, fallback: T): T {
		try {
			return fn();
		} catch {
			return fallback;
		}
	}

	const saveImage = safeQuery(() => useSaveImage(), {
		mutateAsync: async () => {
			throw new Error('image upload unavailable');
		}
	} as unknown as ReturnType<typeof useSaveImage>);

	function notifySync() {
		onsync?.();
	}

	function revokePetPreview(pet: PetCardItem) {
		if (pet.previewUrl?.startsWith('blob:') && pet.image_url) {
			// Session cache owns the blob for remount restore.
			pet.previewUrl = null;
			return;
		}
		if (pet.previewUrl?.startsWith('blob:')) {
			URL.revokeObjectURL(pet.previewUrl);
		}
		pet.previewUrl = null;
	}

	$effect(() => {
		const mode = channel === 'onsite' ? 'pet-onsite' : 'pet-public';
		for (const pet of petItems) {
			if (!pet.image_url || pet.previewUrl) continue;
			const id = pet.image_url;
			void resolvePhotoPreviewUrl(id, mode).then((url) => {
				const target = petItems.find((p) => p.id === pet.id && p.image_url === id);
				if (target && url) {
					target.previewUrl = url;
					petItems = [...petItems];
				}
			});
		}
	});

	onDestroy(() => {
		// Cached preview blobs are kept for remount; drop only unbound local blobs.
		for (const p of petItems) {
			if (p.previewUrl?.startsWith('blob:') && !p.image_url) {
				URL.revokeObjectURL(p.previewUrl);
			}
		}
	});

	function addPet(species: 'dog' | 'cat' | 'other') {
		if (pending) return;
		if (petSlotsFull) {
			toast.error(t.petMaxReached);
			return;
		}
		if (!accordionValue.includes('pets')) {
			accordionValue = [...accordionValue, 'pets'];
		}
		const maxExisting = petItems.reduce((m, p) => Math.max(m, p.id), 0);
		const id = Math.max(nextPetId, maxExisting + 1);
		nextPetId = id + 1;
		petItems = [...petItems, createPetCard(species, id)];
		petsAnswer = 'yes';
		notifySync();
		if (variant === 'wizard') onbeginedit?.(id, true);
		if (variant === 'wizard') void setPetPage(true);
	}

	function choosePetsAnswer(answer: 'no' | 'yes') {
		if (pending) return;
		if (answer === 'no' && petItems.length > 0) {
			toast.info(tw.petsClearFirst);
			return;
		}
		petsAnswer = answer;
	}

	function petRowName(pet: PetCardItem): string {
		return pet.name.trim() || petSpeciesLabel(pet);
	}

	/** An unnamed pet's row name is already its species, so the species is not repeated here. */
	function petRowSummary(pet: PetCardItem): string {
		const parts = pet.name.trim() ? [petSpeciesLabel(pet)] : [];
		if (pet.has_cage) parts.push(tw.hasCage);
		if (pet.details.trim()) parts.push(pet.details.trim());
		return parts.join(' · ');
	}

	function removePet(id: number) {
		if (pending) return;
		const removed = petItems.find((p) => p.id === id);
		if (removed) {
			forgetPhotoPreview(removed.image_url);
			revokePetPreview(removed);
		}
		petItems = petItems.filter((p) => p.id !== id);
		notifySync();
		if (pageOpen) void setPetPage(false);
	}

	async function onPetPhotoChange(petId: number, e: Event) {
		if (pending || !showPetPhotoUpload) return;
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;

		const pet = petItems.find((p) => p.id === petId);
		if (!pet) return;

		if (pet.species === 'other' && !isMeaningfulOtherPetNotes(pet.customSpecies)) {
			toast.error(t.petSpeciesRequiredBeforePhoto);
			return;
		}

		uploadingPetId = petId;
		try {
			const localPreview = URL.createObjectURL(file);
			let photoId: string;
			if (channel === 'onsite') {
				const ctx = {
					shelterCode: getShelterCode(),
					createdBy: authStore.user?.name ?? 'unknown'
				};
				const res = await saveImage.mutateAsync({ file, ctx });
				photoId = res._id;
			} else {
				const compressed = await compressImage(file);
				const contentType = compressed.full.type || 'image/webp';
				const filename = file.name || 'pet.webp';
				const form = new FormData();
				form.append('full', compressed.full, filename);
				form.append('thumb', compressed.thumbnail, 'thumb.webp');
				form.append('filename', filename);
				form.append('content_type', contentType);
				form.append('width', String(compressed.width));
				form.append('height', String(compressed.height));
				form.append('original_size', String(compressed.originalSize));
				form.append('compressed_size', String(compressed.compressedSize));
				form.append('thumbnail_size', String(compressed.thumbnailSize));
				const res = enableUnassignedPhoto
					? await uploadUnassignedPhoto(form)
					: await uploadShelterBookingPhoto(shelterCode.trim(), form);
				photoId = res.photo_id;
			}
			if (pet.image_url && pet.image_url !== photoId) {
				forgetPhotoPreview(pet.image_url);
			}
			revokePetPreview(pet);
			pet.previewUrl = localPreview;
			pet.image_url = photoId;
			rememberPhotoPreview(photoId, localPreview);
			notifySync();
			toast.success(t.petPhotoUploadOk);
		} catch {
			toast.error(t.petPhotoUploadFail);
		} finally {
			uploadingPetId = null;
		}
	}

	function clearPetPhoto(petId: number) {
		if (pending || uploadingPetId === petId) return;
		const pet = petItems.find((p) => p.id === petId);
		if (!pet) return;
		forgetPhotoPreview(pet.image_url);
		revokePetPreview(pet);
		pet.image_url = null;
		notifySync();
	}

	function petSpeciesLabel(item: PetCardItem): string {
		if (item.species === 'dog') return t.dogTitle;
		if (item.species === 'cat') return t.catTitle;
		return item.customSpecies.trim() || t.otherPetTitle;
	}
</script>

{#snippet petCard(pet: PetCardItem, petIndex: number)}
	<div
		id="unified-pet-card-{pet.id}"
		data-registration-item={channel === 'public' && familyPetTotal > 1 ? 'pet' : undefined}
		data-registration-index={existingPetCount + petIndex + 1}
		data-registration-total={familyPetTotal}
		class={variant === 'wizard' && stacked
			? ''
			: 'rounded-xl border border-slate-200/80 bg-white p-2.5 shadow-2xs sm:p-3'}
	>
		<div class="mb-2 flex flex-wrap items-center justify-between gap-2">
			<div class="flex min-w-0 items-center gap-2">
				<span
					class="inline-flex shrink-0 items-center rounded-md border px-2 py-0.5 text-xs font-semibold
								{pet.species === 'dog'
						? 'border-amber-200 bg-amber-50 text-amber-900'
						: pet.species === 'cat'
							? 'border-sky-200 bg-sky-50 text-sky-900'
							: 'border-emerald-200 bg-emerald-50 text-emerald-900'}"
				>
					{petSpeciesLabel(pet)}
				</span>
				<span class="truncate text-sm font-semibold text-foreground tabular-nums">
					{variant === 'wizard'
						? tw.petNumber(petSequenceOffset + petIndex + 1)
						: `${t.petIndexSuffix} ${petSequenceOffset + petIndex + 1}/${petSequenceTotal}`}
				</span>
			</div>

			<Button
				type="button"
				variant="ghost"
				size="sm"
				disabled={pending}
				onclick={() => removePet(pet.id)}
				class="h-7 shrink-0 px-2 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
			>
				<Trash2 class="mr-1 size-3.5" />
				{t.removeBtn}
			</Button>
		</div>

		<div class="flex flex-col gap-2.5 {showPetPhotoUpload ? 'sm:flex-row sm:items-start' : ''}">
			{#if showPetPhotoUpload}
				<div class="flex shrink-0 items-start gap-2 sm:w-32 sm:flex-col">
					<div
						class="relative flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-dashed border-border bg-muted/30 sm:size-16"
					>
						{#if uploadingPetId === pet.id}
							<Loader2 class="size-5 animate-spin text-primary" />
						{:else if pet.previewUrl}
							<img src={pet.previewUrl} alt={t.petPhotoLabel} class="size-full object-cover" />
						{:else}
							<Camera class="size-5 text-muted-foreground/50" />
						{/if}
					</div>
					<div
						class="flex min-w-0 flex-1 flex-wrap items-center gap-1 sm:w-full sm:flex-col sm:items-stretch"
					>
						<label
							for="pet-photo-{pet.id}"
							class="inline-flex min-h-8 min-w-0 cursor-pointer items-center justify-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-semibold text-foreground shadow-xs transition-colors hover:bg-muted {pending ||
							uploadingPetId === pet.id
								? 'pointer-events-none opacity-60'
								: ''}"
						>
							<Camera class="size-3.5 shrink-0 text-primary" />
							<span class="min-w-0 text-center leading-tight break-words">
								{pet.previewUrl || pet.image_url ? t.petPhotoChange : t.petPhotoPick}
							</span>
						</label>
						<input
							id="pet-photo-{pet.id}"
							type="file"
							accept="image/*"
							class="sr-only"
							disabled={pending || uploadingPetId === pet.id}
							onchange={(e) => void onPetPhotoChange(pet.id, e)}
						/>
						{#if pet.previewUrl || pet.image_url}
							<Button
								type="button"
								variant="ghost"
								size="sm"
								disabled={pending || uploadingPetId === pet.id}
								onclick={() => clearPetPhoto(pet.id)}
								class="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
								aria-label={t.petPhotoRemove}
							>
								<X class="size-3.5" />
								{t.petPhotoRemove}
							</Button>
						{/if}
					</div>
				</div>
			{/if}

			<div class="min-w-0 flex-1 space-y-2">
				<div class="grid grid-cols-1 gap-2 {pet.species === 'other' ? 'sm:grid-cols-2' : ''}">
					{#if pet.species === 'other'}
						<div class="space-y-1">
							<Label for="pet-species-{pet.id}" class="text-xs font-semibold text-foreground">
								{t.petSpeciesCustomLabel} <span class="text-destructive">*</span>
							</Label>
							<Input
								id="pet-species-{pet.id}"
								placeholder={t.petSpeciesCustomPlaceholder}
								bind:value={pet.customSpecies}
								disabled={pending}
								aria-invalid={petErrors[petIndex] ? true : undefined}
								aria-describedby={petErrors[petIndex] ? `pet-species-${pet.id}-error` : undefined}
								class="h-9 text-sm"
								oninput={notifySync}
							/>
							{#if petErrors[petIndex]}
								<p id="pet-species-{pet.id}-error" class="text-2xs text-destructive">
									{petErrors[petIndex]}
								</p>
							{/if}
						</div>
					{/if}

					<div class="space-y-1">
						<Label class="text-xs font-semibold text-foreground">
							{t.petNameLabel}
						</Label>
						<Input
							placeholder={t.petNamePlaceholder}
							bind:value={pet.name}
							disabled={pending}
							class="h-9 text-sm"
							oninput={notifySync}
						/>
					</div>
				</div>

				<div class="space-y-1">
					<Label class="text-xs font-semibold text-foreground">
						{t.petExtraLabel}
					</Label>
					<Textarea
						placeholder={t.petExtraPlaceholder}
						bind:value={pet.details}
						disabled={pending}
						rows={1}
						class="min-h-9 resize-y text-sm"
						oninput={notifySync}
					/>
				</div>

				<label
					class="flex min-h-8 cursor-pointer items-center gap-2 text-sm text-foreground select-none"
				>
					<Checkbox
						checked={pet.has_cage}
						onCheckedChange={(v) => {
							pet.has_cage = v === true;
							notifySync();
						}}
						disabled={pending}
						class="size-4"
					/>
					<span>{t.petHasCage}</span>
				</label>
			</div>
		</div>
	</div>
{/snippet}

{#snippet existingPetsBlock()}
	{#if existingPets && existingPets.length > 0}
		<div class="mb-4 rounded-xl border border-primary/20 bg-primary/5 p-3.5 sm:p-4">
			<div class="flex items-center gap-2">
				<PawPrint class="size-4 text-primary" />
				<span class="text-xs font-semibold text-foreground sm:text-sm">
					{t.existingPetsTitle(existingPets.length)}
				</span>
				<span class="rounded bg-primary/10 px-1.5 py-0.5 text-2xs font-medium text-primary">
					{t.existingPetsBadge}
				</span>
			</div>
			<p class="mt-1 text-xs text-muted-foreground">
				{t.existingPetsHint}
			</p>
			<div class="mt-2.5 flex flex-wrap gap-2">
				{#each existingPets as ep, i (i)}
					<div
						class="inline-flex items-center gap-1.5 rounded-lg border border-border/80 bg-background px-2.5 py-1 text-xs shadow-2xs"
					>
						<span class="font-medium text-foreground">
							{ep.species === 'dog'
								? t.dogTitle
								: ep.species === 'cat'
									? t.catTitle
									: ep.species === 'other'
										? t.otherPetTitle
										: ep.species}
							{#if ep.name}· {ep.name}{/if}
						</span>
						{#if ep.count && ep.count > 1}
							<span class="text-muted-foreground">{t.petCountParen(ep.count)}</span>
						{/if}
						{#if ep.details}
							<span class="text-muted-foreground">· {ep.details}</span>
						{/if}
					</div>
				{/each}
			</div>
		</div>
	{/if}
{/snippet}

{#snippet petStatus(needsFix: boolean)}
	{#if needsFix}
		<span
			class="inline-flex shrink-0 items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-900"
		>
			<CircleAlert class="size-3.5" aria-hidden="true" />
			{tw.statusNeedsFix}
		</span>
	{:else}
		<span
			class="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-900"
		>
			<Check class="size-3.5" aria-hidden="true" />
			{tw.statusComplete}
		</span>
	{/if}
{/snippet}

{#snippet petsHeader()}
	<div class="flex items-start justify-between gap-3">
		<div>
			<h2 class="text-xl font-bold text-slate-900 sm:text-2xl">
				{channel === 'public' ? tw.petsTitle : tw.stepPets}
			</h2>
			{#if channel === 'public'}
				<p class="mt-1 text-base text-slate-600">{tw.petsDesc}</p>
			{/if}
		</div>
		{#if familyPetTotal > 0}
			<span
				class="inline-flex shrink-0 items-center rounded-full border border-domain-registration-border bg-domain-registration-subtle px-2.5 py-0.5 text-xs font-semibold text-domain-registration-text tabular-nums"
			>
				{tw.petsCount(familyPetTotal)}
			</span>
		{/if}
	</div>
{/snippet}

{#snippet petsAnswerChoice()}
	<div class="grid grid-cols-2 gap-3" role="radiogroup" aria-label={tw.petsTitle}>
		{#each [{ value: 'no', label: tw.petsNo }, { value: 'yes', label: tw.petsYes }] as const as option (option.value)}
			{@const selected = option.value === 'yes' ? showPetList : petsAnswer === 'no'}
			<button
				type="button"
				role="radio"
				aria-checked={selected}
				disabled={pending}
				onclick={() => choosePetsAnswer(option.value)}
				class="flex min-h-12 items-center gap-3 rounded-xl border px-4 text-left text-base font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 focus-visible:outline-none {selected
					? 'border-domain-registration-strong bg-domain-registration-subtle text-domain-registration-text'
					: 'border-slate-200/80 bg-white text-slate-700 hover:border-domain-registration-border'}"
			>
				<span
					class="flex size-5 shrink-0 items-center justify-center rounded-full border-2 {selected
						? 'border-domain-registration-strong'
						: 'border-slate-300'}"
					aria-hidden="true"
				>
					{#if selected}
						<span class="size-2.5 rounded-full bg-domain-registration-strong"></span>
					{/if}
				</span>
				{option.label}
			</button>
		{/each}
	</div>
{/snippet}

{#snippet petsList()}
	{#if petItems.length === 0}
		<p
			class="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-center text-sm text-slate-600"
		>
			{tw.petsEmpty}
		</p>
	{:else}
		<ul class="space-y-2">
			{#each petItems as pet, petIndex (pet.id)}
				{@const needsFix = flaggedPets.has(petIndex)}
				{@const selected = !stacked && editingPetId === pet.id}
				<li>
					<button
						type="button"
						data-testid="wizard-pet-row"
						aria-current={selected ? 'true' : undefined}
						disabled={pending}
						onclick={() => openPet(pet.id)}
						class="flex min-h-14 w-full items-start gap-3 rounded-xl border bg-white px-3 py-2.5 text-left shadow-2xs transition-colors focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 focus-visible:outline-none disabled:opacity-60 {selected
							? 'border-domain-registration-strong bg-domain-registration-subtle'
							: needsFix
								? 'border-red-200 hover:border-red-300'
								: 'border-slate-200/80 hover:border-domain-registration-border'}"
					>
						<span
							class="flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-bold tabular-nums {selected
								? 'bg-domain-registration-strong text-white'
								: 'bg-domain-registration-subtle text-domain-registration-text'}"
						>
							{existingPetCount + petIndex + 1}
						</span>
						<span class="min-w-0 flex-1">
							<span class="block text-base font-semibold break-words text-slate-900"
								>{petRowName(pet)}</span
							>
							<span class="block truncate text-sm text-slate-500">{petRowSummary(pet)}</span>
							<span class="mt-1 block">{@render petStatus(needsFix)}</span>
						</span>
						<ChevronRight class="size-5 shrink-0 self-center text-slate-400" aria-hidden="true" />
					</button>
				</li>
			{/each}
		</ul>
	{/if}
{/snippet}

{#snippet petsAdd()}
	<div class="grid grid-cols-3 gap-2">
		{#each [{ species: 'dog', label: tw.addDog }, { species: 'cat', label: tw.addCat }, { species: 'other', label: tw.addOtherPet }] as const as option (option.species)}
			<Button
				type="button"
				variant="outline"
				disabled={pending || petSlotsFull}
				onclick={() => addPet(option.species)}
				class="min-h-11 gap-1.5 rounded-xl border-dashed text-sm font-semibold"
			>
				<Plus class="size-4" aria-hidden="true" />
				{option.label}
			</Button>
		{/each}
	</div>
	<p
		class="flex items-start gap-2 rounded-xl border border-slate-200/80 bg-slate-50 p-3 text-sm text-slate-600"
	>
		<PawPrint class="mt-0.5 size-4 shrink-0 text-slate-500" aria-hidden="true" />
		{tw.petsLimitHint(PETS_MAX_COUNT)}
	</p>
{/snippet}

{#if variant === 'wizard' && showPetPage && editingPet}
	<div
		id="unified-pets"
		class="flex scroll-mt-[calc(var(--registration-sticky-top,0px)+1rem)] flex-col gap-4"
	>
		<button
			type="button"
			onclick={() => setPetPage(false)}
			class="inline-flex min-h-11 cursor-pointer items-center gap-1 self-start rounded-md pr-3 text-sm font-semibold text-slate-700 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
		>
			<ChevronLeft class="size-4" aria-hidden="true" />
			{tw.backToPetList}
		</button>
		{@render petCard(editingPet, editingPetIndex)}
	</div>
{:else if variant === 'wizard'}
	<div
		id="unified-pets"
		class="scroll-mt-[calc(var(--registration-sticky-top,0px)+1rem)] space-y-4"
	>
		{@render petsHeader()}
		{@render existingPetsBlock()}
		{@render petsAnswerChoice()}
		{#if showPetList}
			<div class="grid gap-4 lg:grid-cols-[20rem_minmax(0,1fr)] lg:items-start">
				<div class="space-y-3">
					{@render petsList()}
					{@render petsAdd()}
				</div>
				{#if !stacked}
					<div class="min-w-0">
						<!-- An empty list already says so on the left; this side only waits for a pick -->
						{#if editingPet}
							{@render petCard(editingPet, editingPetIndex)}
						{:else if petItems.length > 0}
							<p
								class="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-600"
							>
								{tw.selectPetHint}
							</p>
						{/if}
					</div>
				{/if}
			</div>
		{/if}
	</div>
{:else}
	<section
		id="unified-pets"
		data-surface="dark"
		class="unified-reg-band unified-reg-scroll-mt max-sm:border-y"
	>
		<Accordion.Root type="multiple" bind:value={accordionValue} class="w-full">
			<Accordion.Item
				value="pets"
				class="unified-reg-band-flat overflow-hidden rounded-2xl border border-amber-200 bg-amber-50/70 shadow-2xs"
			>
				<Accordion.Trigger
					class="flex w-full items-center justify-between p-4 transition-colors hover:bg-slate-50/50 hover:no-underline sm:p-5"
				>
					<div class="flex items-center gap-2.5 text-left">
						<div
							class="flex size-9 shrink-0 items-center justify-center rounded-xl border border-primary/20 bg-primary/10 text-primary"
						>
							<PawPrint class="size-5" />
						</div>
						<div>
							<div class="flex items-center gap-2">
								<h2 class="text-base font-bold text-foreground sm:text-lg">{t.sectionPets}</h2>
								{#if totalPetCount > 0}
									<span
										class="inline-flex items-center rounded-full border border-primary/20 bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary"
									>
										{t.petsBadge(totalPetCount)}
									</span>
								{/if}
							</div>
							<p class="mt-0.5 text-xs text-muted-foreground">
								{totalPetCount > 0 ? t.petsSavedCount(totalPetCount) : t.sectionPetsDesc}
							</p>
						</div>
					</div>
				</Accordion.Trigger>

				<Accordion.Content class="border-t border-slate-100 p-4 pt-3 sm:p-5">
					{@render existingPetsBlock()}

					<div
						class="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-3"
					>
						<span class="text-xs font-medium text-foreground">
							{totalPetCount > 0 ? t.petListTitle(totalPetCount) : t.addPetsTitle}
							{#if petSlotsFull}
								<span class="ml-1 font-normal text-amber-800">· {t.petMaxReached}</span>
							{/if}
						</span>
						<div class="flex flex-wrap items-center gap-1.5">
							<Button
								type="button"
								variant="outline"
								size="sm"
								disabled={pending || petSlotsFull}
								onclick={() => addPet('dog')}
								class="h-8 gap-1 text-xs"
							>
								<Plus class="size-3.5" />
								{t.addDog}
							</Button>
							<Button
								type="button"
								variant="outline"
								size="sm"
								disabled={pending || petSlotsFull}
								onclick={() => addPet('cat')}
								class="h-8 gap-1 text-xs"
							>
								<Plus class="size-3.5" />
								{t.addCat}
							</Button>
							<Button
								type="button"
								variant="outline"
								size="sm"
								disabled={pending || petSlotsFull}
								onclick={() => addPet('other')}
								class="h-8 gap-1 text-xs"
							>
								<Plus class="size-3.5" />
								{t.addOtherPet}
							</Button>
						</div>
					</div>

					{#if petItems.length === 0}
						<div
							class="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-border/80 bg-white p-4 text-center"
						>
							<PawPrint class="size-6 text-muted-foreground/50" />
							<p class="text-sm font-medium text-foreground">{t.sectionPetsEmpty}</p>
							<p class="text-xs text-muted-foreground">{t.sectionPetsEmptyHint}</p>
							<div class="mt-1 flex flex-wrap justify-center gap-2">
								<Button
									type="button"
									variant="outline"
									size="sm"
									disabled={pending || petSlotsFull}
									onclick={() => addPet('dog')}
									class="h-8 gap-1 text-xs"
								>
									<Plus class="size-3.5" />
									{t.addDogFull}
								</Button>
								<Button
									type="button"
									variant="outline"
									size="sm"
									disabled={pending || petSlotsFull}
									onclick={() => addPet('cat')}
									class="h-8 gap-1 text-xs"
								>
									<Plus class="size-3.5" />
									{t.addCatFull}
								</Button>
								<Button
									type="button"
									variant="outline"
									size="sm"
									disabled={pending || petSlotsFull}
									onclick={() => addPet('other')}
									class="h-8 gap-1 text-xs"
								>
									<Plus class="size-3.5" />
									{t.addOtherPetFull}
								</Button>
							</div>
						</div>
					{:else}
						<div class="space-y-2">
							{#each petItems as pet, petIndex (pet.id)}
								{@render petCard(pet, petIndex)}
							{/each}
						</div>
					{/if}
				</Accordion.Content>
			</Accordion.Item>
		</Accordion.Root>
	</section>
{/if}
