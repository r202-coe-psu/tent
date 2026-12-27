<script lang="ts">
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import CheckCircle from '@lucide/svelte/icons/check-circle';
	import { RadioGroup } from 'bits-ui';
	import {
		composeCheckoutReason,
		resolveStatusChangeAction,
		type CheckoutReasonChoice,
		type Evacuee,
		type StayStatus
	} from '$lib/features/people';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { EVACUEE_PROFILE_MODALS_I18N } from '../_constants/evacuee-profile-modals.i18n';
	import { EVACUEE_PROFILE_I18N } from '../_constants/evacuee-profile.i18n';
	import { Label } from '$lib/components/ui/label';
	import { Textarea } from '$lib/components/ui/textarea';
	import EvacueeEditModalShell from './evacuee-edit-modal-shell.svelte';
	import CheckoutReasonPresets from '../checkout-reason-presets.svelte';
	import { CHECKOUT_REASON_I18N } from '../_constants/checkout-reason.i18n';

	interface StatusConfig {
		label: string;
		colorClass: string;
		dotClass: string;
	}

	/**
	 * Picker targets for everyone: the normal forward statuses only — transferred / terminal
	 * statuses and the intake statuses are excluded.
	 */
	const MANUAL_STATUS_OPTIONS: readonly StayStatus[] = [
		'pre_registered',
		'reserved',
		'arriving',
		'active',
		'room_confirmed',
		'temporary_leave',
		'checked_out'
	];

	/**
	 * Manual override picker (`canRevert`, shelter manager / system admin, CR-262 A1): every stay
	 * status, whatever the current one is. Targets with no normal action resolve to `revert_status`.
	 */
	const OVERRIDE_STATUS_OPTIONS: readonly StayStatus[] = [
		'pre_registered',
		'reserved',
		'kiosk_registered',
		'arriving',
		'active',
		'room_confirmed',
		'temporary_leave',
		'transferred',
		'checked_out',
		'deceased',
		'cancelled'
	];

	let {
		show,
		evacuee,
		statusConfig,
		canRevert = false,
		onClose,
		onUpdateStatus
	}: {
		show: boolean;
		evacuee: Evacuee;
		statusConfig: Partial<Record<StayStatus, StatusConfig>>;
		/** Allow manual override (`revert_status`) targets — shelter_manager / system_admin only. */
		canRevert?: boolean;
		onClose: () => void;
		onUpdateStatus: (status: StayStatus, reason?: string) => Promise<void>;
	} = $props();

	const t = $derived(getTranslation(EVACUEE_PROFILE_MODALS_I18N, langState.current).status);
	const shellT = $derived(getTranslation(EVACUEE_PROFILE_I18N, langState.current).editShell);

	// Pending choice + reason reset when this instance mounts (parent remounts on
	// open / evacuee id change via `{#key}`).
	let pendingStatus = $state<StayStatus>(untrack(() => evacuee.current_stay.status));
	let reason = $state('');
	let reasonError = $state<string | null>(null);
	let checkoutChoice = $state<CheckoutReasonChoice | null>(null);
	let checkoutDetail = $state('');
	let checkoutError = $state<string | null>(null);
	let saving = $state(false);

	const selectableOptions = $derived(
		(canRevert ? OVERRIDE_STATUS_OPTIONS : MANUAL_STATUS_OPTIONS).flatMap((statusKey) => {
			const action = resolveStatusChangeAction(evacuee.current_stay.status, statusKey);
			const reachable =
				statusKey === evacuee.current_stay.status ||
				(action !== null && (action !== 'revert_status' || canRevert));
			const cfg = statusConfig[statusKey];
			if (!reachable || !cfg) return [];
			return [[statusKey, cfg] as const];
		})
	);

	function requiresReason(status: StayStatus): boolean {
		return (
			status === 'temporary_leave' ||
			status === 'checked_out' ||
			resolveStatusChangeAction(evacuee.current_stay.status, status) === 'revert_status'
		);
	}

	const needsReason = $derived(requiresReason(pendingStatus));
	const isRevert = $derived(
		resolveStatusChangeAction(evacuee.current_stay.status, pendingStatus) === 'revert_status'
	);

	/** A normal checkout (not a manager override) picks a preset reason (#1493). */
	const isCheckout = $derived(pendingStatus === 'checked_out' && !isRevert);

	const confirmDisabled = $derived(saving || pendingStatus === evacuee.current_stay.status);

	function selectStatus(statusKey: StayStatus) {
		if (saving) return;
		pendingStatus = statusKey;
		checkoutError = null;
		if (!requiresReason(statusKey)) {
			reason = '';
			reasonError = null;
		}
	}

	async function handleConfirm() {
		if (confirmDisabled) return;
		if (isCheckout) {
			const composed = composeCheckoutReason(checkoutChoice, checkoutDetail);
			if (!composed.ok) {
				const msg = getTranslation(CHECKOUT_REASON_I18N, langState.current);
				checkoutError =
					composed.error === 'choice_required' ? msg.choiceRequired : msg.detailRequired;
				return;
			}
			saving = true;
			try {
				await onUpdateStatus(pendingStatus, composed.reason);
			} finally {
				saving = false;
			}
			return;
		}
		if (needsReason && !reason.trim()) {
			reasonError = isRevert ? t.revertReasonRequired : t.leaveReasonRequired;
			toast.error(reasonError);
			return;
		}
		saving = true;
		try {
			await onUpdateStatus(pendingStatus, needsReason ? reason.trim() : undefined);
		} finally {
			saving = false;
		}
	}
