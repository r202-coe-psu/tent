<script lang="ts">
	import { Badge } from '$lib/components/ui/badge/index.js';
	import { Button, buttonVariants } from '$lib/components/ui/button/index.js';
	import * as Sheet from '$lib/components/ui/sheet/index.js';
	import Ambulance from '@lucide/svelte/icons/ambulance';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Plus from '@lucide/svelte/icons/plus';
	import { resolve } from '$app/paths';
	import { useQueryClient } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { authStore } from '$lib/stores/auth.svelte';
	import { canManageReferralType, referralTypesForRoles } from '../domain/referral.authorization';
	import type { ReferralInput, ReferralType } from '../domain/referral.schema';
	import type { ReferralSubmitIntent } from '../data/referral.repository';
	import { useCreateReferralBatch, useEvacueeReferrals } from '../application/queries';
	import CapacityReferralForm from './capacity-referral-form.svelte';
	import MedicalReferralForm from './medical-referral-form.svelte';
	import RedactionBanner from './redaction-banner.svelte';
	import ReferralConfirmDialog from './referral-confirm-dialog.svelte';
	import ResourceReferralForm from './resource-referral-form.svelte';
	import {
		formatReferralDate,
		getKindLabel,
		getStatusBadgeVariant,
		getStatusLabel,
		getUrgencyLabel,
		getUrgencyStyle,
		referralDetailPath
	} from './referral.ui-helpers';

	const {
		evacueeId,
		evacueeName,
		shelterCode
	}: { evacueeId: string; evacueeName: string; shelterCode: string | null } = $props();

	const referralsQuery = useEvacueeReferrals(() => evacueeId);
	const referrals = $derived(referralsQuery.data ?? []);

	const TYPE_OPTIONS: { type: ReferralType; label: string; hint: string; tone: string }[] = [
		{
			type: 'capacity',
			label: 'ย้ายศูนย์พักพิง',
			hint: 'โอนย้ายไปศูนย์พักพิงอื่น',
			tone: 'border-purple-500 bg-purple-50/50'
		},
		{
			type: 'resource',
			label: 'ขอสนับสนุนทรัพยากร',
			hint: 'ขอสิ่งของ ยา เครื่องอุปโภคบริโภค',
			tone: 'border-blue-500 bg-blue-50/50'
		},
		{
			type: 'medical-emergency',
			label: 'ส่งต่อทางการแพทย์',
			hint: 'ส่งไปโรงพยาบาลหรือคลินิก',
			tone: 'border-red-500 bg-red-50/50'
		}
	];

	const queryClient = useQueryClient();
	const batchMutation = useCreateReferralBatch(queryClient);

	// Same role rule as the /back-office/referrals/new route (D8, D16); the BFF enforces it too.
	const roles = $derived(authStore.user?.roles ?? []);
	const allowedTypes = $derived(
		TYPE_OPTIONS.filter((o) => canManageReferralType(roles, shelterCode, o.type))
	);
	const TYPE_GRID: Record<number, string> = {
		1: 'sm:grid-cols-1',
		2: 'sm:grid-cols-2',
		3: 'sm:grid-cols-3'
	};
	const canCreate = $derived(referralTypesForRoles(roles, shelterCode)?.length !== 0);

	let drawerOpen = $state(false);
	let selectedType = $state<ReferralType | null>(null);

	type PendingSend = { formData: ReferralInput; intent: ReferralSubmitIntent };
	let pendingSend = $state.raw<PendingSend | null>(null);
	let sendConfirmOpen = $state(false);

	function openDrawer() {
		selectedType = null;
		drawerOpen = true;
	}

	function handleSubmit(formData: ReferralInput, intent: ReferralSubmitIntent) {
		if (intent === 'send') {
			// Sending leaves draft, so confirm first (same as the create route).
			pendingSend = { formData, intent };
			sendConfirmOpen = true;
			return;
		}
		return submit(formData, intent);
	}

	async function submit(formData: ReferralInput, intent: ReferralSubmitIntent) {
		try {
			const result = await batchMutation.mutateAsync({
				template: formData,
				evacueeIds: [evacueeId],
				intent
			});
			if (result.failed.length > 0) {
				toast.error(result.failed[0]?.error ?? 'สร้างการส่งต่อไม่สำเร็จ');
				return;
			}
			toast.success(intent === 'send' ? 'ส่งข้อมูลสำเร็จ' : 'บันทึกร่างสำเร็จ');
			drawerOpen = false;
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการบันทึก');
		}
	}

	function confirmPendingSend() {
		const request = pendingSend;
		if (request) return submit(request.formData, request.intent);
	}
</script>

