<script lang="ts">
	import { untrack } from 'svelte';
	import { Label } from '$lib/components/ui/label/index.js';
	import { Textarea } from '$lib/components/ui/textarea/index.js';
	import type { HouseholdAsset } from '../../domain/people';
	import HouseholdPhoto from './household-photo.svelte';
	import HouseholdSaveDialog from './household-save-dialog.svelte';
	import { FIELD_LABEL, TEXTAREA } from './household-profile-display';

	let {
		assets,
		busy,
		error,
		onClose,
		onSave
	}: {
		assets: HouseholdAsset | null;
		busy: boolean;
		error: string;
		onClose: () => void;
		onSave: (assets: HouseholdAsset | null) => void;
	} = $props();

	let description = $state(untrack(() => assets?.description ?? ''));

	function save() {
		const text = description.trim();
		// This window edits the text only: a stored photo outlives it.
		onSave(
			text || assets?.image_url ? { description: text, image_url: assets?.image_url ?? null } : null
		);
	}
</script>

<HouseholdSaveDialog
	title="แก้ไขทรัพย์สิน"
	description="ของมีค่าและสัมภาระที่ครอบครัวนำมาด้วย"
	titleId="household-assets-title"
	widthClass="max-w-[560px]"
	{busy}
	{error}
	{onClose}
	onSave={save}
>
	<div class="flex flex-col gap-1.5">
		<Label for="household-assets-text" class={FIELD_LABEL}>ของมีค่าและสัมภาระ</Label>
		<Textarea
			id="household-assets-text"
			rows={5}
			bind:value={description}
			disabled={busy}
			placeholder="เช่น กระเป๋าเดินทาง 2 ใบ อุปกรณ์การแพทย์ส่วนตัว"
			class="{TEXTAREA} min-h-36"
		/>
	</div>
	{#if assets?.image_url}
		<div class="flex items-center gap-3.5">
			<HouseholdPhoto
				imageUrl={assets.image_url}
				alt="รูปทรัพย์สินของครอบครัว"
				sizeClass="size-[72px]!"
			/>
			<p class="m-0 text-[15px] text-[#475569]">
				รูปที่บันทึกไว้จะยังอยู่ หน้าต่างนี้แก้ได้เฉพาะข้อความ
			</p>
		</div>
	{/if}
</HouseholdSaveDialog>
