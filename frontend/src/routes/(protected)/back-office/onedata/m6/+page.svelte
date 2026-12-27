<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import * as Tabs from '$lib/components/ui/tabs/index.js';
	import ClipboardList from '@lucide/svelte/icons/clipboard-list';
	import PackageSearch from '@lucide/svelte/icons/package-search';
	import ShoppingCart from '@lucide/svelte/icons/shopping-cart';
	import Warehouse from '@lucide/svelte/icons/warehouse';
	import PackageCheck from '@lucide/svelte/icons/package-check';
	import Scan from '@lucide/svelte/icons/scan';
	import { useQueryClient } from '@tanstack/svelte-query';
	import { Button } from '$lib/components/ui/button/index.js';
	import PendingReviewBoard from '$lib/components/pending-review-board.svelte';
	import PendingReviewDetail from '$lib/components/pending-review-detail.svelte';
	import { getShelterCode, resolveShelterCode } from '$lib/db/shelter';
	import {
		donationActionRef,
		donationQueueKeys,
		parseQueueFilter,
		queueGroupOf,
		ReceivedDonationsList,
		ScanStation,
		useDonationQueue,
		useReceivedDonations,
		useReceivedSearch,
		type DonationQueueFilter,
		type PendingDonationRow,
		type SubmittedReceivedSearch
	} from '$lib/features/donations';
	import { operationsKeys } from '$lib/features/operations';
	import {
		CatalogSearchPanel,
		M6_NO_RESOURCE_TYPES_MESSAGE,
		WarehousesPanel,
		WithdrawalCartPanel,
		WithdrawalCartState,
		WithdrawalListPanel
	} from '$lib/features/central-warehouse';
	import {
		INTEGRATION_GATE_MESSAGES,
		IntegrationGateAlert,
		blockedStateOf,
		isGateReady,
		useIntegrationStatus
	} from '$lib/features/integrations';

	// `receive` (CR-274 FR-8, D-2): the central-warehouse deliveries (donation `channel: m6`) are
	// received here by SA, SM and warehouse_staff, same as this page (FR-16). They are on "บริจาค"
	// too, where donation_staff receives them (decision sync 2026-12-15).
	const TABS = ['warehouses', 'catalog', 'cart', 'requests', 'receive'] as const;
	type TabKey = (typeof TABS)[number];

	// The tab lives in `?tab=` so back, refresh and a shelter switch keep it.
	const requestedTab = $derived(page.url.searchParams.get('tab'));
	const activeTab = $derived<TabKey>(TABS.find((t) => t === requestedTab) ?? 'warehouses');

	function navigate(params: URLSearchParams) {
		void goto(resolve(`/back-office/onedata/m6?${params}` as '/back-office/onedata/m6'), {
			replaceState: true,
			keepFocus: true,
			noScroll: true
		});
	}

	function switchTab(tab: string) {
		const params = new SvelteURLSearchParams(page.url.searchParams);
		params.set('tab', tab);
		params.delete('filter');
		navigate(params);
		station = null;
		selectedReceived = null;
		activeSearch = null;
	}

	// --- Receiving (CR-274 FR-8): the same board, scan station and received list as "บริจาค",
	// asked for `channel=m6` only. The filter rides in `?filter=` like on that page.
	const queryClient = useQueryClient();
	const queue = useDonationQueue('m6');
	const queueRows = $derived(queue.data?.rows ?? []);
	const awaitingCount = $derived(
		queueRows.filter((row) => queueGroupOf(row.status) === 'awaiting').length
	);
	// M6 deliveries are never reviewed, so a stale `?filter=pending` shows everything instead.
	const queueFilter = $derived.by<DonationQueueFilter>(() => {
		const parsed = parseQueueFilter(page.url.searchParams.get('filter'));
		return parsed === 'pending' ? 'all' : parsed;
	});
	let activeSearch = $state<SubmittedReceivedSearch | null>(null);
	const receivedOpen = $derived(activeTab === 'receive' && queueFilter === 'received');
	const receivedQuery = useReceivedDonations(
		() => resolveShelterCode() ?? '',
		() => receivedOpen && activeSearch === null,
		'm6'
	);
	const searchQuery = useReceivedSearch(
		() => resolveShelterCode() ?? '',
		() => (receivedOpen && activeSearch ? { by: activeSearch.by, q: activeSearch.q } : null),
		'm6'
	);
	const shownReceived = $derived(activeSearch ? searchQuery : receivedQuery);
	const receivedRows = $derived(shownReceived.data?.pages.flatMap((p) => p.donations) ?? []);
	// Receiving moves goods into stock and out of "incoming stock" (#1153).
	const refreshQueue = () =>
		Promise.all([
			queryClient.invalidateQueries({ queryKey: donationQueueKeys.all }),
			queryClient.invalidateQueries({ queryKey: [...operationsKeys.all, 'incomingStock'] })
		]);

	let station = $state<{ query: string } | null>(null);
	/** A received delivery opened read-only; an open one goes to the scan station. */
	let selectedReceived = $state<PendingDonationRow | null>(null);

	function openRow(row: PendingDonationRow) {
		if (row.status === 'received') {
			selectedReceived = row;
			return;
		}
		station = { query: donationActionRef(row) ?? '' };
	}

	function setQueueFilter(filter: DonationQueueFilter) {
		activeSearch = null;
		const params = new SvelteURLSearchParams(page.url.searchParams);
		params.set('tab', 'receive');
		params.set('filter', filter);
		navigate(params);
	}

	const receiveHref = resolve('/back-office/onedata/m6?tab=receive' as '/back-office/onedata/m6');
	// A received delivery is read-only here: nothing to approve, refuse or redirect (M6 D20).
	const readOnlyDecision = () => {};

	// The back-office layout remounts this page on a shelter switch, so a cart never crosses shelters.
	const cart = new WithdrawalCartState(getShelterCode());

	let selectedWarehouse = $state<string | null>(null);
	let stockSearch = $state('');

	function viewStock(warehouseCode: string, name: string) {
		selectedWarehouse = warehouseCode;
		stockSearch = name;
		switchTab('warehouses');
	}

	const statusQuery = useIntegrationStatus();
	// A status read that itself fails is the same gate state as an unreachable central system.
	const m6State = $derived(
		statusQuery.data?.m6.state ?? (statusQuery.isError ? 'central_unreachable' : undefined)
	);
	const gateReady = $derived(isGateReady(m6State));
	const blocked = $derived(blockedStateOf(m6State));
	const noResourceTypes = $derived(blocked === 'm6_credential_invalid');
	const gateDescription = $derived(
		noResourceTypes
			? M6_NO_RESOURCE_TYPES_MESSAGE
			: 'ดูคลัง ค้นของ และส่งคำขอเบิกไม่ได้ในตอนนี้ ตะกร้าที่เลือกไว้จะยังอยู่ ดูคำขอเดิมของศูนย์ได้ที่แท็บ "คำขอของศูนย์" และรับของที่ส่งมาแล้วได้ที่แท็บ "รับของ"'
	);

	const triggerClass =
		'flex min-w-0 flex-col items-center justify-center gap-1 rounded-lg border border-transparent px-1.5 py-2 text-center text-xs leading-tight font-semibold tracking-wide whitespace-normal text-muted-foreground transition-all duration-300 hover:text-foreground active:scale-[0.98] data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm sm:shrink-0 sm:flex-row sm:gap-2 sm:px-3.5 sm:whitespace-nowrap md:px-5 md:py-2.5';
