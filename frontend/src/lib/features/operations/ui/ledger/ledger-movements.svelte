<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { toast } from 'svelte-sonner';
	import Clock from '@lucide/svelte/icons/clock';
	import * as Table from '$lib/components/ui/table/index.js';
	import { Skeleton } from '$lib/components/ui/skeleton/index.js';
	import { useSupplyItems } from '$lib/features/supply';
	import { useItemMasters, formatUnit, useUnitsOfMeasure } from '$lib/features/catalog';
	import { langState } from '$lib/states/i18n.svelte';
	import { getShelterCode } from '$lib/db/shelter';
	import {
		useHasLedger,
		useLedgerDonorSearch,
		useLedgerMovementCounts,
		useLedgerPage,
		useLedgerRefLabels
	} from '../../application/queries';
	import { donorNameKey, DONOR_SEARCH_MAX } from '../../application/ledger-donor-search';
	import { useStoragePoints } from '../../application/use-storage-points.svelte';
	import { ledgerSearchText, totalMovements, type LedgerFilter } from '../../domain/ledger-query';
	import DaySummaryCards from './day-summary-cards.svelte';
	import LedgerExportButton from './ledger-export.svelte';
	import LedgerFilters from './ledger-filters.svelte';
	import LedgerLoading from './ledger-loading.svelte';
	import LedgerPager from './ledger-pager.svelte';
	import LedgerRowView from './ledger-row.svelte';
	import LedgerCard from './ledger-card.svelte';
	import SelfPurchasedSummary from './self-purchased-summary.svelte';
	import {
		LEDGER_PAGE_SIZE,
		mergeLedgerParams,
		parseLedgerParams,
		resolveDayRange,
		type LedgerUrlState
	} from './ledger-url-state';
	import {
		dayHeading,
		groupByDay,
		resolveLedgerSearch,
		summaryCards,
		toLedgerRow,
		type LedgerLookup
	} from './ledger-view';

	const itemsQuery = useSupplyItems();
	const itemMastersQuery = useItemMasters(() => getShelterCode());
	const unitsQuery = useUnitsOfMeasure();
	const storagePoints = useStoragePoints(() => getShelterCode());

	// Range / type / search / page live in the URL (`?range=&from=&to=&type=&lreason=&lq=&lpage=`) so a
	// reload or a shared link restores the view. Other params (`tab`, …) are preserved.
	const urlState = $derived(parseLedgerParams(page.url.searchParams));

	function updateUrl(patch: Partial<LedgerUrlState>) {
		// Any filter change goes back to page 1; only an explicit `page` keeps its value.
		const next: LedgerUrlState = { ...urlState, page: 1, ...patch };
		const params = mergeLedgerParams(page.url.searchParams, next);
		const qs = params.toString();
		if (qs === page.url.searchParams.toString()) return;
		void goto(resolve(`/back-office/supply${qs ? `?${qs}` : ''}` as '/back-office/supply'), {
			replaceState: true,
			keepFocus: true,
			noScroll: true
		});
	}

	const itemNames = $derived.by(() => {
		const names: Record<string, string> = {};
		for (const item of itemsQuery.data ?? []) names[item._id] = item.name;
		for (const item of itemMastersQuery.data ?? []) names[item._id] = item.name;
		return names;
	});

	const range = $derived(resolveDayRange(urlState));
	// Arrays, not `||`: svelte-query only refreshes a prop that was read before it changed.
	const itemsLoading = $derived([itemsQuery.isLoading, itemMastersQuery.isLoading].some(Boolean));

	// A ledger row holds ids, so a search text is first looked up: donor names in CouchDB, items and
	// storage points in the lists already read. The rows wait until every part is there.
	const searchText = $derived(ledgerSearchText(urlState.q));
	const nameKey = $derived(donorNameKey(searchText));
	let donorProgress = $state.raw({ nameKey: '', rowsRead: 0 });
	const donorSearch = useLedgerDonorSearch(
		() => nameKey,
		(key, rowsRead) => (donorProgress = { nameKey: key, rowsRead })
	);
	const donorRowsRead = $derived(donorProgress.nameKey === nameKey ? donorProgress.rowsRead : 0);

	const namesLoading = $derived([itemsLoading, storagePoints.isLoading].some(Boolean));
	const namesFailed = $derived(
		[itemsQuery.isError, itemMastersQuery.isError, storagePoints.isError].some(Boolean)
	);
	const searchFailed = $derived(searchText !== '' && (donorSearch.isError || namesFailed));
	// No key, no lookup: a text of nothing but spaces names no donor.
	const donationIds = $derived(nameKey === '' ? [] : donorSearch.data?.ids);

	const filter = $derived.by<LedgerFilter | null>(() => {
		const base = { range, type: urlState.type, reason: urlState.reason };
		if (!searchText) return { ...base, search: null };
		if (searchFailed || namesLoading || !donationIds) return null;
		return {
			...base,
			search: resolveLedgerSearch(searchText, {
				itemNames,
				points: storagePoints.points,
				donationIds
			})
		};
	});

	const pageQuery = useLedgerPage(
		() => filter,
		() => urlState.page,
		LEDGER_PAGE_SIZE
	);
	const noRows = $derived(!!pageQuery.data && pageQuery.data.entries.length === 0);
	const hasLedger = useHasLedger(() => noRows);

	const listFailed = $derived(searchFailed || pageQuery.isError || (noRows && hasLedger.isError));
	const listLoading = $derived(
		!pageQuery.data || itemsLoading || (noRows && hasLedger.data === undefined)
	);

	const refLabelsQuery = useLedgerRefLabels(() =>
		(pageQuery.data?.entries ?? []).flatMap((entry) => (entry.ref_id ? [entry.ref_id] : []))
	);

	const lookup = $derived<LedgerLookup>({
		itemName: (id) => itemNames[id] ?? 'ไม่ระบุชื่อสิ่งของ',
		unitLabel: (unit) => formatUnit(unit, unitsQuery.data ?? [], langState.current),
		points: storagePoints.points,
		refLabel: (refId) => refLabelsQuery.data?.get(refId) ?? undefined
	});

	const rows = $derived((pageQuery.data?.entries ?? []).map((entry) => toLedgerRow(entry, lookup)));
	const groups = $derived(groupByDay(rows));

	// The cards describe the whole range; the type filter and search only narrow the list below.
	const countsQuery = useLedgerMovementCounts(() => range);
	const counts = $derived(countsQuery.isError ? null : (countsQuery.data ?? null));
	const total = $derived(
		counts && !searchText ? totalMovements(counts, urlState.type, urlState.reason) : null
	);
	const summaryLabel = $derived(urlState.range === 'today' ? 'สรุปวันนี้' : 'สรุปช่วงที่เลือก');

	$effect(() => {
		if (listFailed) toast.error('โหลดรายการเคลื่อนไหวคลังไม่สำเร็จ', { id: 'ledger-list' });
	});

	const summaryMissing = $derived(
		countsQuery.isError || (countsQuery.isSuccess && countsQuery.data === null)
	);
	let toldSummaryMissing = false;
	$effect(() => {
		if (!summaryMissing || toldSummaryMissing) return;
		toldSummaryMissing = true;
		toast.error('ข้อมูลสรุปยังไม่พร้อม การ์ดและจำนวนรวมจึงยังไม่แสดง');
	});

	const HEAD_CLASS = 'px-4 py-3 text-sm font-semibold text-slate-600';
