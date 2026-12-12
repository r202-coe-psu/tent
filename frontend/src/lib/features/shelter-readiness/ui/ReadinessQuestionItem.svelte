<script lang="ts">
	import type { SuperForm } from 'sveltekit-superforms';
	import type { ReadinessItemStatus } from '../domain/readiness.types';
	import type { ReadinessAssessmentFormValues } from '../domain/readiness.form';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import * as ToggleGroup from '$lib/components/ui/toggle-group';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import CircleX from '@lucide/svelte/icons/circle-x';
	import MessageSquare from '@lucide/svelte/icons/message-square';
	import Trash2 from '@lucide/svelte/icons/trash-2';

	interface Props {
		form: SuperForm<ReadinessAssessmentFormValues>;
		/** Position of this question in the form's `items` array (shown 1-based). */
		itemIndex: number;
		readOnly?: boolean;
		/** Called after the assessor picks a status (e.g. to let the page react). */
		onChangeStatus?: (newStatus: ReadinessItemStatus) => void;
	}

	let { form, itemIndex, readOnly = false, onChangeStatus }: Props = $props();

	// The form instance is created once by the page and never swapped.
	// svelte-ignore state_referenced_locally
	const { form: formData } = form;

	// Derived per field: the store hands back the same (mutated) item object on every edit, so a
	// derived item object would never notify.
	const title = $derived($formData.items[itemIndex]?.title ?? '');
	const description = $derived($formData.items[itemIndex]?.description);
	const importance = $derived($formData.items[itemIndex]?.importance ?? 'optional');
	const status = $derived($formData.items[itemIndex]?.status ?? 'unassessed');
	const note = $derived($formData.items[itemIndex]?.note ?? '');

	const statusOptions: {
		value: Exclude<ReadinessItemStatus, 'unassessed'>;
		label: string;
		icon: typeof CircleCheck;
		activeClass: string;
	}[] = [
		{
			value: 'fully_ready',
			label: 'มีครบ',
			icon: CircleCheck,
			activeClass:
				'text-emerald-700 hover:bg-emerald-50/60 hover:text-emerald-800 data-[state=on]:border-emerald-400 data-[state=on]:bg-emerald-50 data-[state=on]:font-bold data-[state=on]:text-emerald-800'
		},
		{
			value: 'partial',
			label: 'มีบางส่วน',
			icon: CircleAlert,
			activeClass:
				'text-amber-700 hover:bg-amber-50/60 hover:text-amber-800 data-[state=on]:border-amber-400 data-[state=on]:bg-amber-50 data-[state=on]:font-bold data-[state=on]:text-amber-800'
		},
		{
			value: 'none',
			label: 'ไม่มี',
			icon: CircleX,
			activeClass:
				'text-rose-700 hover:bg-rose-50/60 hover:text-rose-800 data-[state=on]:border-rose-400 data-[state=on]:bg-rose-50 data-[state=on]:font-bold data-[state=on]:text-rose-800'
		}
	];

	/** The note box is open once the assessor asked for it, or whenever a note already exists. */
	let noteRequested = $state(false);
	const showNote = $derived(noteRequested || note !== '');

	function setStatus(newStatus: ReadinessItemStatus) {
		if (readOnly) return;
		$formData.items[itemIndex].status = newStatus;
		onChangeStatus?.(newStatus);
		if (newStatus === 'none' || newStatus === 'partial') {
			noteRequested = true;
		}
	}

	function setNote(note: string) {
		if (readOnly) return;
		$formData.items[itemIndex].note = note;
	}

	function handleRemoveNote() {
		setNote('');
		noteRequested = false;
	}

	const importanceConfig = $derived.by(() => {
		switch (importance) {
			case 'mandatory':
				return {
					label: 'จำเป็นต้องมี',
					badgeClass: 'bg-rose-50 text-rose-800 border-rose-200'
				};
			case 'recommended':
				return {
					label: 'สมควรจัดให้มี',
					badgeClass: 'bg-amber-50 text-amber-800 border-amber-200'
				};
			case 'optional':
				return {
					label: 'จัดให้มีหรือไม่มีก็ได้',
					badgeClass: 'bg-slate-100 text-slate-700 border-slate-200'
				};
		}
	});
</script>

<div
	class="rounded-xl border border-slate-200/90 bg-white p-4 shadow-2xs transition-colors hover:border-slate-300"
>
	<div class="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
		<!-- Question Content -->
		<div class="flex-1 space-y-1">
			<div class="flex flex-wrap items-center gap-2">
				<span
					class="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 text-2xs font-bold text-slate-700 tabular-nums"
				>
					{itemIndex + 1}
				</span>
				<span
					class="inline-flex items-center rounded-md border px-2 py-0.5 text-2xs font-bold {importanceConfig.badgeClass}"
				>
					{importanceConfig.label}
				</span>
				<h4 class="text-sm leading-snug font-semibold text-slate-900">
					{title}
				</h4>
			</div>

			{#if description}
				<p class="pl-7 text-xs text-slate-500">
					{description}
				</p>
			{/if}
		</div>

		<!-- Status Selection Control -->
		<div class="flex shrink-0 items-center gap-1.5 self-start pt-1 md:pt-0">
			<ToggleGroup.Root
				type="single"
				variant="outline"
				size="sm"
				spacing={1}
				disabled={readOnly}
				aria-label="สถานะ: {title}"
				bind:value={
					() => (status === 'unassessed' ? '' : status),
					// Clicking the active option would clear it; a status can only be changed, not unset.
					(v) => v && setStatus(v as ReadinessItemStatus)
				}
			>
				{#each statusOptions as opt (opt.value)}
					<ToggleGroup.Item
						value={opt.value}
						class="h-auto rounded-lg border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold {opt.activeClass}"
					>
						<opt.icon class="size-3.5" aria-hidden="true" />
						{opt.label}
					</ToggleGroup.Item>
				{/each}
			</ToggleGroup.Root>
		</div>
	</div>

	<!-- Note Section -->
	<div class="mt-3 pl-7">
		{#if readOnly}
			{#if note}
				<div
					class="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700"
				>
					<span class="font-semibold text-slate-800">หมายเหตุ:</span>
					{note}
				</div>
			{/if}
		{:else if showNote}
			<div class="flex items-center gap-1.5">
				<Input
					type="text"
					bind:value={() => note, setNote}
					aria-label="หมายเหตุ: {title}"
					placeholder="ระบุข้อสังเกต หรือสิ่งที่ต้องจัดหาเพิ่มเติม..."
					class="h-8 bg-slate-50/70 text-xs focus-visible:bg-white"
				/>
				<Button
					type="button"
					variant="outline"
					size="sm"
					onclick={handleRemoveNote}
					title="ลบหมายเหตุ"
					class="h-8 shrink-0 gap-1 border-slate-200 bg-slate-50 px-2.5 text-2xs font-medium text-rose-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
				>
					<Trash2 class="size-3.5" />
					<span>ลบ</span>
				</Button>
			</div>
		{:else}
			<Button
				type="button"
				variant="outline"
				onclick={() => (noteRequested = true)}
				class="h-auto w-full cursor-pointer justify-start gap-1.5 rounded-lg border-dashed border-slate-200/90 bg-slate-50/40 px-3 py-1.5 text-left text-2xs font-medium text-slate-400 transition-all hover:border-primary/30 hover:bg-primary/5 hover:text-primary"
			>
				<MessageSquare class="size-3.5 shrink-0" />
				<span>+ เพิ่มหมายเหตุสำหรับข้อนี้...</span>
			</Button>
		{/if}
	</div>
</div>
