<script lang="ts">
	import Camera from '@lucide/svelte/icons/camera';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import { Checkbox } from '$lib/components/ui/checkbox/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import * as Select from '$lib/components/ui/select/index.js';
	import { Textarea } from '$lib/components/ui/textarea/index.js';
	import {
		PET_KIND_LABEL,
		isGroupDraft,
		isMissingCount,
		isMissingSpecies,
		type PetDraft
	} from './household-pets';
	import HouseholdPhoto from './household-photo.svelte';
	import { BUTTON, CONTROL, FIELD_LABEL, TEXTAREA } from './household-profile-display';

	let {
		pet = $bindable(),
		label,
		disabled,
		uploading,
		showErrors,
		onPickPhoto,
		onRemove
	}: {
		pet: PetDraft;
		label: string;
		disabled: boolean;
		uploading: boolean;
		showErrors: boolean;
		onPickPhoto: (file: File) => void;
		onRemove: () => void;
	} = $props();

	const field = (name: string) => `household-pet-${name}-${pet.id}`;
	const group = $derived(isGroupDraft(pet));
	const speciesError = $derived(showErrors && isMissingSpecies(pet));
	const countError = $derived(showErrors && isMissingCount(pet));

	function pickPhoto(event: Event & { currentTarget: HTMLInputElement }) {
		const file = event.currentTarget.files?.[0];
		event.currentTarget.value = '';
		if (file) onPickPhoto(file);
	}

	const PHOTO_BUTTON = `${BUTTON} px-2.5! text-[15px]!`;
	const ERROR = 'm-0 text-sm text-red-700';
</script>

