<script lang="ts">
	import {
		LEDGER_PARAM_KEYS,
		LedgerTable,
		countLotsHoldingStock,
		projectLotsByItem,
		useLedger,
		MergeItemDialog,
		STOCK_PARAM_KEYS,
		StockTable,
		TransferTab,
		usePendingTransferCount,
		useStockBalance
	} from '$lib/features/operations';
	import { StoragePointsManager } from '$lib/features/shelters';
	import { ProductsPanel, type ItemMaster } from '$lib/features/catalog';
	import { authStore } from '$lib/stores/auth.svelte';
	import { endpointStore } from '$lib/stores/endpoint.svelte';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import { ResourceNeedsDashboard } from '$lib/features/resource-calc';
	import { FoodSphereStockTab, OneTimeDemandTab } from '$lib/features/sop-ratios/components';
	import { shelterStore } from '$lib/stores/shelter.svelte';
	import { canChangeStock, canManageStoragePoints, shelterCodeFromRoles } from '$lib/auth/roles';
	import { useDashboardOccupancy } from '$lib/features/dashboard';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { getShelterCode } from '$lib/db/shelter';
	import { SvelteURLSearchParams } from 'svelte/reactivity';

	/** Network offline only — session expiry is the global login modal. */
	const isOffline = $derived(endpointStore.status === 'disconnected');

	const roles = $derived(authStore.user?.roles ?? []);
	const shelterCode = $derived(
		shelterStore.selectedShelterCode ?? shelterCodeFromRoles(roles) ?? getShelterCode()
	);

	// donation_staff sees this page read-only (CR-227): no transfer tab, no pending-transfer query.
	const canChange = $derived(canChangeStock(roles, shelterCode));

	const occupancyQuery = useDashboardOccupancy(() => shelterCode);
	// In the shelter = active + room_confirmed (draft-in-shelter-headcount).
	const occupancy = $derived(occupancyQuery.data?.in_shelter ?? 0);

	// The master list shows on-hand quantity; the ledger lives in `operations`, so the page joins them.
	const balanceQuery = useStockBalance();

	// "จัดการคลัง" (#1186): warehouse side + SM; the server re-checks on every write.
	const canManageStorage = $derived(canManageStoragePoints(roles, shelterCode));

	const pendingTransfers = usePendingTransferCount(() => canChange);
	const pendingCount = $derived(pendingTransfers.data ?? 0);

	const catalogBasePath = resolve('/back-office/catalog');

	// "รวมกับรายการอื่น" (CR-143 §F) moves stock, so the page joins catalog's list to operations' dialog.
	let mergeOpen = $state(false);
	let mergeSource = $state<ItemMaster | null>(null);
	function startMerge(item: ItemMaster) {
		mergeSource = item;
		mergeOpen = true;
	}

	const ROW_TABS = ['inventory', 'movements', 'transfer', 'storage', 'catalog'] as const;
	// The three reports share one "วิเคราะห์" menu so the tab row stays one line.
	const ANALYSIS_TABS = [
		{ key: 'sphere', label: 'วิเคราะห์ความต้องการ' },
		{ key: 'food-sphere', label: 'วิเคราะห์เสบียงอาหาร' },
		{ key: 'one-time', label: 'วิเคราะห์เสบียงสิ่งของ' }
	] as const;
	type AnalysisTabKey = (typeof ANALYSIS_TABS)[number]['key'];
	type TabKey = (typeof ROW_TABS)[number] | AnalysisTabKey;

	const KNOWN_TABS: readonly TabKey[] = [...ROW_TABS, ...ANALYSIS_TABS.map((t) => t.key)];

	const activeTab = $derived<TabKey>(
		KNOWN_TABS.find(
			(t) =>
				t === page.url.searchParams.get('tab') &&
				(t !== 'transfer' || canChange) &&
				(t !== 'storage' || canManageStorage)
		) ?? 'inventory'
	);

	// Stock lots per storage point, read only while the "จัดการคลัง" tab is open.
	const storageLedgerQuery = useLedger(() => activeTab === 'storage');
	const storageLots = $derived(
		storageLedgerQuery.data ? projectLotsByItem(storageLedgerQuery.data).lots : []
	);

	const analysisActive = $derived(ANALYSIS_TABS.some((t) => t.key === activeTab));

	function setTab(tab: TabKey) {
		const params = new SvelteURLSearchParams(page.url.searchParams);
		params.set('tab', tab);
		params.delete('action');
		if (tab !== 'catalog') params.delete('edit');
		if (tab !== 'inventory') {
			for (const key of STOCK_PARAM_KEYS) params.delete(key);
		}
		if (tab !== 'movements') {
			for (const key of LEDGER_PARAM_KEYS) params.delete(key);
		}
		const qs = params.toString();
		void goto(resolve(`/back-office/supply${qs ? `?${qs}` : ''}` as '/back-office/supply'), {
			replaceState: true,
			keepFocus: true,
			noScroll: true
		});
	}

	function tabClass(active: boolean) {
		return [
			'-mb-px inline-flex min-h-11 shrink-0 items-center gap-2 border-b-[3px] px-3.5 text-base transition-colors focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:outline-none md:px-4',
			active
				? 'border-primary font-bold text-primary'
				: 'border-transparent font-semibold text-slate-600 hover:border-primary/30 hover:text-primary'
		].join(' ');
	}
</script>

<svelte:head>
	<title>คลังของศูนย์ · SmartShelter</title>
</svelte:head>

