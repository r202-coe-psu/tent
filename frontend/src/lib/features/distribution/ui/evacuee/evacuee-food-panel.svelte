<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import Check from '@lucide/svelte/icons/check';
	import Megaphone from '@lucide/svelte/icons/megaphone';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import Utensils from '@lucide/svelte/icons/utensils';
	import X from '@lucide/svelte/icons/x';
	import { canManageBanners } from '$lib/auth/roles';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Skeleton } from '$lib/components/ui/skeleton/index.js';
	import { getShelterCode } from '$lib/db/shelter';
	import { KioskBannerCallDialog, type CallBannerCandidate } from '$lib/features/kiosk-banners';
	import { useMealServiceReceipts, useMealServices } from '$lib/features/kitchen';
	import { useEvacueeNames } from '$lib/features/people';
	import { maskedMemberName } from '$lib/features/public-register';
	import { authStore } from '$lib/stores/auth.svelte';
	import { shelterStore } from '$lib/stores/shelter.svelte';
	import { useDistributionLogsByRecipient, useRequisitionTickets } from '../../application/queries';
	import { missedMealsToday } from '../../domain/food-supplies/missed-meals';
	import { historyRecipientNames } from '../model/distribution-history';
	import {
		foodHistoryRows,
		foodMealName,
		formatFoodDay,
		formatFoodTime
	} from '../model/evacuee-food-history';
	import { servedMealsOfDay } from '../model/meal-coverage-served';
	import { thaiToday } from '../model/meal-coverage-view';

	interface Props {
		/** The person whose meals are shown; names go on a kiosk screen masked, as in public search. */
		evacuee: { _id: string; first_name: string; last_name: string };
		/** Where a person's own record lives, for the link on who collected for them. */
		profileHref: (evacueeId: string) => string;
	}

	let { evacuee, profileHref }: Props = $props();

	const PAGE_SIZE = 30;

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
	const showBanner = $derived(!!logsQuery.data && kitchenReady && missed.show);

	const rows = $derived(foodHistoryRows({ logs, tickets: ticketsQuery.data ?? [] }));
	let visibleCount = $state(PAGE_SIZE);
	const visibleRows = $derived(rows.slice(0, visibleCount));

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
	let callOpen = $state(false);
	let callMounted = $state(false);

	function openCall() {
		callMounted = true;
		callOpen = true;
	}
</script>

