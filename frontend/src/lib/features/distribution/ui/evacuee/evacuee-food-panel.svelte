<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import Check from '@lucide/svelte/icons/check';
	import Megaphone from '@lucide/svelte/icons/megaphone';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import Utensils from '@lucide/svelte/icons/utensils';
	import X from '@lucide/svelte/icons/x';
	import { canManageBanners } from '$lib/auth/roles';
	import PaginationControls from '$lib/components/pagination-controls.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import * as Select from '$lib/components/ui/select/index.js';
	import { Skeleton } from '$lib/components/ui/skeleton/index.js';
	import { getShelterCode } from '$lib/db/shelter';
	import { KioskBannerCallDialog, type CallBannerCandidate } from '$lib/features/kiosk-banners';
	import { useMealServiceReceipts, useMealServices } from '$lib/features/kitchen';
	import { useEvacueeNames } from '$lib/features/people';
	import { maskedMemberName } from '$lib/features/public-register';
	import { isInShelterStayStatus } from '$lib/features/shared';
	import { authStore } from '$lib/stores/auth.svelte';
	import { shelterStore } from '$lib/stores/shelter.svelte';
	import { useDistributionLogsByRecipient, useRequisitionTickets } from '../../application/queries';
	import { missedMealsToday } from '../../domain/food-supplies/missed-meals';
	import { historyRecipientNames } from '../model/distribution-history';
	import {
		foodHistoryRows,
		foodMealName,
		foodRangeDays,
		foodRowsInRange,
		formatFoodDay,
		formatFoodTime,
		type FoodRange
	} from '../model/evacuee-food-history';
	import { servedMealsOfDay } from '../model/meal-coverage-served';
	import { thaiToday } from '../model/meal-coverage-view';

	interface Props {
		/** The person whose meals are shown; names go on a kiosk screen masked, as in public search. */
		evacuee: {
			_id: string;
			first_name: string;
			last_name: string;
			current_stay?: { status?: string | null } | null;
		};
		/** Where a person's own record lives, for the link on who collected for them. */
		profileHref: (evacueeId: string) => string;
		/**
		 * Adds a date range (last 7 days at first) and numbered pages of ten, as the volunteer
		 * profile shows it (#1743). Off, the history is one list with "show more".
		 */
		dateFilter?: boolean;
	}

	let { evacuee, profileHref, dateFilter = false }: Props = $props();

	const PAGE_SIZE = 30;
	const FILTERED_PAGE_SIZE = 10;
	const RANGES: [FoodRange, string][] = [
		['today', 'วันนี้'],
		['7d', '7 วันล่าสุด'],
		['30d', '30 วันล่าสุด'],
		['all', 'ทั้งหมด'],
		['custom', 'กำหนดเอง']
	];

	// Fixed when the tab opens, like the meal coverage report: a day change needs a reopen.
	const now = new Date();
	const shelterCode = $derived(shelterStore.selectedShelterCode ?? getShelterCode());
	const canCall = $derived(canManageBanners(authStore.user?.roles ?? [], shelterCode));

	const logsQuery = useDistributionLogsByRecipient(
		() => evacuee._id,
		() => shelterCode
	);
	const ticketsQuery = useRequisitionTickets(undefined, () => shelterCode);
	const servicesQuery = useMealServices();
	const receiptsQuery = useMealServiceReceipts();

	// Counting is by `recipient_id` only: a meal collected for somebody else is theirs, not ours.
	const logs = $derived(
		(logsQuery.data?.items ?? []).filter((log) => log.recipient_id === evacuee._id)
	);
	const skippedCount = $derived(logsQuery.data?.skipped.length ?? 0);
	const kitchenReady = $derived(
		!servicesQuery.isLoading &&
			!servicesQuery.isError &&
			!receiptsQuery.isLoading &&
			!receiptsQuery.isError
	);
	// Without the kitchen data nothing is known to be served, so no banner rather than a wrong one.
	const missed = $derived(
		missedMealsToday({
			logs,
			servedMeals: servedMealsOfDay(
				thaiToday(now),
				servicesQuery.data ?? [],
				receiptsQuery.data ?? []
			),
			now
		})
	);
	// Only somebody still in the shelter can be called to the counter (FR-MCR-63).
	const staying = $derived(isInShelterStayStatus(evacuee.current_stay?.status));
	const showBanner = $derived(staying && !!logsQuery.data && kitchenReady && missed.show);

	const rows = $derived(foodHistoryRows({ logs, tickets: ticketsQuery.data ?? [] }));
	// The extra pages belong to one person: another evacuee starts from the first page again.
	let more = $state({ evacueeId: '', pages: 0 });
	const visibleCount = $derived(
		PAGE_SIZE + (more.evacueeId === evacuee._id ? more.pages * PAGE_SIZE : 0)
	);

	let range = $state<FoodRange>('7d');
	let custom = $state({ from: '', to: '' });
	let foodPage = $state(1);
	const rangeDays = $derived(foodRangeDays(range, thaiToday(now), custom));
	const inRange = $derived(foodRowsInRange(rows, rangeDays));
	/** The days a preset range covers; a custom range already shows its own two dates. */
	const rangeText = $derived.by(() => {
		if (range === 'custom' || !rangeDays.from) return null;
		const [from, to] = [rangeDays.from, rangeDays.to].map((day) =>
			formatFoodDay(`${day}T00:00:00+07:00`)
		);
		return from === to ? from : `${from} – ${to}`;
	});
	const voidedInRange = $derived(inRange.filter((row) => row.voided).length);
	// Clamped: a live update can take the last page's only row away.
	const currentPage = $derived(
		Math.min(foodPage, Math.max(1, Math.ceil(inRange.length / FILTERED_PAGE_SIZE)))
	);
	const firstShown = $derived((currentPage - 1) * FILTERED_PAGE_SIZE);

	const visibleRows = $derived(
		dateFilter
			? inRange.slice(firstShown, firstShown + FILTERED_PAGE_SIZE)
			: rows.slice(0, visibleCount)
	);
	/** The list carries on below the last row shown ("show more" extends it; pages do not). */
	const continuesBelow = $derived(!dateFilter && rows.length > visibleRows.length);

	function pickRange(value: string) {
		const days = rangeDays;
		range = value as FoodRange;
		// Start from the days on screen, so switching to a custom range does not jump.
		if (range === 'custom') custom = days;
		foodPage = 1;
	}

	const collectorIds = $derived([...new Set(rows.flatMap((r) => r.collectedById ?? []))]);
	const namesQuery = useEvacueeNames(
		() => collectorIds,
		() => shelterCode
	);
	const names = $derived(historyRecipientNames(namesQuery.data ?? []));

	const candidates = $derived<CallBannerCandidate[]>([
		{ id: evacuee._id, name: maskedMemberName(evacuee.first_name, evacuee.last_name) }
	]);
	// Mounted on the first click only, so the tab does not load kiosk groups and devices up front.
	// Each click starts a new session (keyed below) so a reopened dialog, or one opened for another
	// evacuee, never keeps the group, screen or meeting point of the last time.
	let callOpen = $state(false);
	let callSession = $state(0);
	let callFor = $state('');
	const callMounted = $derived(callSession > 0 && callFor === evacuee._id);

	function openCall() {
		callFor = evacuee._id;
		callSession += 1;
		callOpen = true;
	}
