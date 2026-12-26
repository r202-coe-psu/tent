<script lang="ts">
	import TicketCardHeader from '../common/TicketCardHeader.svelte';
	import { toast } from 'svelte-sonner';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import Info from '@lucide/svelte/icons/info';
	import Clock from '@lucide/svelte/icons/clock';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import Loader from '@lucide/svelte/icons/loader';
	import { qtyGte } from '$lib/utils/qty';
	import { formatThaiTime } from '$lib/utils/date';
	import { validatePositiveQuantity } from '../model/ticket-quantity';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { itemAllergens, useItemMasters } from '$lib/features/catalog';
	import { useMasterData } from '$lib/features/master-data';
	import { useMedicalByEvacuee } from '$lib/features/people';
	import {
		resolveAuthenticatedAuthorContext,
		useDistributionLogs,
		useDispatchedLotExpiry,
		useRecordFoodDistribution,
		useTicketItemTotals
	} from '../../application/queries';
	import { canPerformFrontlineDistribution } from '../../application/food-supplies/auth';
	import {
		lotExpiryStatus,
		type RequisitionTicket,
		type TicketItem
	} from '../../domain/food-supplies';
	import {
		checkAllergenAdvisory,
		checkDuplicateMealAdvisory,
		checkMenuMatchAdvisory,
		formatAllergyCodes,
		formatMenuTags,
		getItemCapacitySummary,
		isIdentifiedRecipient,
		NO_MEAL_REPEAT,
		type FrontlineRecipientSelection
	} from '../model/frontline-handover';
	import { formatDistributionError } from '../model/distribution-error';
	import {
		HANDOVER_DEFAULT_QTY,
		isHandoverDraft,
		isOutsideNotesDraft,
		type DeskDrafts
	} from '../model/desk-draft';
	import { getMealPeriodLabel } from '../model/ticket-status';
	import RecipientSearchPicker from '../common/RecipientSearchPicker.svelte';
	import QtyStepper from '../common/QtyStepper.svelte';
	import MealEntitlementWarning from './MealEntitlementWarning.svelte';
	import InFlightTopUpDialog from './InFlightTopUpDialog.svelte';
	import HouseholdMealPickupPanel from './HouseholdMealPickupPanel.svelte';
	import TicketTotalsAlert from './TicketTotalsAlert.svelte';

	interface Props {
		ticket: RequisitionTicket;
		shelterCode?: string;
		/** FR-DFS-05 — the page asks before a mode switch drops typed input. */
		drafts?: DeskDrafts;
	}

	let { ticket, shelterCode, drafts }: Props = $props();

	const recordFoodMutation = useRecordFoodDistribution();

	// Authoritative session context — matches Slice 5.2 TicketActionPanel pattern.
	// Fails closed (canDistribute = false) if unauthenticated.
	const authContext = $derived.by(() => {
		try {
			return resolveAuthenticatedAuthorContext(shelterCode);
		} catch {
			return null;
		}
	});

	const canDistribute = $derived(
		authContext ? canPerformFrontlineDistribution(authContext) : false
	);

	// Item the user picked; the effective selection falls back to the first ticket item whenever
	// the pick is empty or no longer on the ticket (e.g. parent switches active ticket).
	let pickedItemId = $state('');
	let qtyInput = $state(HANDOVER_DEFAULT_QTY);
	let recipientSelection = $state<FrontlineRecipientSelection | null>(null);
	let notesInput = $state('');
	let warningModalOpen = $state(false);
	let localSubmitError = $state<string | null>(null);
	let topUpDialogOpen = $state(false);
	let picker = $state<ReturnType<typeof RecipientSearchPicker>>();

	// Notes the last handover recorded for the walk-in the picker keeps selected.
	let recordedOutsideNotes: string | undefined;

	// The outside recipient's notes live in the picker but reach the card through the selection.
	$effect(() =>
		drafts?.track(
			() =>
				isHandoverDraft({ qtyInput, notesInput }) ||
				(recipientSelection?.recipientType === 'outside' &&
					isOutsideNotesDraft(recipientSelection.notes, recordedOutsideNotes))
		)
	);

	function handleQtyBlur() {
		const raw = qtyInput.trim();
		if (!raw) return;
		validatePositiveQuantity(raw);
	}

	const selectedItemId = $derived(
		ticket.items.some((i) => i.item_id === pickedItemId)
			? pickedItemId
			: (ticket.items[0]?.item_id ?? '')
	);

	// Handed-out totals of the ticket (CR-281). A failed re-read keeps the old numbers, which may be
	// out of date, so they are neither shown nor used. Confirming also waits for a re-read under way:
	// right after a handout the old totals are still here and would let staff give out too much.
	const totalsQuery = useTicketItemTotals(
		() => ticket._id,
		() => shelterCode
	);
	const itemTotals = $derived(totalsQuery.isError ? undefined : totalsQuery.data);
	const totalsCurrent = $derived(itemTotals !== undefined && totalsQuery.fetchStatus === 'idle');
	const capacityOf = (item: TicketItem) =>
		itemTotals ? getItemCapacitySummary(item, itemTotals[item.item_id] ?? '0') : null;

	// Recipient-scoped cross-ticket logs for duplicate meal preflight
	const recipientLogsQuery = useDistributionLogs(
		() =>
			recipientSelection?.recipientId
				? { recipient_id: recipientSelection.recipientId }
				: undefined,
		() => shelterCode,
		() => Boolean(recipientSelection?.recipientId)
	);
	const recipientLogs = $derived(recipientLogsQuery.data ?? []);

	// Selected item and in-hand capacity
	const selectedItem = $derived(
		ticket.items.find((i) => i.item_id === selectedItemId) ?? ticket.items[0]
	);
	/** `null` = not known: still loading or failed, never "nothing handed out". */
	const capacitySummary = $derived(selectedItem ? capacityOf(selectedItem) : null);

	// Advisory duplicate preflight
	const duplicatePreflight = $derived(
		isIdentifiedRecipient(recipientSelection)
			? checkDuplicateMealAdvisory(recipientLogs, ticket.meal)
			: NO_MEAL_REPEAT
	);

	// Advisory menu matching (CR-159 §C FR-MRM-04): menu tags come from
	// the catalog item_master; an item the catalog does not know counts as a general menu.
	const itemMastersQuery = useItemMasters(() => shelterCode ?? null);
	const selectedMenu = $derived(
		itemMastersQuery.data?.find((item) => item._id === selectedItem?.item_id)
	);
	const menuPreflight = $derived(checkMenuMatchAdvisory(recipientSelection, selectedMenu));
	const menuMismatchLabel = $derived(
		menuPreflight.isMismatch ? formatMenuTags(menuPreflight.menuTags) : null
	);

	// Recipient allergy ↔ menu allergens (#607 FR-MRM-06..09): only evacuees carry a medical
	// record. Codes come from the `allergy` master — global-only (CR-187), so the query never
	// waits on a shelter context (a disabled query would stay pending and lock the desk).
	const evacueeId = $derived(
		recipientSelection?.recipientType === 'evacuee' ? recipientSelection.recipientId : ''
	);
	const medicalQuery = useMedicalByEvacuee(
		() => evacueeId,
		() => evacueeId !== ''
	);
	const allergyQuery = useMasterData(
		() => 'allergy',
		() => ({ scope: 'global' })
	);
	const allergyItems = $derived(allergyQuery.data?.items ?? []);
	const allergenPreflight = $derived(
		checkAllergenAdvisory(
			recipientSelection,
			medicalQuery.data?.allergies,
			selectedMenu ? itemAllergens(selectedMenu) : [],
			allergyItems
		)
	);
	const recipientAllergyLabel = $derived(
		formatAllergyCodes(allergenPreflight.recipientCodes, allergyItems)
	);
	const allergenConflictLabel = $derived(
		allergenPreflight.conflicts.length > 0
			? formatAllergyCodes(allergenPreflight.conflicts, allergyItems)
			: null
	);

	// Ready-meal safety clock (FR-MQW-06 B): expiry of the lot dispatched for this item.
	// Advisory — expired food may still go out; the workflow stamps `is_expired_warning`.
	const lotExpiryQuery = useDispatchedLotExpiry(
		() => ticket._id,
		() => selectedItemId,
		() => shelterCode
	);
	let now = $state(Date.now());
	$effect(() => {
		const timer = setInterval(() => (now = Date.now()), 30_000);
		return () => clearInterval(timer);
	});
	const expiryStatus = $derived(lotExpiryStatus(lotExpiryQuery.data, now));

	function formatClock(iso: string): string {
		return new Date(iso).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
	}

	function formatDuration(minutes: number): string {
		const hours = Math.floor(minutes / 60);
		const rest = minutes % 60;
		return hours > 0 ? `${hours} ชม. ${rest} นาที` : `${rest} นาที`;
	}

	// The duplicate-meal and menu-match preflights need their data before a confirm; without it
	// they read as "no warning" and the override dialog would be skipped. A failed load blocks the
	// confirm too (fail closed) until a retry succeeds.
	// The allergy check (#607 FR-MRM-10) needs the evacuee's medical record and the allergy master.
	const needsRecipientLogs = $derived(isIdentifiedRecipient(recipientSelection));
	const needsAllergyCheck = $derived(evacueeId !== '');
	const preflightLoading = $derived(
		itemMastersQuery.isPending ||
			(needsRecipientLogs && recipientLogsQuery.isPending) ||
			(needsAllergyCheck && (medicalQuery.isPending || allergyQuery.isPending))
	);
	const preflightError = $derived(
		itemMastersQuery.isError ||
			(needsRecipientLogs && recipientLogsQuery.isError) ||
			(needsAllergyCheck && (medicalQuery.isError || allergyQuery.isError))
	);
	const preflightRetrying = $derived(
		itemMastersQuery.isFetching ||
			(needsRecipientLogs && recipientLogsQuery.isFetching) ||
			(needsAllergyCheck && (medicalQuery.isFetching || allergyQuery.isFetching))
	);

	function retryPreflight() {
		if (itemMastersQuery.isError) void itemMastersQuery.refetch();
		if (needsRecipientLogs && recipientLogsQuery.isError) void recipientLogsQuery.refetch();
		if (needsAllergyCheck && medicalQuery.isError) void medicalQuery.refetch();
		if (needsAllergyCheck && allergyQuery.isError) void allergyQuery.refetch();
	}

	const TOTALS_NOT_CURRENT = 'ยังไม่ทราบยอดคงเหลือล่าสุด กรุณารอสักครู่แล้วกดยืนยันอีกครั้ง';

	const isQtyValid = $derived.by(() => {
		const res = validatePositiveQuantity(qtyInput);
		if (!res.isValid || !res.value) return false;
		return capacitySummary !== null && qtyGte(capacitySummary.inHandQty, res.value);
	});

	function handleSubmitClick(e: Event) {
		e.preventDefault();
		localSubmitError = null;

		if (!canDistribute) {
			localSubmitError =
				'คุณไม่มีสิทธิ์ในการแจกจ่ายอาหาร (ต้องการสิทธิ์เจ้าหน้าที่แจกจ่ายหรือผู้จัดการศูนย์)';
			return;
		}
		if (!recipientSelection) {
			localSubmitError = 'กรุณาระบุผู้รับอาหารก่อนทำรายการ';
			return;
		}
		if (!selectedItem) {
			localSubmitError = 'กรุณาเลือกรายการอาหาร';
			return;
		}
		if (!totalsCurrent) {
			localSubmitError = TOTALS_NOT_CURRENT;
			return;
		}
		if (!isQtyValid) {
			localSubmitError = 'จำนวนที่ระบุเกินยอดคงเหลือ';
			return;
		}
		if (preflightLoading || preflightError) return;

		// Duplicate meal, menu mismatch, allergen conflict or unlisted allergy: open the override modal (reason required)
		if (
			duplicatePreflight.isDuplicate ||
			menuPreflight.isMismatch ||
			allergenPreflight.conflicts.length > 0 ||
			allergenPreflight.recipientFreeText.length > 0
		) {
			warningModalOpen = true;
			return;
		}

		// Normal submit without duplicate
		executeHandover(false);
	}

	async function executeHandover(isOverride: boolean, overrideReason?: string) {
		if (!selectedItem || !recipientSelection) return;
		handleQtyBlur();
		const qtyRes = validatePositiveQuantity(qtyInput);
		if (!qtyRes.isValid || !qtyRes.value) {
			localSubmitError = qtyRes.error ?? 'จำนวนต้องเป็นจำนวนเต็มที่ถูกต้อง';
			return;
		}
		if (!totalsCurrent) {
			localSubmitError = TOTALS_NOT_CURRENT;
			return;
		}
		if (!isQtyValid) {
			localSubmitError = 'จำนวนที่ระบุเกินยอดคงเหลือ';
			return;
		}

		localSubmitError = null;
		try {
			await recordFoodMutation.mutateAsync({
				ticketId: ticket._id,
				input: {
					item_id: selectedItem.item_id,
					qty: qtyRes.value,
					recipient_type: recipientSelection.recipientType,
					recipient_id: recipientSelection.recipientId,
					household_id:
						recipientSelection.recipientType === 'evacuee'
							? recipientSelection.householdId
							: undefined,
					recipient_qr_override:
						recipientSelection.recipientType === 'evacuee'
							? recipientSelection.qrOverride
							: undefined,
					is_override: isOverride,
					override_reason: overrideReason,
					notes: notesInput.trim() || undefined,
					menu_check: selectedMenu
						? {
								recipient_tags:
									recipientSelection.recipientType === 'evacuee'
										? (recipientSelection.menuTags ?? [])
										: null,
								menu: selectedMenu
							}
						: undefined,
					allergen_check:
						recipientSelection.recipientType === 'evacuee'
							? {
									recipient_allergy_codes: allergenPreflight.recipientCodes,
									menu_allergen_codes: allergenPreflight.menuCodes,
									recipient_allergy_free_text: allergenPreflight.recipientFreeText
								}
							: undefined
				},
				shelterCode
			});

			toast.success(`บันทึกแจกอาหารสำเร็จ: ${selectedItem.item_name} จำนวน ${qtyRes.value} ชุด`);
			// Reset for the next person; a scanned recipient reopens the scanner.
			warningModalOpen = false;
			qtyInput = HANDOVER_DEFAULT_QTY;
			notesInput = '';
			recordedOutsideNotes =
				recipientSelection?.recipientType === 'outside' ? recipientSelection.notes : undefined;
			picker?.next();
		} catch (err) {
			localSubmitError = formatDistributionError(
				err,
				'ไม่สามารถบันทึกแจกอาหารได้ กรุณาลองใหม่อีกครั้ง'
			);
		}
	}

	// #1154: an evacuee with a household collects for its in-shelter members, one log each.
	const householdCollector = $derived(
		recipientSelection?.recipientType === 'evacuee' && recipientSelection.householdId
			? { collectorId: recipientSelection.recipientId, householdId: recipientSelection.householdId }
			: undefined
	);
	const householdMeal = $derived(householdCollector && selectedItem ? ticket.meal : undefined);

	function handleHouseholdDone() {
		picker?.next();
	}

	function handleOverrideConfirm(reason: string) {
		// Keep the dialog open, or the typed reason would be lost.
		if (!totalsCurrent) {
			toast.error(TOTALS_NOT_CURRENT);
			return;
		}
		warningModalOpen = false;
		executeHandover(true, reason);
	}