</script>

<div class="space-y-4">
	<DaySummaryCards
		cards={summaryCards(counts)}
		label={summaryLabel}
		loading={countsQuery.isPending}
	/>

	<SelfPurchasedSummary itemName={lookup.itemName} unitLabel={lookup.unitLabel} />

	<section class="rounded-2xl border border-slate-200/80 bg-white shadow-2xs">
		<LedgerFilters state={urlState} onchange={updateUrl}>
			{#snippet searchNote()}
				{#if donorSearch.isError}
					<p class="text-sm font-semibold text-destructive" role="alert">
						ค้นชื่อผู้บริจาคไม่สำเร็จ จึงยังแสดงผลค้นหาไม่ได้ กรุณาโหลดหน้าใหม่
					</p>
				{:else if donorSearch.isLoading}
					<LedgerLoading
						message={donorRowsRead > 0
							? `กำลังค้นชื่อผู้บริจาค… อ่านแล้ว ${donorRowsRead.toLocaleString('th-TH')} รายการ…`
							: 'กำลังค้นชื่อผู้บริจาค…'}
					/>
				{:else if donorSearch.data?.truncated}
					<p class="text-xs text-amber-800" role="note">
						ผลค้นชื่อผู้บริจาคแสดงจากใบบริจาค {DONOR_SEARCH_MAX.toLocaleString('th-TH')} ใบล่าสุดที่ตรง
						พิมพ์ชื่อให้เจาะจงขึ้นเพื่อดูใบเก่ากว่า
					</p>
				{/if}
			{/snippet}
			{#snippet actions()}
				<LedgerExportButton {filter} {lookup} disabled={listLoading || listFailed} />
			{/snippet}
		</LedgerFilters>

		{#if listFailed}
			<p class="p-6 text-center text-sm font-semibold text-destructive" role="alert">
				โหลดรายการเคลื่อนไหวคลังไม่สำเร็จ ตรวจสอบเครือข่ายแล้วโหลดหน้าใหม่
			</p>
		{:else if noRows && !listLoading}
			<div class="flex flex-col items-center justify-center p-10 text-center">
				<Clock class="mb-3 h-10 w-10 text-slate-300" aria-hidden="true" />
				<p class="text-sm font-medium text-slate-600">
					{hasLedger.data ? 'ไม่พบรายการตามตัวกรองที่เลือก' : 'ยังไม่มีรายการเคลื่อนไหวคลังในระบบ'}
				</p>
				<p class="mt-1 text-xs text-slate-500">
					{hasLedger.data
						? 'ลองเปลี่ยนช่วงเวลา ประเภท หรือคำค้นหา'
						: 'ทำรายการ "รับเข้า" เพื่อเริ่มบันทึกประวัติคลัง'}
				</p>
			</div>
		{:else}
			{#if listLoading}
				<div class="space-y-2 p-4" aria-busy="true">
					{#each [0, 1, 2, 3, 4] as i (i)}
						<Skeleton class="h-12 rounded-xl" />
					{/each}
				</div>
			{:else}
				<!-- md+: one table, one <tbody> per day -->
				<div class="hidden overflow-x-auto md:block">
					<Table.Root class="text-sm">
						<Table.Header class="bg-slate-50">
							<Table.Row class="hover:bg-transparent">
								<Table.Head scope="col" class="{HEAD_CLASS} w-20">เวลา</Table.Head>
								<Table.Head scope="col" class="{HEAD_CLASS} w-36">ประเภท</Table.Head>
								<Table.Head scope="col" class={HEAD_CLASS}>รายการ</Table.Head>
								<Table.Head scope="col" class="{HEAD_CLASS} text-right">จำนวน</Table.Head>
								<Table.Head scope="col" class={HEAD_CLASS}>ที่มา / ปลายทาง / เหตุผล</Table.Head>
								<Table.Head scope="col" class={HEAD_CLASS}>ล็อต · จุดเก็บ</Table.Head>
								<Table.Head scope="col" class={HEAD_CLASS}>ผู้บันทึก</Table.Head>
							</Table.Row>
						</Table.Header>
						{#each groups as group (group.dayKey)}
							<Table.Body>
								<Table.Row class="bg-slate-100 hover:bg-slate-100">
									<Table.Cell colspan={7} class="px-4 py-2.5 text-sm font-bold text-slate-700">
										{dayHeading(group.dayKey)}
									</Table.Cell>
								</Table.Row>
								{#each group.rows as row (row.id)}
									<LedgerRowView {row} />
								{/each}
							</Table.Body>
						{/each}
					</Table.Root>
				</div>

				<!-- below md: a card per movement under a heading per day -->
				<div class="space-y-4 p-3 md:hidden">
					{#each groups as group (group.dayKey)}
						<section aria-label={dayHeading(group.dayKey)}>
							<h3 class="mb-2 text-sm font-bold text-slate-700">{dayHeading(group.dayKey)}</h3>
							<ul class="space-y-2">
								{#each group.rows as row (row.id)}
									<LedgerCard {row} />
								{/each}
							</ul>
						</section>
					{/each}
				</div>
			{/if}

			<LedgerPager
				page={pageQuery.data?.page ?? urlState.page}
				perPage={LEDGER_PAGE_SIZE}
				rowCount={rows.length}
				hasNext={pageQuery.data?.hasNext ?? false}
				{total}
				totalLoading={!searchText && countsQuery.isPending}
				loading={listLoading}
				onpage={(next) => updateUrl({ page: next })}
			/>
		{/if}
	</section>
</div>
