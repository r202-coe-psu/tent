<script lang="ts">
	import type { ReadinessTier, ShelterReadinessAssessmentDoc } from '../domain/readiness.types';
	import { readinessTierLabel } from '../domain/readiness.utils';
	import * as Dialog from '$lib/components/ui/dialog';
	import { Button } from '$lib/components/ui/button';
	import { Label } from '$lib/components/ui/label';
	import * as Select from '$lib/components/ui/select/index.js';
	import * as RadioGroup from '$lib/components/ui/radio-group/index.js';
	import PlusCircle from '@lucide/svelte/icons/plus-circle';
	import CopyPlus from '@lucide/svelte/icons/copy-plus';
	import ShieldAlert from '@lucide/svelte/icons/shield-alert';
	import { formatThaiShortDate } from '$lib/utils/date';

	interface Props {
		open: boolean;
		latestAssessment?: ShelterReadinessAssessmentDoc | null;
		onStartNew: (tier: ReadinessTier) => void;
		onStartPrefilled: (latest: ShelterReadinessAssessmentDoc) => void;
		onCancel: () => void;
	}

	let {
		open = $bindable(false),
		latestAssessment = null,
		onStartNew,
		onStartPrefilled,
		onCancel
	}: Props = $props();

	const tierOptions: { value: ReadinessTier; label: string }[] = [
		{ value: 'community', label: 'ระดับชุมชน (10+ คน / บ้านพัก 1-2 ชั้น)' },
		{ value: 'local_admin', label: 'ระดับ อปท. (50–500 คน / วัด โรงเรียน มัสยิด)' },
		{ value: 'city', label: 'ระดับเมือง (5,000+ คน / มหาวิทยาลัย ศูนย์ประชุม)' }
	];

	// Writable deriveds: re-seeded each time the dialog opens (reading `open`), then the
	// RadioGroup / Select override them through `bind:value`.
	let startMode = $derived<'new' | 'prefill'>(open && latestAssessment ? 'prefill' : 'new');
	let selectedTier = $derived<ReadinessTier>(
		open ? (latestAssessment?.tier ?? 'local_admin') : 'local_admin'
	);

	function handleConfirm() {
		if (startMode === 'prefill' && latestAssessment) {
			onStartPrefilled(latestAssessment);
		} else {
			onStartNew(selectedTier);
		}
		open = false;
	}

	function formatDate(isoStr?: string): string {
		if (!isoStr) return '';
		return formatThaiShortDate(isoStr) || isoStr;
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="max-w-lg">
		<Dialog.Header>
			<div class="flex items-center gap-2 text-slate-800">
				<ShieldAlert class="size-5 text-primary" />
				<Dialog.Title class="text-base font-bold">เลือกรูปแบบการทำแบบประเมินความพร้อม</Dialog.Title>
			</div>
			<Dialog.Description class="pt-1 text-xs text-slate-500">
				เลือกวิธีเริ่มต้นการตรวจประเมินศูนย์พักพิงในรอบนี้
			</Dialog.Description>
		</Dialog.Header>

		<RadioGroup.Root bind:value={startMode} class="gap-4 py-3">
			<!-- Option 1: คัดลอกจากรอบล่าสุด (ถ้ามี) -->
			{#if latestAssessment}
				<label
					class="flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-all {startMode ===
					'prefill'
						? 'border-primary bg-primary/5 ring-2 ring-primary/30'
						: 'border-slate-200 bg-white hover:border-slate-300'}"
				>
					<RadioGroup.Item value="prefill" class="mt-1" />
					<div class="space-y-1">
						<div class="flex items-center gap-1.5 text-xs font-bold text-slate-900">
							<CopyPlus class="size-4 text-primary" />
							<span>คัดลอกจากรอบล่าสุดมาตั้งต้น (แนะนำ)</span>
						</div>
						<p class="text-2xs leading-relaxed text-slate-600">
							ดึงผลการตรวจรอบวันที่ <strong
								>{formatDate(latestAssessment.submitted_at ?? latestAssessment.created_at)}</strong
							>
							({readinessTierLabel(latestAssessment.tier)}) มาเป็นค่าเริ่มต้น
							เพื่อให้เดินตรวจปรับปรุงเฉพาะข้อที่มีการเปลี่ยนแปลงได้รวดเร็ว
						</p>
					</div>
				</label>
			{/if}

			<!-- Option 2: เริ่มต้นใหม่ฟอร์มว่าง -->
			<label
				class="flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-all {startMode ===
				'new'
					? 'border-primary bg-primary/5 ring-2 ring-primary/30'
					: 'border-slate-200 bg-white hover:border-slate-300'}"
			>
				<RadioGroup.Item value="new" class="mt-1" />
				<div class="flex-1 space-y-2">
					<div class="flex items-center gap-1.5 text-xs font-bold text-slate-900">
						<PlusCircle class="size-4 text-slate-700" />
						<span>เริ่มประเมินใหม่ทั้งหมด (ฟอร์มว่าง)</span>
					</div>
					<p class="text-2xs text-slate-600">
						สร้างแบบประเมินฉบับใหม่ที่ยังไม่มีการติ๊กเลือกข้อใด ๆ
					</p>

					<!-- Tier Selection (Active when new is chosen) -->
					{#if startMode === 'new'}
						<div class="space-y-1.5 border-t border-slate-200/80 pt-2">
							<Label class="text-2xs font-bold text-slate-700">
								เลือกระดับมาตรฐานของศูนย์พักพิง:
							</Label>
							<Select.Root type="single" bind:value={selectedTier}>
								<Select.Trigger class="w-full text-xs font-semibold text-slate-800">
									{tierOptions.find((o) => o.value === selectedTier)?.label}
								</Select.Trigger>
								<Select.Content>
									{#each tierOptions as opt (opt.value)}
										<Select.Item value={opt.value} label={opt.label}>{opt.label}</Select.Item>
									{/each}
								</Select.Content>
							</Select.Root>
						</div>
					{/if}
				</div>
			</label>
		</RadioGroup.Root>

		<Dialog.Footer class="gap-2 sm:gap-2">
			<Button variant="outline" size="sm" onclick={onCancel}>ยกเลิก</Button>
			<Button
				size="sm"
				class="bg-primary text-xs font-bold text-primary-foreground hover:bg-primary-dark"
				onclick={handleConfirm}
			>
				เริ่มต้นการประเมิน
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