</script>

<svelte:head>
	<title>สิ่งของจากคลังกลาง · SmartShelter</title>
</svelte:head>

<!-- CR-274 §5: the task is the name; the system code is secondary text only. -->
<div class="space-y-1 border-b border-border/60 pb-5">
	<p class="text-sm font-semibold text-muted-foreground">บริหารทรัพยากร · OneData M6</p>
	<h1 class="text-2xl leading-snug font-bold tracking-tight text-slate-900 md:text-3xl">
		สิ่งของจากคลังกลาง
	</h1>
	<p class="text-sm text-muted-foreground">
		ดูคลังกลางของจังหวัด ขอเบิกของเข้าศูนย์ และติดตามสถานะ เมื่อคลังกลางส่งของออก
		ระบบจะสร้างรายการรับของในแท็บ
		<a href={receiveHref} class="font-semibold text-primary underline underline-offset-2">รับของ</a>
		ให้รับของเข้าสต็อก
	</p>
</div>

{#if blocked}
	<IntegrationGateAlert
		title={noResourceTypes ? M6_NO_RESOURCE_TYPES_MESSAGE : INTEGRATION_GATE_MESSAGES[blocked]}
		description={noResourceTypes ? undefined : gateDescription}
		checking={statusQuery.isFetching}
		onRetry={() => statusQuery.refetch()}
	/>
{/if}

<Tabs.Root value={activeTab} onValueChange={switchTab} class="gap-4 md:gap-6">
	<div class="flex w-full scrollbar-none overflow-x-auto pb-1 sm:pb-0">
		<Tabs.List
			class="grid h-auto w-full grid-cols-2 rounded-xl border border-border/40 bg-muted/60 p-1 shadow-sm sm:inline-flex sm:w-auto sm:min-w-max sm:justify-start"
		>
			<Tabs.Trigger value="warehouses" class={triggerClass}>
				<Warehouse class="h-4 w-4" aria-hidden="true" />
				คลังกลาง
			</Tabs.Trigger>
			<Tabs.Trigger value="catalog" class={triggerClass}>
				<PackageSearch class="h-4 w-4" aria-hidden="true" />
				ค้นหาของ
			</Tabs.Trigger>
			<Tabs.Trigger value="cart" class={triggerClass}>
				<ShoppingCart class="h-4 w-4" aria-hidden="true" />
				ตะกร้าขอเบิก
				{#if cart.count > 0}
					<span
						class="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1.5 text-xs leading-none font-bold text-white tabular-nums"
						aria-label="ในตะกร้า {cart.count} รายการ"
					>
						{cart.count}
					</span>
				{/if}
			</Tabs.Trigger>
			<Tabs.Trigger value="requests" class={triggerClass}>
				<ClipboardList class="h-4 w-4" aria-hidden="true" />
				คำขอของศูนย์
			</Tabs.Trigger>
			<Tabs.Trigger value="receive" class={triggerClass}>
				<PackageCheck class="h-4 w-4" aria-hidden="true" />
				รับของ
				{#if awaitingCount > 0}
					<span
						class="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1.5 text-xs leading-none font-bold text-white tabular-nums"
						aria-label="รอรับ {awaitingCount} รายการ"
					>
						{awaitingCount}
					</span>
				{/if}
			</Tabs.Trigger>
		</Tabs.List>
	</div>

	<Tabs.Content value="warehouses">
		<WarehousesPanel
			{cart}
			enabled={gateReady}
			bind:selectedCode={selectedWarehouse}
			bind:stockSearch
			onOpenCart={() => switchTab('cart')}
		/>
	</Tabs.Content>

	<Tabs.Content value="catalog">
		<CatalogSearchPanel enabled={gateReady} onViewStock={viewStock} />
	</Tabs.Content>

	<Tabs.Content value="cart">
		<WithdrawalCartPanel {cart} enabled={gateReady} onSubmitted={() => switchTab('requests')} />
	</Tabs.Content>

	<Tabs.Content value="requests">
		<WithdrawalListPanel cancelEnabled={gateReady}>
			{#snippet donationLink()}
				<a href={receiveHref} class="font-semibold text-primary underline underline-offset-2"
					>แท็บรับของ</a
				>
			{/snippet}
		</WithdrawalListPanel>
	</Tabs.Content>

	<Tabs.Content value="receive">
		{#if station}
			<ScanStation
				channel="m6"
				initialQuery={station.query}
				onSaved={refreshQueue}
				onClose={() => (station = null)}
			/>
		{:else if selectedReceived}
			<PendingReviewDetail
				request={selectedReceived}
				readonly
				onBack={() => (selectedReceived = null)}
				onApprove={readOnlyDecision}
				onReject={readOnlyDecision}
			/>
		{:else}
			<PendingReviewBoard
				requests={queueRows}
				loading={queue.isPending}
				error={queue.error?.message ?? null}
				unreadableShelters={queue.data?.unreadableShelters}
				onRetry={() => queue.refetch()}
				bind:filter={() => queueFilter, setQueueFilter}
				onViewDetails={openRow}
				variant="m6"
			>
				{#snippet received()}
					<ReceivedDonationsList
						rows={receivedRows}
						shelterCode={resolveShelterCode() ?? ''}
						searchTerm={activeSearch}
						loading={shownReceived.isPending}
						error={shownReceived.error?.message ?? null}
						hasMore={shownReceived.hasNextPage}
						loadingMore={shownReceived.isFetchingNextPage}
						onLoadMore={() => shownReceived.fetchNextPage()}
						onRetry={() => shownReceived.refetch()}
						onSearch={(term) => (activeSearch = term)}
						onClearSearch={() => (activeSearch = null)}
						onViewDetails={openRow}
						variant="m6"
					/>
				{/snippet}
				{#snippet actions()}
					<Button
						type="button"
						onclick={() => (station = { query: '' })}
						class="min-h-11 gap-2 rounded-xl text-sm font-bold"
					>
						<Scan class="h-4 w-4" aria-hidden="true" />
						สแกนรับเข้าคลัง
					</Button>
				{/snippet}
			</PendingReviewBoard>
		{/if}
	</Tabs.Content>
</Tabs.Root>