<div class="flex w-full flex-1 flex-col gap-4 bg-[#F8FAFC] p-3.5 sm:gap-6 sm:p-6">
	{#if isOffline}
		<div
			class="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3.5 text-sm text-amber-950 shadow-2xs"
		>
			<AlertTriangle class="h-5 w-5 shrink-0 text-amber-600" aria-hidden="true" />
			<div>
				<span class="font-bold">ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์:</span>
				ระบบต้องการการเชื่อมต่อเพื่ออ่านและบันทึกสต็อก กรุณาตรวจสอบเครือข่ายแล้วลองใหม่อีกครั้ง
			</div>
		</div>
	{/if}

	<header class="space-y-1">
		<h1 class="text-2xl font-bold tracking-tight text-[#0A2647] sm:text-3xl">คลังของศูนย์</h1>
		<p class="text-base text-slate-600 sm:text-lg">ยอดคงเหลือและเคลื่อนไหวสต็อกของศูนย์นี้</p>
	</header>

	<div class="border-b border-slate-200">
		<nav
			class="flex min-w-0 scrollbar-none items-center gap-1 overflow-x-auto"
			aria-label="แท็บคลัง"
		>
			<button
				type="button"
				onclick={() => setTab('inventory')}
				aria-current={activeTab === 'inventory' ? 'page' : undefined}
				class={tabClass(activeTab === 'inventory')}
			>
				สต็อก
			</button>
			<button
				type="button"
				onclick={() => setTab('movements')}
				aria-current={activeTab === 'movements' ? 'page' : undefined}
				class={tabClass(activeTab === 'movements')}
			>
				ความเคลื่อนไหว
			</button>
			{#if canChange}
				<button
					type="button"
					onclick={() => setTab('transfer')}
					aria-current={activeTab === 'transfer' ? 'page' : undefined}
					class={tabClass(activeTab === 'transfer')}
				>
					โอนย้าย
					{#if pendingCount > 0}
						<span
							class="inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-full bg-primary px-1.5 text-xs font-bold text-primary-foreground tabular-nums"
						>
							{pendingCount}
							<span class="sr-only">รายการรอดำเนินการ</span>
						</span>
					{/if}
				</button>
			{/if}
			{#if canManageStorage}
				<button
					type="button"
					onclick={() => setTab('storage')}
					aria-current={activeTab === 'storage' ? 'page' : undefined}
					class={tabClass(activeTab === 'storage')}
				>
					จัดการคลัง
				</button>
			{/if}
			<button
				type="button"
				onclick={() => setTab('catalog')}
				aria-current={activeTab === 'catalog' ? 'page' : undefined}
				class={tabClass(activeTab === 'catalog')}
			>
				สินค้า
			</button>
			<DropdownMenu.Root>
				<DropdownMenu.Trigger
					aria-current={analysisActive ? 'page' : undefined}
					class={tabClass(analysisActive)}
				>
					วิเคราะห์
					<ChevronDown class="size-4" aria-hidden="true" />
				</DropdownMenu.Trigger>
				<DropdownMenu.Content align="start" class="min-w-60 p-1.5">
					<DropdownMenu.RadioGroup
						value={analysisActive ? activeTab : ''}
						onValueChange={(key) => {
							const tab = ANALYSIS_TABS.find((t) => t.key === key);
							if (tab) setTab(tab.key);
						}}
					>
						{#each ANALYSIS_TABS as tab (tab.key)}
							<DropdownMenu.RadioItem value={tab.key} class="min-h-11 text-base font-semibold">
								{tab.label}
							</DropdownMenu.RadioItem>
						{/each}
					</DropdownMenu.RadioGroup>
				</DropdownMenu.Content>
			</DropdownMenu.Root>
		</nav>
	</div>

	{#if activeTab === 'inventory'}
		<div class="animate-in duration-300 fade-in slide-in-from-bottom-2">
			<StockTable {occupancy} />
		</div>
	{:else if activeTab === 'movements'}
		<div class="animate-in duration-300 fade-in slide-in-from-bottom-2">
			<LedgerTable />
		</div>
	{:else if activeTab === 'catalog'}
		<div class="animate-in duration-300 fade-in slide-in-from-bottom-2">
			<ProductsPanel
				basePath={catalogBasePath}
				scope="shelter"
				stockByItemId={balanceQuery.data}
				onmerge={startMerge}
			/>
		</div>
	{:else if activeTab === 'sphere'}
		<div class="animate-in duration-300 fade-in slide-in-from-bottom-2">
			<ResourceNeedsDashboard />
		</div>
	{:else if activeTab === 'food-sphere'}
		<div class="animate-in duration-300 fade-in slide-in-from-bottom-2">
			<FoodSphereStockTab {occupancy} {shelterCode} />
		</div>
	{:else if activeTab === 'one-time'}
		<div class="animate-in duration-300 fade-in slide-in-from-bottom-2">
			<OneTimeDemandTab {shelterCode} />
		</div>
	{:else if activeTab === 'storage'}
		<div class="animate-in duration-300 fade-in slide-in-from-bottom-2">
			<StoragePointsManager
				{shelterCode}
				stockReady={!!storageLedgerQuery.data}
				stockedLotCount={(pointId) => countLotsHoldingStock(pointId, storageLots)}
			/>
		</div>
	{:else if activeTab === 'transfer'}
		<div class="animate-in duration-300 fade-in slide-in-from-bottom-2">
			<TransferTab />
		</div>
	{/if}
</div>

<MergeItemDialog bind:open={mergeOpen} source={mergeSource} />