<section class="@container rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
	<div class="mb-2.5 flex items-center justify-between gap-2.5">
		<h3 class="m-0 min-w-0 text-base font-bold text-[#0F172A] tabular-nums">
			{label}{pet.count && pet.count > 1 ? ' (บันทึกรวมกัน)' : ''}
		</h3>
		<button
			type="button"
			aria-label="ลบสัตว์เลี้ยง{label}"
			{disabled}
			class="{BUTTON} shrink-0 border-transparent text-red-700 enabled:hover:bg-red-50"
			onclick={onRemove}
		>
			<Trash2 class="size-[18px]" />
			ลบ
		</button>
	</div>
	{#if group}
		<p class="m-0 mb-3.5 text-[15px] text-[#475569]">
			รายการเก่านี้รวมหลายตัวไว้ด้วยกัน ถ้าต้องการแยกเป็นรายตัว
			ให้ลดจำนวนแล้วเพิ่มตัวที่แยกออกเป็นรายการใหม่
		</p>
	{/if}
	<div class="grid grid-cols-1 gap-x-4 gap-y-3.5 @min-[480px]:grid-cols-[120px_minmax(0,1fr)]">
		<div class="flex items-center gap-2.5 @min-[480px]:flex-col">
			{#if uploading}
				<span
					class="flex size-[104px] shrink-0 items-center justify-center rounded-xl border border-[#CBD5E1] bg-white"
				>
					<LoaderCircle class="size-6 animate-spin text-[#0A2647]" aria-hidden="true" />
					<span class="sr-only" role="status">กำลังอัปโหลดรูป</span>
				</span>
			{:else}
				<HouseholdPhoto
					imageUrl={pet.imageUrl}
					alt="รูปสัตว์เลี้ยง{label}"
					sizeClass="size-[104px]!"
				/>
			{/if}
			<div class="flex flex-col gap-1">
				<input
					id={field('photo')}
					type="file"
					accept="image/*"
					class="peer sr-only"
					{disabled}
					onchange={pickPhoto}
				/>
				<label
					for={field('photo')}
					class={[
						PHOTO_BUTTON,
						'border-[#CBD5E1] bg-white whitespace-nowrap text-[#0F172A] peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 hover:bg-slate-50',
						disabled && 'pointer-events-none opacity-45'
					]}
				>
					<Camera class="size-[18px]" aria-hidden="true" />
					{pet.imageUrl ? 'เปลี่ยนภาพ' : 'เลือกภาพ'}
				</label>
				{#if pet.imageUrl}
					<button
						type="button"
						{disabled}
						class="{PHOTO_BUTTON} border-transparent text-[#475569] enabled:hover:bg-slate-100"
						onclick={() => (pet.imageUrl = null)}
					>
						ลบรูป
					</button>
				{/if}
			</div>
		</div>

		<div class="flex min-w-0 flex-col gap-3.5">
			<div class="grid grid-cols-1 items-start gap-2.5 min-[641px]:grid-cols-2">
				<div class="flex min-w-0 flex-col gap-1.5">
					<span id={field('kind')} class={FIELD_LABEL}>ชนิดสัตว์เลี้ยง</span>
					<Select.Root type="single" bind:value={pet.species} {disabled}>
						<Select.Trigger class={CONTROL} aria-labelledby={field('kind')}>
							{PET_KIND_LABEL[pet.species]}
						</Select.Trigger>
						<Select.Content>
							{#each Object.entries(PET_KIND_LABEL) as [value, kind] (value)}
								<Select.Item {value} label={kind} />
							{/each}
						</Select.Content>
					</Select.Root>
				</div>
				{#if group}
					<div class="flex min-w-0 flex-col gap-1.5">
						<Label for={field('count')} class={FIELD_LABEL}>จำนวน (ตัว)</Label>
						<Input
							id={field('count')}
							type="number"
							min={1}
							step={1}
							bind:value={pet.count}
							{disabled}
							aria-invalid={countError || undefined}
							aria-describedby={countError ? field('count-error') : undefined}
							class={CONTROL}
						/>
						{#if countError}
							<p id={field('count-error')} class={ERROR}>กรุณาระบุจำนวนตั้งแต่ 1 ตัว</p>
						{/if}
					</div>
				{/if}
				{#if pet.species === 'other'}
					<div class="flex min-w-0 flex-col gap-1.5">
						<Label for={field('species')} class="{FIELD_LABEL} gap-1">
							ชนิดสัตว์ <span class="text-red-700">*</span>
						</Label>
						<Input
							id={field('species')}
							bind:value={pet.customSpecies}
							{disabled}
							placeholder="เช่น นกแก้ว กระต่าย"
							aria-required="true"
							aria-invalid={speciesError || undefined}
							aria-describedby={speciesError ? field('species-error') : undefined}
							class={CONTROL}
						/>
						{#if speciesError}
							<p id={field('species-error')} class={ERROR}>
								กรุณาระบุชนิดสัตว์สำหรับสัตว์เลี้ยงอื่นๆ
							</p>
						{/if}
					</div>
				{/if}
				<div class="flex min-w-0 flex-col gap-1.5">
					<Label for={field('name')} class={FIELD_LABEL}>ชื่อสัตว์เลี้ยง (ถ้ามี)</Label>
					<Input
						id={field('name')}
						bind:value={pet.name}
						{disabled}
						placeholder="เช่น ถุงเงิน เจ้าส้ม"
						class={CONTROL}
					/>
				</div>
			</div>
			<div class="flex min-w-0 flex-col gap-1.5">
				<Label for={field('details')} class={FIELD_LABEL}>รายละเอียด</Label>
				<Textarea
					id={field('details')}
					rows={2}
					bind:value={pet.details}
					{disabled}
					placeholder="เช่น โรคประจำตัว สายพันธุ์ อาหาร หรือยาที่ต้องกิน"
					class={TEXTAREA}
				/>
			</div>
			<div class="flex min-h-12 items-center gap-2.5 self-start">
				<Checkbox
					id={field('cage')}
					bind:checked={() => pet.hasCage ?? false, (checked) => (pet.hasCage = checked)}
					{disabled}
					class="size-6 rounded-md border-[#94A3B8]"
				/>
				<Label for={field('cage')} class="cursor-pointer py-3 text-base font-normal text-[#0F172A]">
					มีกรง สายจูง ตะกร้า
				</Label>
			</div>
		</div>
	</div>
</section>