<div class="flex flex-col gap-5">
	{#if showBanner}
		<section
			role="alert"
			class="flex flex-wrap items-start gap-3.5 rounded-2xl border border-red-300 bg-red-50 p-4"
		>
			<span
				class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-red-600 text-white"
			>
				<TriangleAlert class="size-5" aria-hidden="true" />
			</span>
			<div class="flex min-w-0 flex-1 flex-col gap-1">
				<h3 class="text-lg font-bold text-red-800">ขาดเกิน 2 มื้อในวันนี้</h3>
				<p class="text-red-900">
					{formatFoodDay(now.toISOString())} ยังไม่มีบันทึกรับอาหาร {missed.missed.length} มื้อ — {missed.missed
						.map(foodMealName)
						.join(' · ')}
				</p>
				<p class="text-sm text-red-700">
					{#if missed.lastReceived}
						รับครั้งล่าสุด {formatFoodDay(missed.lastReceived.at)} · {formatFoodTime(
							missed.lastReceived.at
						)} ({foodMealName(missed.lastReceived.meal)})
					{:else}
						ยังไม่มีบันทึกรับอาหารของคนนี้ในศูนย์นี้
					{/if}
					{#if canCall}
						· สร้างประกาศบนจอ kiosk เพื่อเรียกมาติดต่อที่จุดแจกอาหาร
					{/if}
				</p>
			</div>
			{#if canCall}
				<Button
					variant="outline"
					class="h-11 shrink-0 border-red-600 bg-white text-red-700 hover:bg-red-50"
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
	{/if}

	<section class="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<h3 class="flex items-center gap-2 text-lg font-bold text-slate-900">
				<span
					class="flex size-9 items-center justify-center rounded-lg bg-amber-100 text-amber-700"
				>
					<Utensils class="size-[18px]" aria-hidden="true" />
				</span>
				ประวัติการรับอาหาร
			</h3>
			{#if logsQuery.data}
				<span class="text-sm text-slate-600 tabular-nums">
					ทั้งหมด {rows.length} รายการ · ศูนย์ปัจจุบันเท่านั้น
				</span>
			{/if}
		</div>

		{#if skippedCount > 0}
			<p
				class="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
				role="status"
			>
				มีบันทึก {skippedCount} รายการที่อ่านไม่ได้ จำนวนมื้ออาจต่ำกว่าความจริง
			</p>
		{/if}

		{#if logsQuery.isLoading}
			<div class="flex flex-col gap-2" role="status" aria-label="กำลังโหลดประวัติการรับอาหาร">
				<Skeleton class="h-12 w-full" />
				<Skeleton class="h-12 w-full" />
				<Skeleton class="h-12 w-full" />
			</div>
		{:else if logsQuery.isError}
			<p
				class="rounded-xl border border-red-200 bg-red-50 px-4 py-6 text-center text-red-800"
				role="status"
			>
				โหลดประวัติการรับอาหารไม่สำเร็จ
			</p>
		{:else if rows.length === 0}
			<p
				class="rounded-xl border border-dashed border-slate-300 px-4 py-8 text-center text-slate-700"
			>
				ยังไม่มีบันทึกการรับอาหารในศูนย์นี้
			</p>
		{:else}
			{#snippet statusChip(voided: boolean)}
				{#if voided}
					<span
						class="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700"
					>
						<X class="size-3" aria-hidden="true" />
						ยกเลิก
					</span>
				{:else}
					<span
						class="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-900"
					>
						<Check class="size-3" aria-hidden="true" />
						รับแล้ว
					</span>
				{/if}
			{/snippet}
			{#snippet receiver(collectedById: string | undefined)}
				{#if collectedById}
					<span class="inline-flex flex-wrap items-center gap-2">
						<span
							class="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-800"
							>รับแทน</span
						>
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the host resolves the href -->
						<a href={profileHref(collectedById)} class="font-medium text-blue-800 underline">
							{names.get(collectedById) ?? collectedById}
						</a>
					</span>
				{:else}
					<span class="text-slate-600">รับเอง</span>
				{/if}
			{/snippet}

			<div class="hidden overflow-x-auto rounded-xl border border-slate-200 md:block">
				<div role="table" aria-label="ประวัติการรับอาหาร" class="min-w-[760px] text-base">
					<div
						role="row"
						class="grid grid-cols-[150px_110px_minmax(180px,1fr)_70px_110px_240px] border-b border-slate-200 bg-slate-50 text-sm font-semibold text-slate-700"
					>
						<div role="columnheader" class="px-3.5 py-2.5">วันที่ · เวลา</div>
						<div role="columnheader" class="px-3.5 py-2.5 text-center">มื้อ</div>
						<div role="columnheader" class="px-3.5 py-2.5">รายการ</div>
						<div role="columnheader" class="px-3.5 py-2.5 text-center">จำนวน</div>
						<div role="columnheader" class="px-3.5 py-2.5 text-center">สถานะ</div>
						<div role="columnheader" class="px-3.5 py-2.5">ผู้รับ</div>
					</div>
					{#each visibleRows as row (row.id)}
						<div
							role="row"
							class="grid grid-cols-[150px_110px_minmax(180px,1fr)_70px_110px_240px] items-center border-b border-slate-100 last:border-b-0 {row.voided
								? 'text-slate-500'
								: 'text-slate-800'}"
						>
							<div role="cell" class="px-3.5 py-3 whitespace-nowrap tabular-nums">
								{formatFoodDay(row.at)} · {formatFoodTime(row.at)}
							</div>
							<div role="cell" class="px-3.5 py-3 text-center">
								{row.meal ? foodMealName(row.meal) : '—'}
							</div>
							<div role="cell" class="px-3.5 py-3 font-medium break-words">{row.itemName}</div>
							<div role="cell" class="px-3.5 py-3 text-center tabular-nums">{row.qty}</div>
							<div role="cell" class="px-3.5 py-3 text-center">
								{@render statusChip(row.voided)}
							</div>
							<div role="cell" class="px-3.5 py-3">{@render receiver(row.collectedById)}</div>
						</div>
					{/each}
				</div>
			</div>

			<ul class="flex flex-col gap-2 md:hidden" aria-label="ประวัติการรับอาหาร">
				{#each visibleRows as row (row.id)}
					<li
						class="flex flex-col gap-1.5 rounded-xl border border-slate-200 p-3 {row.voided
							? 'text-slate-500'
							: 'text-slate-800'}"
					>
						<div class="flex items-center justify-between gap-2">
							<span class="font-semibold tabular-nums">
								{formatFoodDay(row.at)} · {formatFoodTime(row.at)}
							</span>
							{@render statusChip(row.voided)}
						</div>
						<p class="break-words">
							{row.meal ? foodMealName(row.meal) : '—'} · {row.itemName} ×
							<span class="tabular-nums">{row.qty}</span>
						</p>
						<p class="text-sm">{@render receiver(row.collectedById)}</p>
					</li>
				{/each}
			</ul>

			{#if rows.length > visibleRows.length}
				<Button
					variant="outline"
					class="h-11 self-center"
					onclick={() => (visibleCount += PAGE_SIZE)}
				>
					แสดงเพิ่ม ({rows.length - visibleRows.length} รายการ)
				</Button>
			{/if}
		{/if}
	</section>
</div>