</script>

<div class="space-y-5 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs sm:p-6">
	<!-- Ticket & Meal Period Header -->
	<div
		class="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-start sm:justify-between"
	>
		<TicketCardHeader {ticket} />

		<!--
			Temporarily hidden: active-ticket amendment is awaiting workflow approval.
			Keep InFlightTopUpDialog and application/domain logic intact for later re-enablement.
		-->
	</div>

	<!-- Line Items & Live In-Hand Capacity Summary -->
	<fieldset class="space-y-2">
		<legend class="text-sm font-semibold text-slate-700">
			เลือกเมนูที่จะแจก <span class="text-red-500">*</span>
		</legend>
		<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
			{#each ticket.items as item (item.item_id)}
				{@const summary = capacityOf(item)}
				{@const isSelected = selectedItemId === item.item_id}
				<button
					type="button"
					onclick={() => (pickedItemId = item.item_id)}
					aria-pressed={isSelected}
					class="flex min-h-14 items-center justify-between rounded-xl border p-3 text-left transition-all focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:outline-none {isSelected
						? 'border-amber-400 bg-amber-50/40 ring-2 ring-amber-400/20'
						: 'border-slate-200 bg-white hover:border-slate-300'}"
				>
					<div class="min-w-0 flex-1">
						<p class="line-clamp-2 text-base font-bold break-words text-slate-900">
							{item.item_name}
						</p>
						<p class="text-xs text-slate-500">
							จัดสรร: <strong class="text-slate-700">{item.allocated_qty || '0'}</strong> | แจกแล้ว:
							<strong class="text-slate-700">{summary?.distributedQty ?? '–'}</strong>
						</p>
					</div>

					<div class="ml-3 shrink-0 text-right">
						{#if summary}
							<span
								class="inline-flex items-center rounded-lg px-2.5 py-1 text-sm font-bold tabular-nums {summary.isExhausted
									? 'bg-red-100 text-red-800'
									: 'bg-emerald-100 text-emerald-900'}"
							>
								{summary.isExhausted ? 'หมดแล้ว' : `เหลือ ${summary.inHandQty}`}
							</span>
						{:else if totalsQuery.isError}
							<span
								class="inline-flex items-center rounded-lg bg-red-50 px-2.5 py-1 text-sm font-semibold text-red-800"
							>
								ไม่ทราบยอด
							</span>
						{:else}
							<span class="inline-flex items-center gap-1.5 text-sm text-slate-500">
								<Loader class="size-4 animate-spin" aria-hidden="true" /> กำลังโหลดยอด
							</span>
						{/if}
					</div>
				</button>
			{/each}
		</div>
	</fieldset>

	{#if totalsQuery.isError}
		<TicketTotalsAlert
			retrying={totalsQuery.isFetching}
			onretry={() => void totalsQuery.refetch()}
		/>
	{/if}

	<!-- Ready-meal safety clock for the selected item (FR-MQW-06 B) -->
	{#if expiryStatus?.isExpired}
		<div
			class="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-900"
			role="alert"
		>
			<AlertTriangle class="mt-0.5 size-4 shrink-0 text-red-600" aria-hidden="true" />
			<div>
				<p class="font-bold">อาหารล็อตนี้เกินเวลาปลอดภัยแล้ว</p>
				<p class="mt-0.5 text-xs text-red-800">
					หมดอายุเมื่อ {formatClock(expiryStatus.expiry)} น. · แจกต่อได้ แต่ระบบจะบันทึกคำเตือนไว้ในรายการแจก
				</p>
			</div>
		</div>
	{:else if expiryStatus}
		<p
			class="flex items-center gap-2 text-sm {expiryStatus.minutesLeft < 60
				? 'font-semibold text-amber-800'
				: 'text-slate-600'}"
		>
			<Clock class="size-4 shrink-0" aria-hidden="true" />
			<span>
				ปลอดภัยอีก {formatDuration(expiryStatus.minutesLeft)} (ถึง {formatClock(
					expiryStatus.expiry
				)} น.)
			</span>
		</p>
	{/if}

	<!-- Recipient: scan first, then confirm -->
	<RecipientSearchPicker
		bind:this={picker}
		bind:value={recipientSelection}
		disabled={recordFoodMutation.isPending}
		allowStaff
		allowExpiredQrOverride
		{shelterCode}
	/>

	{#if householdCollector && householdMeal && selectedItem}
		<HouseholdMealPickupPanel
			ticketId={ticket._id}
			meal={householdMeal}
			item={selectedItem}
			menu={selectedMenu}
			inHandQty={totalsCurrent && capacitySummary ? capacitySummary.inHandQty : null}
			collectorId={householdCollector.collectorId}
			collectorQrOverride={recipientSelection?.recipientType === 'evacuee'
				? recipientSelection.qrOverride
				: undefined}
			householdId={householdCollector.householdId}
			bind:notes={notesInput}
			{shelterCode}
			{canDistribute}
			{now}
			ondone={handleHouseholdDone}
		/>
	{:else if recipientSelection}
		<!-- Recipient allergies (#607 FR-MRM-09) -->
		{#if recipientAllergyLabel}
			<div class="flex flex-wrap items-center gap-2 text-sm">
				<span class="rounded-full border border-red-300 bg-red-50 px-3 py-1 font-bold text-red-800">
					แพ้: {recipientAllergyLabel}
				</span>
			</div>
		{/if}

		<!-- Unlisted (free-text) allergies force an override on every menu (CR-191 FR-MRM-11) -->
		{#if allergenPreflight.recipientFreeText.length > 0}
			<div
				class="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-950"
				role="alert"
			>
				<AlertTriangle class="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden="true" />
				<div>
					<p class="font-bold">
						มีประวัติแพ้ (ไม่อยู่ในรายการ): {allergenPreflight.recipientFreeText.join(', ')}
					</p>
					<p class="mt-0.5 text-xs text-amber-800">ถ้ากดแจกต่อ ระบบจะขอเหตุผลก่อนบันทึก</p>
				</div>
			</div>
		{/if}

		<!-- Allergen conflict (#607 FR-MRM-08) -->
		{#if allergenConflictLabel}
			<div
				class="flex items-start gap-2.5 rounded-xl border border-red-300 bg-red-50 p-3.5 text-sm text-red-950"
				role="alert"
			>
				<AlertTriangle class="mt-0.5 size-4 shrink-0 text-red-600" aria-hidden="true" />
				<div>
					<p class="font-bold">
						{selectedItem?.item_name ?? 'เมนูนี้'} มี {allergenConflictLabel} — ผู้รับแพ้
					</p>
					<p class="mt-0.5 text-xs text-red-800">ถ้ากดแจกต่อ ระบบจะขอเหตุผลก่อนบันทึก</p>
				</div>
			</div>
		{:else if allergenPreflight.menuUnspecified}
			<p class="flex items-center gap-2 text-sm text-slate-600">
				<AlertCircle class="size-4 shrink-0" aria-hidden="true" />
				<span>เมนูนี้ไม่ระบุสารก่อแพ้ — ตรวจสอบกับครัวก่อนแจก</span>
			</p>
		{/if}

		<!-- Free-text menu allergens are not matched; show them so staff can compare by eye -->
		{#if (recipientAllergyLabel || allergenPreflight.recipientFreeText.length > 0) && allergenPreflight.menuFreeText.length > 0}
			<p class="flex items-center gap-2 text-sm text-slate-700">
				<Info class="size-4 shrink-0" aria-hidden="true" />
				<span>เมนูระบุ: {allergenPreflight.menuFreeText.join(', ')} — ระบบไม่ได้เทียบให้</span>
			</p>
		{/if}

		<!-- Advisory Duplicate Meal Warning Banner -->
		{#if duplicatePreflight.isDuplicate}
			<div
				class="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-950"
				role="alert"
			>
				<AlertTriangle class="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden="true" />
				<div>
					<p class="font-bold">
						รับมื้อนี้ไปแล้ว {duplicatePreflight.visits} ครั้ง รวม {duplicatePreflight.boxes} กล่อง
						{#if duplicatePreflight.lastDistributedAt}
							· ล่าสุด {formatThaiTime(duplicatePreflight.lastDistributedAt)}
						{/if}
					</p>
					<p class="mt-0.5 text-xs text-amber-800">
						มื้อ{ticket.meal ? getMealPeriodLabel(ticket.meal) : ''} วันนี้ · ถ้ากดแจกต่อ ระบบจะขอเหตุผลก่อนบันทึก
					</p>
				</div>
			</div>
		{/if}

		<!-- Advisory Menu Mismatch Banner -->
		{#if menuMismatchLabel}
			<div
				class="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-950"
				role="alert"
			>
				<AlertTriangle class="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden="true" />
				<div>
					<p class="font-bold">เมนูนี้ไม่ตรงกลุ่มผู้รับ</p>
					<p class="mt-0.5 text-xs text-amber-800">
						เมนูจัดไว้สำหรับกลุ่ม {menuMismatchLabel} · ถ้ากดแจกต่อ ระบบจะขอเหตุผลก่อนบันทึก
					</p>
				</div>
			</div>
		{/if}

		<!-- Preflight load failure: confirm stays blocked until the checks can run -->
		{#if preflightError}
			<div
				class="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-800"
				role="alert"
			>
				<AlertCircle class="mt-0.5 size-4 shrink-0 text-red-600" aria-hidden="true" />
				<div class="flex-1">
					<p class="font-bold">ตรวจเมนู ประวัติการรับอาหาร และการแพ้ไม่สำเร็จ</p>
					<p class="mt-0.5 text-xs">ยังบันทึกการแจกไม่ได้จนกว่าระบบจะตรวจได้ ลองใหม่อีกครั้ง</p>
				</div>
				<Button
					type="button"
					variant="outline"
					size="sm"
					onclick={retryPreflight}
					disabled={preflightRetrying}
				>
					{#if preflightRetrying}
						<Loader class="size-4 animate-spin" aria-hidden="true" />
					{/if}
					ลองใหม่
				</Button>
			</div>
		{/if}

		<div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
			<QtyStepper
				id="food-qty-input"
				label="จำนวนกล่อง"
				hint="แจกหลายกล่องให้คนเดียวได้"
				unit="ชุด"
				bind:value={qtyInput}
				max={capacitySummary?.inHandQty ?? null}
				disabled={recordFoodMutation.isPending || !capacitySummary || capacitySummary.isExhausted}
			/>

			<div class="space-y-1.5">
				<Label for="food-notes-input" class="text-sm font-semibold text-slate-700">
					หมายเหตุ (ไม่บังคับ)
				</Label>
				<Input
					id="food-notes-input"
					type="text"
					bind:value={notesInput}
					placeholder="เช่น รับแทนผู้ป่วยติดเตียง"
					class="h-12 text-sm"
					disabled={recordFoodMutation.isPending}
				/>
			</div>
		</div>

		<!-- Error Alert -->
		{#if localSubmitError}
			<div
				class="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
				role="alert"
			>
				<AlertCircle class="size-4 shrink-0 text-red-600" aria-hidden="true" />
				<span>{localSubmitError}</span>
			</div>
		{/if}

		<Button
			type="button"
			onclick={handleSubmitClick}
			disabled={recordFoodMutation.isPending ||
				!totalsCurrent ||
				!capacitySummary ||
				capacitySummary.isExhausted ||
				preflightLoading ||
				preflightError ||
				!isQtyValid ||
				!canDistribute}
			class="h-14 w-full rounded-xl bg-amber-600 text-base font-bold hover:bg-amber-700"
		>
			{#if recordFoodMutation.isPending}
				<Loader class="size-5 animate-spin" aria-hidden="true" />
				<span>กำลังบันทึก...</span>
			{:else}
				{#if itemTotals && !totalsCurrent}
					<Loader class="size-5 animate-spin" aria-hidden="true" />
				{:else}
					<CheckCircle2 class="size-5" aria-hidden="true" />
				{/if}
				<span>ยืนยันแจก {selectedItem?.item_name ?? ''} {qtyInput} ชุด</span>
			{/if}
		</Button>
		{#if !canDistribute}
			<p class="text-center text-sm text-slate-500">
				บัญชีนี้ไม่มีสิทธิ์บันทึกการแจกอาหาร (ต้องเป็นเจ้าหน้าที่แจกจ่ายหรือผู้จัดการศูนย์)
			</p>
		{/if}
	{/if}
</div>

<!-- Duplicate Meal / Menu Mismatch Override Warning Modal -->
{#if recipientSelection}
	<MealEntitlementWarning
		open={warningModalOpen}
		meal={ticket.meal}
		recipientLabel={recipientSelection.label}
		repeat={duplicatePreflight}
		{menuMismatchLabel}
		{allergenConflictLabel}
		allergyFreeTextLabel={allergenPreflight.recipientFreeText.join(', ')}
		menuName={selectedItem?.item_name}
		onconfirm={handleOverrideConfirm}
		oncancel={() => (warningModalOpen = false)}
	/>
{/if}

<!-- In-Flight Top-Up Dialog -->
<InFlightTopUpDialog {ticket} bind:open={topUpDialogOpen} {shelterCode} />
