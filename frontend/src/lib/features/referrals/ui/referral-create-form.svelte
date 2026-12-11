<script lang="ts">
	import * as Card from '$lib/components/ui/card/index.js';
	import { useQueryClient } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';

	import { type Referral, type ReferralInput } from '../domain/referral.schema';
	import type { ReferralBatchFailure, ReferralSubmitIntent } from '../data/referral.repository';
	import { useCreateReferralBatch } from '../application/queries';
	import type { Evacuee } from '$lib/features/people';
	import { formatEvacueeFullName, getEvacueeSelectionError } from './referral.ui-helpers';
	import RedactionBanner from './redaction-banner.svelte';
	import EvacueePickerTable from './evacuee-picker-table.svelte';
	import MedicalReferralForm from './medical-referral-form.svelte';
	import CapacityReferralForm from './capacity-referral-form.svelte';
	import ResourceReferralForm from './resource-referral-form.svelte';
	import ReferralConfirmDialog from './referral-confirm-dialog.svelte';
	import { referralTypesForRoles } from '../domain/referral.authorization';
	import { authStore } from '$lib/stores/auth.svelte';
	import { getShelterCode } from '$lib/db/shelter';
	import { buttonVariants } from '$lib/components/ui/button/index.js';
	import Ambulance from '@lucide/svelte/icons/ambulance';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import { resolve } from '$app/paths';

	let {
		onBatchDone
	}: {
		onBatchDone?: (result: { created: Referral[]; failed: ReferralBatchFailure[] }) => void;
	} = $props();

	const queryClient = useQueryClient();
	const batchMutation = useCreateReferralBatch(queryClient);

	type PendingSend = {
		formData: ReferralInput;
		intent: ReferralSubmitIntent;
		evacueeIds: string[];
		/** Names snapshotted with the ids, so the dialog never shows a bare id. */
		names: string[];
	};
	/** Set when a "ส่งข้อมูล" submit awaits confirmation; kept after close so the dialog stays mounted. */
	let pendingSend = $state.raw<PendingSend | null>(null);
	let sendConfirmOpen = $state(false);
	const pendingNames = $derived(pendingSend?.names ?? []);

	// The picker keeps the chosen evacuees, so names never need the whole shelter loaded (#555).
	let selected = $state.raw<Evacuee[]>([]);
	const selectedIds = $derived(selected.map((e) => e._id));
	let selectedType = $state<'medical-emergency' | 'capacity' | 'resource'>('medical-emergency');

	// Medical staff see medical-emergency only (D8, D16); the BFF enforces the same rule.
	const allowedTypes = $derived(
		referralTypesForRoles(authStore.user?.roles ?? [], getShelterCode())
	);
	const typeAllowed = (t: 'medical-emergency' | 'capacity' | 'resource') =>
		allowedTypes === null || allowedTypes.includes(t);

	let selectionAttempted = $state(false);

	const evacueeError = $derived(
		selectionAttempted ? getEvacueeSelectionError(selectedIds) : undefined
	);

	const formEvacueeId = $derived(selectedIds[0] ?? '');

	// Superforms skips onUpdate → handleSubmit when evacuee_id is empty (schema fails first),
	// so an empty selection never reaches handleSubmit. This runs on every submit attempt
	// (draft or send) in the capture phase, before superforms' listener on the <form>.
	function handleSubmitAttempt() {
		const error = getEvacueeSelectionError(selectedIds);
		if (!error) return;
		selectionAttempted = true;
		toast.error(error);
	}

	async function handleSubmit(formData: ReferralInput, intent: ReferralSubmitIntent) {
		const selectionError = getEvacueeSelectionError(selectedIds);
		if (selectionError) {
			selectionAttempted = true;
			toast.error(selectionError);
			return;
		}

		selectionAttempted = false;
		if (intent === 'send') {
			// Sending moves referrals out of draft, so confirm first. Snapshot the selection now.
			pendingSend = {
				formData,
				intent,
				evacueeIds: [...selectedIds],
				names: selected.map(formatEvacueeFullName)
			};
			sendConfirmOpen = true;
			return;
		}
		await submitBatch(formData, intent, [...selectedIds]);
	}

	function confirmPendingSend() {
		const request = pendingSend;
		if (!request) return;
		return submitBatch(request.formData, request.intent, request.evacueeIds);
	}

	async function submitBatch(
		formData: ReferralInput,
		intent: ReferralSubmitIntent,
		evacueeIds: string[]
	) {
		const actionLabel = intent === 'send' ? 'สร้างและส่ง' : 'บันทึกร่าง';
		const mutation = batchMutation.mutateAsync({
			template: formData,
			evacueeIds,
			intent
		});

		try {
			void toast.promise(mutation, {
				loading: `กำลัง${actionLabel} ${evacueeIds.length} คำขอ...`,
				success: (res) => {
					if (res.failed.length === 0) {
						return intent === 'send'
							? `ส่งคำขอสำเร็จ ${res.created.length} คำขอ`
							: `บันทึกร่างสำเร็จ ${res.created.length} คำขอ`;
					}
					if (res.created.length === 0) {
						return `สร้างไม่สำเร็จทั้ง ${res.failed.length} คำขอ`;
					}
					return `สำเร็จบางส่วน: สร้างได้ ${res.created.length} / ล้มเหลว ${res.failed.length}`;
				},
				error: (err) => (err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการบันทึก')
			});

			const result = await mutation;
			onBatchDone?.(result);
		} catch {
			// toast.promise already surfaced the error
		}
	}
</script>

<div class="space-y-6">
	{#if selectedType === 'medical-emergency'}
		<RedactionBanner />
	{/if}

	<Card.Root class="border border-border/80 shadow-md">
		<Card.Header class="rounded-t-xl bg-muted/40 pb-4">
			<Card.Title class="text-xl font-bold">สร้างคำขอส่งต่อ (New Referral Request)</Card.Title>
			<Card.Description
				>เลือกได้หลายคน ระบบจะสร้างคำขอแยกรายคนด้วยข้อมูลศูนย์ปลายทางเดียวกัน</Card.Description
			>
		</Card.Header>
		<Card.Content class="space-y-6 p-4 md:p-6">
			<div class="space-y-3">
				<span class="text-sm font-semibold text-foreground"
					>1. เลือกประเภทการส่งต่อ (Referral Type) <span class="text-red-600">*</span></span
				>
				<div class="grid grid-cols-1 gap-3 md:grid-cols-3">
					<button
						type="button"
						onclick={() => (selectedType = 'medical-emergency')}
						class="flex min-h-11 cursor-pointer flex-col justify-between rounded-xl border-2 p-4 text-left shadow-xs transition-all duration-200 hover:scale-[1.02] hover:shadow-md active:scale-[0.98]
						{selectedType === 'medical-emergency'
							? 'border-red-500 bg-red-50/50 dark:bg-red-950/20'
							: 'border-border/60 hover:border-border'}"
					>
						<div>
							<div class="flex items-center justify-between">
								<span class="font-bold text-red-600 dark:text-red-400">ส่งต่อทางการแพทย์</span>
								<span class="text-xs font-semibold uppercase opacity-60">Medical</span>
							</div>
							<p class="mt-1 text-xs text-muted-foreground">
								ส่งตัวผู้ป่วย/ผู้บาดเจ็บไปยังโรงพยาบาลหรือคลินิก (จำกัดสิทธิ์ข้อมูล FR-48)
							</p>
						</div>
					</button>

					{#if typeAllowed('capacity')}
						<button
							type="button"
							onclick={() => (selectedType = 'capacity')}
							class="flex min-h-11 cursor-pointer flex-col justify-between rounded-xl border-2 p-4 text-left shadow-xs transition-all duration-200 hover:scale-[1.02] hover:shadow-md active:scale-[0.98]
						{selectedType === 'capacity'
								? 'border-purple-500 bg-purple-50/50 dark:bg-purple-950/20'
								: 'border-border/60 hover:border-border'}"
						>
							<div>
								<div class="flex items-center justify-between">
									<span class="font-bold text-purple-600 dark:text-purple-400">ย้ายศูนย์พักพิง</span
									>
									<span class="text-xs font-semibold uppercase opacity-60">Capacity</span>
								</div>
								<p class="mt-1 text-xs text-muted-foreground">
									ขอย้ายผู้เข้าพักไปศูนย์พักพิงอื่น เช่น เมื่อศูนย์เดิมเต็ม
								</p>
							</div>
						</button>
					{/if}

					{#if typeAllowed('resource')}
						<button
							type="button"
							onclick={() => (selectedType = 'resource')}
							class="flex min-h-11 cursor-pointer flex-col justify-between rounded-xl border-2 p-4 text-left shadow-xs transition-all duration-200 hover:scale-[1.02] hover:shadow-md active:scale-[0.98]
						{selectedType === 'resource'
								? 'border-blue-500 bg-blue-50/50 dark:bg-blue-950/20'
								: 'border-border/60 hover:border-border'}"
						>
							<div>
								<div class="flex items-center justify-between">
									<span class="font-bold text-blue-600 dark:text-blue-400">ขอสนับสนุนทรัพยากร</span>
									<span class="text-xs font-semibold uppercase opacity-60">Resource</span>
								</div>
								<p class="mt-1 text-xs text-muted-foreground">
									ขอสนับสนุนสิ่งของ ยา เครื่องอุปโภคบริโภค จากองค์กรภายนอก
								</p>
							</div>
						</button>
					{/if}
				</div>
			</div>

			{#if selectedType === 'medical-emergency'}
				<!-- D17: sending to a hospital goes through OneData M5; this form only records tracking. -->
				<div
					class="flex flex-col gap-3 rounded-xl border border-indigo-200 bg-indigo-50 p-4 sm:flex-row sm:items-center"
				>
					<Ambulance class="h-6 w-6 shrink-0 text-indigo-700" aria-hidden="true" />
					<div class="min-w-0 flex-1 space-y-1">
						<p class="text-sm font-semibold text-indigo-950">
							ส่งผู้ป่วยไปโรงพยาบาลให้ใช้ OneData ระบบส่งต่อผู้ป่วย (M5)
						</p>
						<p class="text-sm text-indigo-900">
							กระทรวงสาธารณสุขจะพิจารณา และโรงพยาบาลปลายทางจะรับเรื่องผ่านระบบนั้น
							แบบฟอร์มนี้ใช้บันทึกเพื่อติดตามภายในศูนย์เท่านั้น
							ไม่ส่งข้อมูลไปยังโรงพยาบาลหรือกระทรวงสาธารณสุข ใช้เฉพาะเมื่อส่งผ่าน OneData ไม่ได้
							และต้องประสานกับโรงพยาบาลเอง
						</p>
					</div>
					<a
						href={resolve('/back-office/onedata/m5/new')}
						class={buttonVariants({ class: 'h-11 shrink-0 gap-2 font-semibold' })}
					>
						ไปที่ OneData (M5)
						<ArrowRight class="h-4 w-4" aria-hidden="true" />
					</a>
				</div>
			{/if}

			<hr class="border-border/60" />

			<EvacueePickerTable bind:selected error={evacueeError} />

			<hr class="border-border/60" />

			<div class="contents" onsubmitcapture={handleSubmitAttempt}>
				{#key selectedType}
					{#if selectedType === 'medical-emergency'}
						<MedicalReferralForm
							evacueeId={formEvacueeId}
							onSubmit={handleSubmit}
							submitting={batchMutation.isPending}
						/>
					{:else if selectedType === 'capacity'}
						<CapacityReferralForm
							evacueeId={formEvacueeId}
							onSubmit={handleSubmit}
							submitting={batchMutation.isPending}
						/>
					{:else if selectedType === 'resource'}
						<ResourceReferralForm
							evacueeId={formEvacueeId}
							onSubmit={handleSubmit}
							submitting={batchMutation.isPending}
						/>
					{/if}
				{/key}
			</div>
		</Card.Content>
	</Card.Root>
	{#if pendingSend}
		<ReferralConfirmDialog
			bind:open={sendConfirmOpen}
			title="ยืนยันการสร้างและส่งคำขอ"
			names={pendingNames}
			count={pendingSend.evacueeIds.length}
			confirmLabel={`สร้างและส่ง ${pendingSend.evacueeIds.length} คำขอ`}
			pending={batchMutation.isPending}
			onConfirm={confirmPendingSend}
		/>
	{/if}
</div>