<section class="space-y-4" aria-label={`การส่งต่อของ ${evacueeName}`}>
	<div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
		<div class="space-y-1">
			<h3 class="text-lg font-bold text-foreground">การส่งต่อ</h3>
			<p class="text-sm text-muted-foreground">
				ส่งต่อเข้าพักศูนย์อื่น ส่งต่อทรัพยากร และส่งต่อทางการแพทย์ของคนนี้
			</p>
		</div>
		{#if canCreate}
			<Button onclick={openDrawer} class="min-h-11 gap-2 rounded-xl font-semibold">
				<Plus class="size-4" aria-hidden="true" />
				สร้างการส่งต่อ
			</Button>
		{/if}
	</div>

	{#if referralsQuery.isLoading}
		<p class="py-6 text-center text-sm text-muted-foreground">กำลังโหลดข้อมูล...</p>
	{:else if referralsQuery.isError}
		<div
			class="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
			role="alert"
		>
			โหลดรายการส่งต่อไม่สำเร็จ — ตรวจสอบการเชื่อมต่อแล้วลองใหม่
		</div>
	{:else if referrals.length === 0}
		<p
			class="rounded-xl border border-dashed border-border py-8 text-center text-sm text-muted-foreground"
		>
			ยังไม่มีการส่งต่อของ {evacueeName}
		</p>
	{:else}
		<ol class="space-y-3">
			{#each referrals as referral (referral._id)}
				<li>
					<a
						href={resolve(referralDetailPath(referral._id) as `/back-office/referrals/${string}`)}
						class="flex flex-col gap-2 rounded-xl border border-border bg-card px-4 py-3 shadow-2xs focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 focus-visible:outline-none sm:flex-row sm:items-center sm:justify-between"
					>
						<div class="min-w-0 space-y-1">
							<p class="text-xs text-muted-foreground tabular-nums">
								{formatReferralDate(referral.created_at)}
							</p>
							<div class="flex flex-wrap items-center gap-2">
								<span class="font-semibold text-foreground">
									{getKindLabel(referral.referral_type)}
								</span>
								{#if referral.urgency === 'urgent'}
									<Badge class={getUrgencyStyle(referral.urgency)}>
										{getUrgencyLabel(referral.urgency)}
									</Badge>
								{/if}
							</div>
							<p class="truncate text-sm text-muted-foreground">
								{referral.to_org?.name ?? referral.to_shelter_code ?? '-'}
							</p>
						</div>
						<Badge class={getStatusBadgeVariant(referral.status)}>
							{getStatusLabel(referral.status)}
						</Badge>
					</a>
				</li>
			{/each}
		</ol>
	{/if}
</section>

{#if canCreate}
	<Sheet.Root bind:open={drawerOpen}>
		<Sheet.Content side="right" class="w-full overflow-y-auto p-4 sm:max-w-2xl sm:p-6">
			<Sheet.Header class="p-0 pr-10">
				<Sheet.Title class="text-xl font-bold">สร้างการส่งต่อ</Sheet.Title>
				<Sheet.Description>เลือกประเภทก่อน ช่องจะเปลี่ยนตามประเภท</Sheet.Description>
			</Sheet.Header>

			<div class="space-y-5">
				<div
					role="group"
					aria-label="ประเภทการส่งต่อ"
					class="grid grid-cols-1 gap-3 {TYPE_GRID[allowedTypes.length]}"
				>
					{#each allowedTypes as option (option.type)}
						<button
							type="button"
							data-referral-type={option.type}
							aria-pressed={selectedType === option.type}
							onclick={() => (selectedType = option.type)}
							class="flex min-h-11 flex-col rounded-xl border-2 p-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:outline-none
								{selectedType === option.type ? option.tone : 'border-border/60 hover:border-border'}"
						>
							<span class="font-bold text-foreground">{option.label}</span>
							<span class="text-xs text-muted-foreground">{option.hint}</span>
						</button>
					{/each}
				</div>

				{#if selectedType === 'medical-emergency'}
					<RedactionBanner />
					<!-- D17: sending to a hospital goes through OneData M5; this form only records tracking. -->
					<div
						class="flex flex-col gap-3 rounded-xl border border-indigo-200 bg-indigo-50 p-4 sm:flex-row sm:items-center"
					>
						<Ambulance class="size-6 shrink-0 text-indigo-700" aria-hidden="true" />
						<p class="min-w-0 flex-1 text-sm font-semibold text-indigo-950">
							ส่งผู้ป่วยไปโรงพยาบาล ให้ใช้ OneData ระบบส่งต่อผู้ป่วย (M5)
						</p>
						<a
							href={resolve('/back-office/onedata/m5/new')}
							class={buttonVariants({ class: 'h-11 shrink-0 gap-2 font-semibold' })}
						>
							ไปที่ OneData (M5)
							<ArrowRight class="size-4" aria-hidden="true" />
						</a>
					</div>
				{/if}

				{#key selectedType}
					{#if selectedType === 'medical-emergency'}
						<MedicalReferralForm
							{evacueeId}
							onSubmit={handleSubmit}
							submitting={batchMutation.isPending}
						/>
					{:else if selectedType === 'capacity'}
						<CapacityReferralForm
							{evacueeId}
							onSubmit={handleSubmit}
							submitting={batchMutation.isPending}
						/>
					{:else if selectedType === 'resource'}
						<ResourceReferralForm
							{evacueeId}
							onSubmit={handleSubmit}
							submitting={batchMutation.isPending}
						/>
					{/if}
				{/key}
			</div>
		</Sheet.Content>
	</Sheet.Root>

	{#if pendingSend}
		<ReferralConfirmDialog
			bind:open={sendConfirmOpen}
			title="ยืนยันการสร้างและส่งข้อมูล"
			names={[evacueeName]}
			count={1}
			confirmLabel="สร้างและส่ง 1 รายการ"
			pending={batchMutation.isPending}
			onConfirm={confirmPendingSend}
		/>
	{/if}
{/if}