</script>

<EvacueeEditModalShell
	{show}
	title={t.title}
	description={shellT.desc.status}
	tone="sky"
	cancelLabel={t.cancel}
	submitLabel={t.confirm}
	savingLabel={t.saving}
	titleId="status-modal-title"
	{saving}
	{onClose}
	onSubmit={handleConfirm}
	submitDisabled={confirmDisabled}
>
	<div class="flex flex-col gap-4">
		<!-- bits-ui RadioGroup: roving tabindex + arrow-key selection -->
		<RadioGroup.Root
			value={pendingStatus}
			onValueChange={(value) => selectStatus(value as StayStatus)}
			disabled={saving}
			aria-label={t.groupAria}
			class="grid gap-2 md:grid-cols-2"
		>
			{#each selectableOptions as [statusKey, cfg] (statusKey)}
				<RadioGroup.Item
					value={statusKey}
					class="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-[10px] border px-3 py-2.5 text-left text-base font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 {pendingStatus ===
					statusKey
						? 'border-[#0369A1] bg-[#F0F9FF] text-[#0369A1]'
						: 'border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-[#F8FAFC]'}"
				>
					<span class="flex min-w-0 items-center gap-2">
						<span class="size-2 shrink-0 rounded-full {cfg.dotClass}"></span>
						<span>{cfg.label}</span>
					</span>
					{#if pendingStatus === statusKey}
						<CheckCircle class="size-5 shrink-0" />
					{/if}
				</RadioGroup.Item>
			{/each}
		</RadioGroup.Root>

		{#if isCheckout}
			<CheckoutReasonPresets
				bind:choice={checkoutChoice}
				bind:detail={checkoutDetail}
				error={checkoutError}
				idPrefix="evacuee-status-checkout"
				disabled={saving}
				onchange={() => (checkoutError = null)}
			/>
		{:else if needsReason}
			<div>
				<Label for="evacuee-status-reason" class="mb-1.5 block">
					{t.reason} <span class="text-[#DC2626]" aria-hidden="true">*</span>
				</Label>
				<Textarea
					id="evacuee-status-reason"
					bind:value={reason}
					disabled={saving}
					rows={3}
					aria-required="true"
					aria-invalid={reasonError ? 'true' : undefined}
					aria-describedby={reasonError ? 'evacuee-status-reason-error' : undefined}
					oninput={() => (reasonError = null)}
					placeholder={isRevert ? t.revertReasonPlaceholder : t.reasonPlaceholder}
					class="resize-y"
				/>
				{#if reasonError}
					<p id="evacuee-status-reason-error" class="mt-1.5 text-sm text-[#DC2626]">
						{reasonError}
					</p>
				{/if}
			</div>
		{/if}
	</div>
</EvacueeEditModalShell>