</script>

<div class="flex flex-col gap-5">
	{#if showBanner}
		<!-- Pixel values follow Tabs5.dc.html (desktop) and MobileAnnounce.dc.html (<=640px). -->
		<section
			role="alert"
			class="flex items-start gap-3.5 rounded-2xl border border-[#FCA5A5] bg-[#FEF2F2] px-[18px] py-4 max-[640px]:flex-wrap max-[640px]:gap-x-3 max-[640px]:gap-y-0 max-[640px]:rounded-xl max-[640px]:p-3.5"
		>
			<span
				class="flex size-10 flex-none items-center justify-center rounded-xl bg-[#DC2626] text-white max-[640px]:size-9 max-[640px]:rounded-[10px]"
			>
				<TriangleAlert class="size-5" aria-hidden="true" />
			</span>
			<div
				class="flex min-w-0 flex-1 flex-col gap-1 max-[640px]:flex-none max-[640px]:basis-[calc(100%-3rem)]"
			>
				<h3 class="m-0 text-lg font-bold text-[#991B1B] max-[640px]:text-base">
					ยังไม่ได้รับอาหารอย่างน้อย 2 มื้อในวันนี้
				</h3>
				<p class="m-0 text-base text-[#7F1D1D] max-[640px]:text-sm">
					{formatFoodDay(now.toISOString())} ยังไม่มีบันทึกรับอาหาร {missed.missed.length} มื้อ — {missed.missed
						.map(foodMealName)
						.join(' · ')}
				</p>
				<p class="m-0 text-sm text-[#B91C1C]">
					{#if missed.lastReceived}
						รับครั้งล่าสุด {formatFoodDay(missed.lastReceived.at)} · {formatFoodTime(
							missed.lastReceived.at
						)} ({foodMealName(missed.lastReceived.meal)})
					{:else}
						ยังไม่มีบันทึกรับอาหารของคนนี้ในศูนย์นี้
					{/if}
					{#if canCall}
						<span class="max-[640px]:hidden">
							· สร้างประกาศบนจอ kiosk เพื่อเรียกมาติดต่อที่จุดแจกอาหาร</span
						>
					{/if}
				</p>
			</div>
			{#if canCall}
				<Button
					variant="outline"
					class="h-11 flex-none gap-1.5 rounded-[10px] border-[#DC2626] bg-white px-4 text-sm font-semibold whitespace-nowrap text-[#B91C1C] hover:bg-[#FEF2F2] hover:text-[#B91C1C] max-[640px]:mt-2.5 max-[640px]:ml-12 max-[640px]:px-3"
					aria-haspopup="dialog"
					onclick={openCall}
				>
					<Megaphone class="size-4" aria-hidden="true" />
					สร้างประกาศ
				</Button>
			{/if}
		</section>
	{/if}

	{#if canCall && callMounted}
		{#key callSession}
			<KioskBannerCallDialog
				bind:open={callOpen}
				{shelterCode}
				{candidates}
				skipPeopleStep
				onconfirm={({ groupId, screen, prefill }) => {
					callOpen = false;
					// The name stays out of the URL: the prefill rides in history state.
					goto(
						resolve(
							`/back-office/kiosks/banners/new?group=${encodeURIComponent(groupId)}&screen=${screen}`
						),
						{ state: { bannerPrefill: prefill } }
					);
				}}
			/>
		{/key}
	{/if}

	<section
		class="flex min-w-0 flex-col gap-4 rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-[0_1px_1px_rgba(15,23,42,0.04)] max-[640px]:gap-3 max-[640px]:p-4"
	>
		<div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
			<div class="flex min-w-0 items-center gap-2.5">
				<span
					class="flex size-9 flex-none items-center justify-center rounded-[10px] bg-[#FEF3C7] text-[#B45309]"
				>
					<Utensils class="size-[18px]" aria-hidden="true" />
				</span>
				<h3 class="m-0 text-lg font-bold text-[#0F172A]">ประวัติการรับอาหาร</h3>
			</div>
			{#if logsQuery.data}
				<span class="text-sm text-[#64748B] tabular-nums">
					ทั้งหมด {rows.length} รายการ · ศูนย์ปัจจุบันเท่านั้น
				</span>
			{/if}
		</div>

		{#if staying && (servicesQuery.isError || receiptsQuery.isError)}
			<p
				class="m-0 rounded-[10px] border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
				role="status"
			>
				ตรวจสอบมื้อที่ขาดของวันนี้ไม่ได้ เพราะโหลดข้อมูลการให้บริการอาหารไม่สำเร็จ
			</p>
		{/if}

		{#if skippedCount > 0}
			<p
				class="m-0 rounded-[10px] border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
				role="status"
			>
				มีบันทึก {skippedCount} รายการที่อ่านไม่ได้ จำนวนมื้ออาจต่ำกว่าความจริง
			</p>
		{/if}

		{#if ticketsQuery.isError}
			<p
				class="m-0 rounded-[10px] border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
				role="status"
			>
				โหลดข้อมูลใบเบิกไม่สำเร็จ ชื่อรายการอาหารไม่แสดง และบางบันทึกอาจไม่อยู่ในรายการ
			</p>
		{/if}

		{#if logsQuery.isLoading || ticketsQuery.isLoading}
			<div class="flex flex-col gap-2" role="status" aria-label="กำลังโหลดประวัติการรับอาหาร">
				<Skeleton class="h-12 w-full" />
				<Skeleton class="h-12 w-full" />
				<Skeleton class="h-12 w-full" />
			</div>
		{:else if logsQuery.isError}
			<p
				class="m-0 rounded-[10px] border border-red-200 bg-red-50 px-4 py-6 text-center text-red-800"
				role="status"
			>
				โหลดประวัติการรับอาหารไม่สำเร็จ
			</p>
		{:else if rows.length === 0}
			<p
				class="m-0 rounded-[10px] border border-dashed border-[#CBD5E1] px-4 py-8 text-center text-[#475569]"
			>
				ยังไม่มีบันทึกการรับอาหารในศูนย์นี้
			</p>
		{:else}
			{#snippet receiver(collectedById: string | undefined)}
				{#if collectedById}
					<span class="inline-flex items-center gap-2 whitespace-nowrap">
						<span
							class="inline-flex items-center rounded-full border border-[#BAE6FD] bg-[#F0F9FF] px-2.5 py-[3px] text-xs font-semibold whitespace-nowrap text-[#0369A1]"
							>รับแทน</span
						>
						<!-- eslint-disable svelte/no-navigation-without-resolve -- the host resolves the href -->
						<a
							href={profileHref(collectedById)}
							class="text-base font-semibold text-[#124481] no-underline hover:text-[#0B2647] hover:underline max-[640px]:text-sm"
						>
							{names.get(collectedById) ?? collectedById}
						</a>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					</span>
				{:else}
					<span class="text-[#64748B]">รับเอง</span>
				{/if}
			{/snippet}
			{#if dateFilter}
				<div class="flex flex-wrap items-end justify-between gap-3">
					<div class="flex flex-wrap items-end gap-3 max-[640px]:w-full">
						<!-- Phone: every range one tap away; wider: a select -->
						<div
							class="flex flex-wrap items-center gap-2 min-[641px]:hidden"
							role="group"
							aria-labelledby="food-range-pills"
						>
							<span id="food-range-pills" class="text-sm font-semibold text-[#334155]">
								ช่วงวันที่
							</span>
							{#each RANGES as [key, label] (key)}
								<button
									type="button"
									aria-pressed={range === key}
									onclick={() => pickRange(key)}
									class="min-h-11 cursor-pointer rounded-full border px-3.5 text-sm font-semibold focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none {range ===
									key
										? 'border-[#0A2647] bg-[#0A2647] text-white'
										: 'border-[#CBD5E1] bg-white text-[#334155]'}"
								>
									{label}
								</button>
							{/each}
						</div>
						<div class="space-y-1.5 max-[640px]:hidden">
							<Label for="food-range">ช่วงวันที่</Label>
							<Select.Root type="single" value={range} onValueChange={pickRange}>
								<Select.Trigger id="food-range" class="min-h-11 w-52 bg-white">
									{RANGES.find(([key]) => key === range)?.[1] ?? ''}
								</Select.Trigger>
								<Select.Content>
									{#each RANGES as [key, label] (key)}
										<Select.Item value={key} {label}>{label}</Select.Item>
									{/each}
								</Select.Content>
							</Select.Root>
						</div>
						{#if range === 'custom'}
							<div class="flex items-center gap-1.5 max-[640px]:w-full">
								<Input
									type="date"
									aria-label="ตั้งแต่วันที่"
									class="min-h-11 min-w-0 flex-1 px-2"
									value={custom.from}
									onchange={(e) => {
										custom = { ...custom, from: e.currentTarget.value };
										foodPage = 1;
									}}
								/>
								<span class="text-[#64748B]" aria-hidden="true">–</span>
								<Input
									type="date"
									aria-label="ถึงวันที่"
									class="min-h-11 min-w-0 flex-1 px-2"
									value={custom.to}
									onchange={(e) => {
										custom = { ...custom, to: e.currentTarget.value };
										foodPage = 1;
									}}
								/>
							</div>
						{/if}
					</div>
					<p class="m-0 text-sm text-[#64748B] tabular-nums" role="status">
						{#if rangeText}{rangeText} ·{/if}
						รับแล้ว {inRange.length - voidedInRange} รายการ · ยกเลิก {voidedInRange} รายการ
					</p>
				</div>
			{/if}
			{#if visibleRows.length === 0}
				<p
					class="m-0 rounded-[10px] border border-dashed border-[#CBD5E1] px-4 py-8 text-center text-[#475569]"
				>
					ไม่มีบันทึกการรับอาหารในช่วงวันที่เลือก
				</p>
			{/if}
			<div
				hidden={visibleRows.length === 0}
				class="overflow-x-auto rounded-[10px] border border-[#E2E8F0] max-[640px]:overflow-visible max-[640px]:border-0"
			>
				<div
					role="table"
					aria-label="ประวัติการรับอาหาร"
					class="min-w-[1000px] text-base max-[640px]:min-w-0"
				>
					<div
						role="row"
						class="grid grid-cols-[34px_170px_120px_minmax(220px,1fr)_80px_120px_minmax(120px,240px)] border-b border-[#E2E8F0] bg-[#F8FAFC] max-[640px]:hidden"
					>
						<div aria-hidden="true"></div>
						<div role="columnheader" class="px-3.5 py-2.5 text-sm font-semibold text-[#475569]">
							วันที่ · เวลา
						</div>
						<div
							role="columnheader"
							class="px-3.5 py-2.5 text-center text-sm font-semibold text-[#475569]"
						>
							มื้อ
						</div>
						<div role="columnheader" class="px-3.5 py-2.5 text-sm font-semibold text-[#475569]">
							รายการ
						</div>
						<div
							role="columnheader"
							class="px-3.5 py-2.5 text-center text-sm font-semibold text-[#475569]"
						>
							จำนวน
						</div>
						<div
							role="columnheader"
							class="px-3.5 py-2.5 text-center text-sm font-semibold text-[#475569]"
						>
							สถานะ
						</div>
						<div
							role="columnheader"
							class="px-3.5 py-2.5 text-right text-sm font-semibold text-[#475569]"
						>
							ผู้รับ
						</div>
					</div>
					{#each visibleRows as row, i (row.id)}
						<div
							role="row"
							class="grid grid-cols-[34px_170px_120px_minmax(220px,1fr)_80px_120px_minmax(120px,240px)] items-center max-[640px]:flex max-[640px]:flex-wrap max-[640px]:gap-x-2.5 max-[640px]:gap-y-1.5 max-[640px]:border-b max-[640px]:border-[#E2E8F0] max-[640px]:py-3"
						>
							<div class="relative min-h-12 self-stretch max-[640px]:hidden" aria-hidden="true">
								{#if visibleRows.length > 1}
									<span
										class="absolute left-[21px] w-0.5 bg-[#BFD4F2] {i === 0
											? 'top-1/2 bottom-0'
											: i === visibleRows.length - 1 && !continuesBelow
												? 'top-0 bottom-1/2'
												: 'top-0 bottom-0'}"
									></span>
								{/if}
								<span class="absolute top-1/2 left-4 -mt-1.5 size-3 rounded-full bg-[#124481]"
								></span>
							</div>
							<div
								role="cell"
								class="px-3.5 py-3 whitespace-nowrap text-[#334155] tabular-nums max-[640px]:p-0 max-[640px]:text-sm"
							>
								{formatFoodDay(row.at)} · {formatFoodTime(row.at)}
							</div>
							<div
								role="cell"
								class="overflow-hidden px-3.5 py-3 text-center text-ellipsis whitespace-nowrap text-[#334155] max-[640px]:p-0 max-[640px]:text-left max-[640px]:text-sm"
							>
								{row.meal ? foodMealName(row.meal) : '—'}
							</div>
							<div
								role="cell"
								class="overflow-hidden px-3.5 py-3 font-medium text-ellipsis whitespace-nowrap text-[#0F172A] max-[640px]:order-first max-[640px]:basis-full max-[640px]:p-0 max-[640px]:text-base"
							>
								{ticketsQuery.isError ? 'รายการอาหาร' : row.itemName}
							</div>
							<div
								role="cell"
								class="px-3.5 py-3 text-center text-[#334155] tabular-nums max-[640px]:p-0 max-[640px]:text-left max-[640px]:text-sm max-[640px]:before:font-medium max-[640px]:before:text-[#64748B] max-[640px]:before:content-['จำนวน_']"
							>
								{row.qty}
							</div>
							<div
								role="cell"
								class="px-3.5 py-3 text-center max-[640px]:p-0 max-[640px]:text-left max-[640px]:text-sm"
							>
								{#if row.voided}
									<span
										class="inline-flex items-center gap-1.5 rounded-full border border-[#E2E8F0] bg-[#F1F5F9] px-2.5 py-[3px] text-xs font-semibold whitespace-nowrap text-[#475569]"
									>
										<X class="size-3" stroke-width={2.4} aria-hidden="true" />
										ยกเลิก
									</span>
								{:else}
									<span
										class="inline-flex items-center gap-1.5 rounded-full border border-[#A7F3D0] bg-[#ECFDF5] px-2.5 py-[3px] text-xs font-semibold whitespace-nowrap text-[#064E3B]"
									>
										<Check class="size-3" stroke-width={2.4} aria-hidden="true" />
										รับแล้ว
									</span>
								{/if}
							</div>
							<div
								role="cell"
								class="px-3.5 py-3 text-right max-[640px]:p-0 max-[640px]:text-left max-[640px]:text-sm"
							>
								{@render receiver(row.collectedById)}
							</div>
						</div>
					{/each}
				</div>
			</div>

			{#if dateFilter && inRange.length > FILTERED_PAGE_SIZE}
				<div
					class="flex flex-col items-center gap-2 border-t border-[#E2E8F0] pt-4 sm:flex-row sm:justify-between"
				>
					<p class="m-0 shrink-0 text-sm text-[#64748B] tabular-nums">
						แสดง {firstShown + 1}–{firstShown + visibleRows.length} จาก {inRange.length} รายการ
					</p>
					<div class="sm:ml-auto">
						<PaginationControls
							bind:page={() => currentPage, (value) => (foodPage = value)}
							count={inRange.length}
							perPage={FILTERED_PAGE_SIZE}
							class="min-h-11 min-w-11"
						/>
					</div>
				</div>
			{/if}
			{#if continuesBelow}
				<Button
					variant="outline"
					class="h-11 gap-2 self-center rounded-[10px] border-[#CBD5E1] bg-white px-4 text-sm font-semibold text-[#0F172A]"
					onclick={() =>
						(more = {
							evacueeId: evacuee._id,
							pages: (more.evacueeId === evacuee._id ? more.pages : 0) + 1
						})}
				>
					แสดงเพิ่ม ({rows.length - visibleRows.length} รายการ)
				</Button>
			{/if}
		{/if}
	</section>
</div>
