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
	import ReferralConfirmDialog from './referral-confirm-dialog.svelte';

	let {
		referralType,
		onBatchDone
	}: {
		/**
		 * Fixed by the create task (CR-274 §1): `hospital` → medical-emergency (tracking channel),
		 * `transfer` → capacity. The form has no type picker; the BFF still 403s a disallowed type.
		 */
		referralType: 'medical-emergency' | 'capacity';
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
				loading: `กำลัง${actionLabel} ${evacueeIds.length} รายการ...`,
				success: (res) => {
					if (res.failed.length === 0) {
						return intent === 'send'
							? `ส่งข้อมูลสำเร็จ ${res.created.length} รายการ`
							: `บันทึกร่างสำเร็จ ${res.created.length} รายการ`;
					}
					if (res.created.length === 0) {
						return `สร้างไม่สำเร็จทั้ง ${res.failed.length} รายการ`;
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
	{#if referralType === 'medical-emergency'}
		<RedactionBanner />
	{/if}

	<Card.Root class="border border-border/80 shadow-md">
		<Card.Header class="rounded-t-xl bg-muted/40 pb-4">
			<Card.Title class="text-xl font-bold">
				{referralType === 'medical-emergency'
					? 'บันทึกติดตามการส่งผู้ป่วยไปโรงพยาบาล'
					: 'ย้ายผู้เข้าพักไปศูนย์อื่น'}
			</Card.Title>
			<Card.Description
				>เลือกผู้เข้าพักได้หลายคน — ระบบจะสร้าง 1 ใบต่อคนด้วยข้อมูลปลายทางชุดเดียวกัน</Card.Description
			>
		</Card.Header>
		<Card.Content class="space-y-6 p-4 md:p-6">
			<EvacueePickerTable bind:selected error={evacueeError} />

			<hr class="border-border/60" />

			<div class="contents" onsubmitcapture={handleSubmitAttempt}>
				{#if referralType === 'medical-emergency'}
					<MedicalReferralForm
						evacueeId={formEvacueeId}
						onSubmit={handleSubmit}
						submitting={batchMutation.isPending}
					/>
				{:else}
					<CapacityReferralForm
						evacueeId={formEvacueeId}
						onSubmit={handleSubmit}
						submitting={batchMutation.isPending}
					/>
				{/if}
			</div>
		</Card.Content>
	</Card.Root>
	{#if pendingSend}
		<ReferralConfirmDialog
			bind:open={sendConfirmOpen}
			title="ยืนยันการสร้างและส่งข้อมูล"
			names={pendingNames}
			count={pendingSend.evacueeIds.length}
			confirmLabel={`สร้างและส่ง ${pendingSend.evacueeIds.length} รายการ`}
			pending={batchMutation.isPending}
			onConfirm={confirmPendingSend}
		/>
	{/if}
</div>
