<script lang="ts">
	import { shelterCodeLabel, useShelterNamesByCode } from '$lib/features/shelters';
	import { RadioGroup } from 'bits-ui';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Info from '@lucide/svelte/icons/info';
	import Plus from '@lucide/svelte/icons/plus';
	import { resolve } from '$app/paths';
	import { useQueryClient } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { isSystemAdmin } from '$lib/auth/roles';
	import { authStore } from '$lib/stores/auth.svelte';
	import { formatCompactDateTime } from '$lib/utils/date';
	import { canManageReferralType } from '../domain/referral.authorization';
	import type { ReferralInput, ReferralType } from '../domain/referral.schema';
	import type { ReferralSubmitIntent } from '../data/referral.repository';
	import { useCreateReferralBatch, useEvacueeReferrals } from '../application/queries';
	import CapacityReferralForm from './capacity-referral-form.svelte';
	import EvacueeDrawerShell from '$lib/components/evacuee-drawer-shell.svelte';
	import MedicalReferralForm from './medical-referral-form.svelte';
	import RedactionBanner from './redaction-banner.svelte';
	import ReferralConfirmDialog from './referral-confirm-dialog.svelte';
	import ResourceReferralForm from './resource-referral-form.svelte';
	import {
		DRAWER_BTN,
		DRAWER_BTN_PRIMARY,
		DRAWER_BTN_SECONDARY,
		PROFILE_KIND_LABEL,
		PROFILE_STATUS,
		PROFILE_URGENT_CHIP_STYLE,
		REFERRAL_TYPE_OPTIONS
	} from './referral.drawer-styles';
	import { referralDetailPath } from './referral.ui-helpers';

	const {
		evacueeId,
		evacueeName,
		shelterCode
	}: { evacueeId: string; evacueeName: string; shelterCode: string | null } = $props();

	const FORM_ID = 'evacuee-referral-form';
	const CHIP =
		'inline-flex items-center gap-1.5 rounded-full px-2.5 py-[3px] text-xs font-semibold whitespace-nowrap';

	const queryClient = useQueryClient();
	const batchMutation = useCreateReferralBatch(queryClient);

	// Same role rule as the /back-office/referrals/new route (D8, D16); the BFF enforces it too.
	// SA / manager get every type, medical staff only `medical-emergency`, anyone else none.
	const roles = $derived(authStore.user?.roles ?? []);
	// Fail closed: without a shelter the role helpers read "any shelter", which would let a user of
	// another shelter through when this panel is mounted outside the evacuee profile.
	const allowedTypes = $derived(
		shelterCode || isSystemAdmin(roles)
			? REFERRAL_TYPE_OPTIONS.filter((o) => canManageReferralType(roles, shelterCode, o.type))
			: []
	);
	const canCreate = $derived(allowedTypes.length > 0);

	// The list BFF refuses every other role (403), so only ask when this role may use referrals.
	const referralsQuery = useEvacueeReferrals(
		() => evacueeId,
		() => canCreate
	);
	const referrals = $derived(referralsQuery.data ?? []);

	let drawerOpen = $state(false);
	let selectedType = $state<ReferralType | null>(null);

	type PendingSend = { formData: ReferralInput; intent: ReferralSubmitIntent };
	let pendingSend = $state.raw<PendingSend | null>(null);
	let sendConfirmOpen = $state(false);

	function openDrawer() {
		// The design opens with the first type already picked.
		selectedType = allowedTypes[0]?.type ?? null;
		drawerOpen = true;
	}

	function handleSubmit(formData: ReferralInput, intent: ReferralSubmitIntent) {
		if (batchMutation.isPending) return;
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
	// CR-277 FR-15 (D-4): name the shelter a code points at, hard-deleted ones too (tombstone).
	const shelterNamesQuery = useShelterNamesByCode();
	const shelterLabel = (code: string | null | undefined) =>
		shelterCodeLabel(code, shelterNamesQuery.data);
</script>

{#snippet planeIcon()}
	<svg
		aria-hidden="true"
		width="18"
		height="18"
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		stroke-width="2"
		stroke-linecap="round"
		stroke-linejoin="round"
	>
		<path d="M5 12h14M13 6l6 6-6 6" />
		<path d="M3 5v14" />
	</svg>
{/snippet}

{#if canCreate}
	<section
		class="flex min-w-0 flex-col gap-4 rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-[0_1px_1px_rgba(15,23,42,0.04)]"
		aria-label={`การส่งต่อของ ${evacueeName}`}
	>
		<div class="flex flex-wrap items-center justify-between gap-3">
			<div class="flex min-w-0 items-center gap-2.5">
				<span
					class="flex size-9 flex-none items-center justify-center rounded-[10px] bg-[#E0F2FE] text-[#0369A1]"
				>
					{@render planeIcon()}
				</span>
				<div class="min-w-0">
					<h3 class="m-0 text-[17px] font-bold text-[#0F172A]">การส่งต่อ</h3>
					<span class="text-[13px] text-[#64748B]">
						ส่งต่อเข้าพักศูนย์อื่น ส่งต่อทรัพยากร และส่งต่อทางการแพทย์ของคนนี้
					</span>
				</div>
			</div>
			<button
				type="button"
				aria-haspopup="dialog"
				onclick={openDrawer}
				class="{DRAWER_BTN_SECONDARY} max-sm:hidden"
			>
				<Plus class="size-4" aria-hidden="true" />
				สร้างการส่งต่อ
			</button>
		</div>

		{#if referralsQuery.isLoading}
			<p class="py-6 text-center text-sm text-[#64748B]">กำลังโหลดข้อมูล...</p>
		{:else if referralsQuery.isError}
			<div
				class="rounded-[10px] border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#7F1D1D]"
				role="alert"
			>
				โหลดรายการส่งต่อไม่สำเร็จ — ตรวจสอบการเชื่อมต่อแล้วลองใหม่
			</div>
		{:else if referrals.length === 0}
			<p
				class="rounded-[10px] border border-dashed border-[#CBD5E1] py-8 text-center text-sm text-[#64748B]"
			>
				ยังไม่มีการส่งต่อของ {evacueeName}
			</p>
		{:else}
			<ol
				aria-label="ไทม์ไลน์การส่งต่อ เรียงจากล่าสุด"
				class="m-0 grid list-none grid-cols-2 gap-y-5 p-0 max-sm:flex max-sm:flex-col max-sm:gap-4"
			>
				{#each referrals as referral, index (referral._id)}
					{@const status = PROFILE_STATUS[referral.status]}
					{@const open = referral.status === 'draft' || referral.status === 'sent'}
					<li class="relative flex flex-col items-start gap-2.5 pr-4 max-sm:flex-row max-sm:pr-0">
						<!-- Two columns: only the left item has a neighbour to connect to on its row. -->
						{#if index % 2 === 0 && index < referrals.length - 1}
							<span
								aria-hidden="true"
								class="absolute top-[5px] right-0 left-[18px] h-0.5 rounded-[1px] bg-[#BFD4F2] max-sm:hidden"
							></span>
						{/if}
						<span
							aria-hidden="true"
							class="relative z-[1] size-3 flex-none rounded-full {open
								? 'bg-[#0369A1] shadow-[0_0_0_4px_#E0F2FE]'
								: 'border-2 border-[#94A3B8] bg-white'}"
						></span>
						<span class="flex min-w-0 flex-col gap-1">
							<span class="text-[13px] text-[#64748B] tabular-nums">
								{formatCompactDateTime(referral.created_at)}
							</span>
							<span class="flex flex-wrap items-center gap-2">
								<a
									href={resolve(
										referralDetailPath(referral._id) as `/back-office/referrals/${string}`
									)}
									class="text-[15px] font-semibold text-[#124481] hover:text-[#0B2647] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7]"
								>
									{PROFILE_KIND_LABEL[referral.referral_type]}
								</a>
								{#if referral.urgency === 'urgent'}
									<span class={CHIP} style={PROFILE_URGENT_CHIP_STYLE}>ด่วน</span>
								{/if}
							</span>
							<span class="text-[13px] text-[#64748B]">
								ไป {referral.to_org?.name ?? (shelterLabel(referral.to_shelter_code) || '-')}
							</span>
							<span class="{CHIP} mt-0.5 self-start" style={status.style}>{status.label}</span>
						</span>
					</li>
				{/each}
			</ol>
		{/if}

		<button
			type="button"
			aria-haspopup="dialog"
			onclick={openDrawer}
			class="flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] border border-[#CBD5E1] bg-white text-[15px] font-semibold text-[#0F172A] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#0284C7] sm:hidden"
		>
			<Plus class="size-4" aria-hidden="true" />
			สร้างการส่งต่อ
		</button>
	</section>

	<EvacueeDrawerShell
		bind:open={drawerOpen}
		title="สร้างการส่งต่อ"
		subtitle="เลือกประเภทก่อน ช่องจะเปลี่ยนตามประเภท"
		mobileSubtitle={evacueeName}
		iconClass="bg-[#E0F2FE] text-[#0369A1]"
		formId={FORM_ID}
		mobileAction={{ label: 'ส่ง', value: 'send' }}
		disabled={batchMutation.isPending}
		bodyClass="gap-4 p-4 pb-6 sm:gap-[18px] sm:p-5"
	>
		{#snippet icon()}
			{@render planeIcon()}
		{/snippet}

		<div
			class="flex items-center gap-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5"
		>
			<span
				class="flex size-8 flex-none items-center justify-center rounded-xl border border-[#BFD4F2] bg-[#E4F0FF] text-sm font-bold text-[#124481]"
			>
				{evacueeName.trim().charAt(0)}
			</span>
			<span class="flex min-w-0 flex-col">
				<span class="text-[13px] text-[#64748B]">ส่งต่อผู้พักพิง</span>
				<span class="font-semibold text-[#0F172A]">{evacueeName}</span>
			</span>
		</div>

		<section class="flex flex-col gap-2">
			<h3 class="m-0 text-sm font-bold text-[#0F172A]">
				ประเภทการส่งต่อ <span class="text-[#DC2626]" aria-hidden="true">*</span>
			</h3>
			<RadioGroup.Root
				aria-label="ประเภทการส่งต่อ"
				bind:value={() => selectedType ?? '', (v) => (selectedType = v as ReferralType)}
				class="grid grid-cols-1 gap-2 sm:grid-cols-3"
			>
				{#each allowedTypes as option (option.type)}
					{@const on = selectedType === option.type}
					<RadioGroup.Item
						value={option.type}
						data-referral-type={option.type}
						style={on
							? `border:2px solid ${option.color};background:${option.bg};color:${option.color}`
							: 'border:1px solid #E2E8F0;background:#FFFFFF;color:#334155;margin:1px'}
						class="flex min-h-14 cursor-pointer flex-col items-start gap-0.5 rounded-xl px-3 py-2.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7]"
					>
						<span class="text-[15px] font-bold">{option.label}</span>
						<span class="text-xs text-[#64748B]">{option.sub}</span>
					</RadioGroup.Item>
				{/each}
			</RadioGroup.Root>
		</section>

		{#if selectedType === 'medical-emergency'}
			<!-- D17: sending to a hospital goes through OneData M5; this form only records tracking. -->
			<div
				data-testid="medical-note"
				class="flex flex-col gap-2.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-sm text-[#7F1D1D]"
			>
				<div class="flex items-start gap-2">
					<Info class="mt-[3px] size-4 flex-none" aria-hidden="true" />
					<span>ส่งผู้ป่วยไปโรงพยาบาล ให้ใช้ OneData ระบบส่งต่อผู้ป่วย (M5)</span>
				</div>
				<RedactionBanner embedded />
				<a
					href={resolve('/back-office/onedata/m5/new')}
					class="{DRAWER_BTN} justify-center border border-[#B91C1C] bg-[#B91C1C] text-white sm:self-start"
				>
					ไปที่ OneData (M5)
					<ArrowRight class="size-4" aria-hidden="true" />
				</a>
			</div>
		{/if}

		{#key selectedType}
			{#if selectedType === 'medical-emergency'}
				<MedicalReferralForm
					variant="drawer"
					formId={FORM_ID}
					{evacueeId}
					onSubmit={handleSubmit}
					submitting={batchMutation.isPending}
				/>
			{:else if selectedType === 'capacity'}
				<CapacityReferralForm
					variant="drawer"
					formId={FORM_ID}
					{evacueeId}
					onSubmit={handleSubmit}
					submitting={batchMutation.isPending}
				/>
			{:else if selectedType === 'resource'}
				<ResourceReferralForm
					variant="drawer"
					formId={FORM_ID}
					{evacueeId}
					onSubmit={handleSubmit}
					submitting={batchMutation.isPending}
				/>
			{/if}
		{/key}

		{#snippet bodyEnd()}
			<button
				type="submit"
				form={FORM_ID}
				value="draft"
				disabled={batchMutation.isPending}
				class="flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] border border-[#CBD5E1] bg-white text-[15px] font-semibold text-[#0F172A] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#0284C7] disabled:cursor-not-allowed disabled:opacity-50 sm:hidden"
			>
				{batchMutation.isPending ? 'กำลังบันทึก…' : 'บันทึกร่าง'}
			</button>
		{/snippet}
		{#snippet footer()}
			<button
				type="submit"
				form={FORM_ID}
				value="draft"
				disabled={batchMutation.isPending}
				class={DRAWER_BTN_SECONDARY}
			>
				{batchMutation.isPending ? 'กำลังบันทึก…' : 'บันทึกร่าง'}
			</button>
			<button
				type="submit"
				form={FORM_ID}
				value="send"
				disabled={batchMutation.isPending}
				class={DRAWER_BTN_PRIMARY}
			>
				{batchMutation.isPending ? 'กำลังบันทึก…' : 'สร้างและส่ง'}
			</button>
		{/snippet}
	</EvacueeDrawerShell>

	{#if pendingSend}
		<ReferralConfirmDialog
			bind:open={
				() => sendConfirmOpen,
				(value) => {
					sendConfirmOpen = value;
					// Cancel, Escape or a finished save: drop the held request.
					if (!value) pendingSend = null;
				}
			}
			title="ยืนยันการสร้างและส่งข้อมูล"
			names={[evacueeName]}
			count={1}
			confirmLabel="สร้างและส่ง 1 รายการ"
			pending={batchMutation.isPending}
			onConfirm={confirmPendingSend}
		/>
	{/if}
{/if}
