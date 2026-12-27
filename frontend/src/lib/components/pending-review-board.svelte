<script lang="ts">
	import ClipboardCheck from '@lucide/svelte/icons/clipboard-check';
	import Search from '@lucide/svelte/icons/search';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import Info from '@lucide/svelte/icons/info';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import * as Pagination from '$lib/components/ui/pagination/index.js';
	import * as Select from '$lib/components/ui/select/index.js';
	import * as Table from '$lib/components/ui/table/index.js';
	import type { Snippet } from 'svelte';
	import {
		DONATION_QUEUE_FILTERS,
		donationActionRef,
		donationRefLabel,
		donationStatusLabel,
		filterDonationQueue,
		isM6Donation,
		matchesDonationSource,
		M6SourceBadge,
		queueGroupOf,
		type DonationQueueFilter,
		type DonationSourceFilter,
		type PendingDonationRow
	} from '$lib/features/donations';
	import { formatUnit, useUnitsOfMeasure } from '$lib/features/catalog';
	import { useStockFormItems } from '$lib/features/operations';
	import { resolveShelterCode } from '$lib/db/shelter';
	import { langState } from '$lib/states/i18n.svelte';
	import BoardSectionHeader from '$lib/components/board-section-header.svelte';

	/**
	 * "รายการของบริจาค" (#617) — every booking still in the shelter's hands: waiting for
	 * review and waiting to be dropped off, in one list with a status filter. Review and
	 * scan used to be two tabs showing largely the same rows.
	 */
	let {
		requests = [],
		loading = false,
		filter = $bindable('all'),
		error = null,
		unreadableShelters = [],
		onRetry,
		actions,
		received,
		onViewDetails,
		variant = 'donation'
	}: {
		requests: PendingDonationRow[];
		loading?: boolean;
		/** The list could not be loaded — said as such, never as an empty queue. */
		error?: string | null;
		/** Shelters missing from `requests` because the server could not read them. */
		unreadableShelters?: string[];
		onRetry?: () => void;
		filter?: DonationQueueFilter;
		/** Top-right of the list — the scan and walk-in entry points. */
		actions?: Snippet;
		/** Body of the "รับแล้ว" filter (#821) — loaded page by page, so not part of `requests`. */
		received?: Snippet;
		onViewDetails: (request: PendingDonationRow) => void;
		/**
		 * `m6` = the "รับของ" tab of "สิ่งของจากคลังกลาง" (CR-274 FR-8): deliveries from the central
		 * warehouse, not donations. They arrive in `verifying` (never reviewed), so the "รอประเมิน"
		 * filter and the ตามประกาศ source filter are left out, and the copy names the warehouse.
		 */
		variant?: 'donation' | 'm6';
	} = $props();

	const COPY = {
		donation: {
			title: 'รายการของบริจาค',
			description:
				'ใบจองที่รอประเมินและรอมาส่ง — เปิดใบรอประเมินเพื่ออนุมัติหรือปฏิเสธ เปิดใบรอมาส่งเพื่อตรวจรับเข้าคลัง',
			loadError: 'โหลดรายการของบริจาคไม่สำเร็จ',
			empty: 'ไม่มีรายการของบริจาคในสถานะนี้',
			searchPlaceholder: 'ค้นหาชื่อผู้บริจาค, รหัสคำขอ, หรือรายการสิ่งของ...',
			searchLabel: 'ค้นหาชื่อผู้บริจาค รหัสคำขอ หรือรายการสิ่งของ',
			sourceHead: 'ผู้บริจาคและรหัสคำขอ',
			itemsHead: 'รายการที่เสนอ'
		},
		m6: {
			title: 'รายการสิ่งของจากคลังกลาง',
			description:
				'ของที่คลังกลางส่งออกมาแล้วตามคำขอเบิกของศูนย์ — เปิดใบเพื่อตรวจรับเข้าคลังเมื่อของมาถึง',
			loadError: 'โหลดรายการสิ่งของจากคลังกลางไม่สำเร็จ',
			empty: 'ไม่มีรายการสิ่งของจากคลังกลางในสถานะนี้',
			searchPlaceholder: 'ค้นหาเลขคำขอ, คลังต้นทาง, หรือรายการสิ่งของ...',
			searchLabel: 'ค้นหาเลขคำขอ คลังต้นทาง หรือรายการสิ่งของ',
			sourceHead: 'คลังต้นทางและเลขคำขอ',
			itemsHead: 'รายการที่ส่งมา'
		}
	} as const;
	const copy = $derived(COPY[variant]);
	const statusFilters = $derived(
		variant === 'm6'
			? DONATION_QUEUE_FILTERS.filter((f) => f.value !== 'pending')
			: DONATION_QUEUE_FILTERS
	);

	const STATUS_BADGE: Record<'pending' | 'awaiting' | 'received', string> = {
		received: 'border-emerald-200 bg-emerald-50 text-emerald-900',
		pending: 'border-amber-200 bg-amber-50 text-amber-900',
		awaiting: 'border-sky-200 bg-sky-50 text-sky-900'
	};
	const unitsQuery = useUnitsOfMeasure();
	const units = $derived(unitsQuery.data ?? []);
	// Catalog lines carry only `item_id`: name them from the item master, not the raw id.
	const stockItems = useStockFormItems(() => resolveShelterCode() ?? '');
	const itemNameById = $derived(new Map(stockItems.items.map((item) => [item._id, item.name])));
	const lineName = (it: { free_text?: string; item_id?: string }) =>
		it.free_text ?? (it.item_id && itemNameById.get(it.item_id)) ?? it.item_id ?? 'ไม่ระบุ';

	const uid = $props.id();
	const sourceId = `${uid}-source`;
	const sortId = `${uid}-sort`;

	let searchQuery = $state('');
	let sourceFilter = $state('all');
	let sortOrder = $state<'newest' | 'oldest'>('newest');

	const SOURCE_OPTIONS = [
		{ value: 'all', label: 'ทั้งหมด' },
		{ value: 'unsolicited', label: 'รายการไม่อยู่ในประกาศ' },
		{ value: 'solicited', label: 'รายการตามประกาศ' }
	];
	const SORT_OPTIONS = [
		{ value: 'newest', label: 'ใหม่สุดก่อน' },
		{ value: 'oldest', label: 'เก่าสุดก่อน' }
	] as const;

	const sourceLabel = $derived(
		SOURCE_OPTIONS.find((o) => o.value === sourceFilter)?.label ?? sourceFilter
	);
	const sortLabel = $derived(SORT_OPTIONS.find((o) => o.value === sortOrder)?.label ?? sortOrder);

	function itemsSummary(req: PendingDonationRow): string {
		if (req.items.length === 0) return '—';
		return req.items
			.map((it) => `${lineName(it)} ${it.qty} ${formatUnit(it.unit, units, langState.current)}`)
			.join(', ');
	}

	/**
	 * How long the request has been waiting. Returns an em dash rather than a made-up
	 * duration when the doc carries no `declared_at` — staff prioritise this queue by
	 * age, so a placeholder time would be read as fact.
	 */
	function formatRelativeTime(dateStr?: string | null): string {
		if (!dateStr) return '—';
		const parsed = Date.parse(dateStr);
		if (Number.isNaN(parsed)) return '—';
		const diffMins = Math.floor((Date.now() - parsed) / 60000);
		if (diffMins < 1) return 'ส่งเมื่อสักครู่';
		if (diffMins < 60) return `ส่งเมื่อ ${diffMins} นาทีที่แล้ว`;
		const diffHours = Math.floor(diffMins / 60);
		if (diffHours < 24) return `ส่งเมื่อ ${diffHours} ชั่วโมงที่แล้ว`;
		return `ส่งเมื่อ ${Math.floor(diffHours / 24)} วันที่แล้ว`;
	}

	/**
	 * Why this booking needs a human before it can be received.
	 *
	 * Since CR-052 §1.4 EVERY public booking opens in `pending_review`, so "it is in
	 * this queue" is not by itself an unsolicited-goods flag — the two branches used to
	 * return the same sentence, labelling every request as unsolicited.
	 */
	function getTriggerReason(req: PendingDonationRow): string {
		if (isM6Donation(req)) {
			return req.status === 'received'
				? 'รับของจากคลังกลางแล้ว'
				: 'ของจากคลังกลางกำลังเดินทาง — เปิดเพื่อตรวจรับเมื่อของมาถึง';
		}
		if (queueGroupOf(req.status) === 'awaiting') {
			return 'อนุมัติแล้ว — รอผู้บริจาคนำของมาส่ง (เปิดเพื่อตรวจรับ)';
		}
		if (req.is_unsolicited) {
			return 'สิ่งของนอกเหนือรายการแจ้งความต้องการ';
		}
		return 'รายการตามประกาศ — รอเจ้าหน้าที่ยืนยันก่อนเข้าขั้นตรวจรับ';
	}

	/** Where the booking came from — the short form of {@link getTriggerReason} for the table. */
	function bookingKind(req: PendingDonationRow): string {
		if (isM6Donation(req)) return 'จากคลังกลาง';
		return req.is_unsolicited ? 'นอกรายการประกาศ' : 'ตามประกาศ';
	}

	const filteredRequests = $derived.by(() => {
		let list = filterDonationQueue(requests, filter);

		if (searchQuery.trim()) {
			const q = searchQuery.toLowerCase().trim();
			list = list.filter((r) => {
				const nameMatch = r.donor_name?.toLowerCase().includes(q);
				const refMatch =
					r.booking_ref?.toLowerCase().includes(q) ||
					r.m6?.request_code.toLowerCase().includes(q) ||
					r.m6?.source_warehouse_name?.toLowerCase().includes(q);
				const itemMatch = r.items?.some((it) => lineName(it).toLowerCase().includes(q));
				return nameMatch || refMatch || itemMatch;
			});
		}

		// The Select binds a plain string; its options are the three DonationSourceFilter values.
		list = list.filter((r) => matchesDonationSource(r, sourceFilter as DonationSourceFilter));

		list.sort((a, b) => {
			const dateA = a.declared_at ?? '';
			const dateB = b.declared_at ?? '';
			return sortOrder === 'newest' ? dateB.localeCompare(dateA) : dateA.localeCompare(dateB);
		});

		return list;
	});

	const PAGE_SIZE = 10;
	let currentPage = $state(1);
	// A filter change can leave the view past the last page — fall back to the last
	// real page rather than render an empty queue over requests that do exist.
	const pageCount = $derived(Math.max(1, Math.ceil(filteredRequests.length / PAGE_SIZE)));
	const safePage = $derived(Math.min(currentPage, pageCount));
	const pagedRequests = $derived(
		filteredRequests.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)
	);
</script>

{#snippet loadError()}
	<div
		class="flex flex-col items-center gap-3 rounded-xl border border-red-200 bg-white p-6 text-center"
		role="alert"
	>
		<p class="text-base font-semibold text-red-900">{copy.loadError}</p>
		<p class="text-sm text-slate-600">{error}</p>
		{#if onRetry}
			<Button type="button" variant="outline" class="min-h-11" onclick={onRetry}>ลองใหม่</Button>
		{/if}
	</div>
{/snippet}

<div class="overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
	<BoardSectionHeader
		icon={ClipboardCheck}
		title={copy.title}
		description={copy.description}
		{actions}
	/>

	{#if unreadableShelters.length > 0 && filter !== 'received'}
		<div
			class="mx-4 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
			role="alert"
		>
			<p>
				รายการไม่ครบ อ่านข้อมูลของศูนย์ {unreadableShelters.join(', ')} ไม่สำเร็จ
			</p>
			{#if onRetry}
				<Button type="button" variant="outline" class="min-h-11" onclick={onRetry}>ลองใหม่</Button>
			{/if}
		</div>
	{/if}

	<!-- Status filter (#617) -->
	<div
		class="flex flex-wrap gap-2 border-b border-border/60 bg-card px-4 pt-4 pb-3"
		role="group"
		aria-label="กรองตามสถานะ"
	>
		{#each statusFilters as option (option.value)}
			{@const count =
				option.value === 'received'
					? null
					: option.value === 'all'
						? requests.length
						: requests.filter((r) => queueGroupOf(r.status) === option.value).length}
			<Button
				type="button"
				size="sm"
				variant={filter === option.value ? 'default' : 'outline'}
				aria-pressed={filter === option.value}
				class="min-h-10 rounded-full px-4 text-xs font-bold"
				onclick={() => (filter = option.value)}
			>
				{option.label}
				{#if count !== null}
					<span class="tabular-nums opacity-80">({count})</span>
				{/if}
			</Button>
		{/each}
	</div>

	{#if filter === 'received'}
		{@render received?.()}
	{:else}
		<!-- Filter Bar -->
		<div class="border-b border-border/60 bg-card p-4">
			<div class="flex flex-col gap-3 md:flex-row md:items-end">
				<!-- Search input -->
				<div class="relative w-full md:flex-1">
					<Search class="absolute top-2.5 left-3 h-4 w-4 text-slate-400" aria-hidden="true" />
					<Input
						type="text"
						placeholder={copy.searchPlaceholder}
						aria-label={copy.searchLabel}
						bind:value={searchQuery}
						class="h-10 w-full rounded-lg pl-9 text-sm shadow-2xs placeholder:text-slate-400"
					/>
				</div>

				<!-- Filter dropdowns -->
				<div class="flex shrink-0 flex-wrap items-end gap-3">
					{#if variant === 'donation'}
						<div class="flex flex-col gap-1.5">
							<Label
								id="{sourceId}-label"
								for={sourceId}
								class="text-xs font-semibold text-slate-600"
							>
								ที่มา
							</Label>
							<Select.Root type="single" bind:value={sourceFilter}>
								<!-- Label + own text, so a screen reader also hears the selected value. -->
								<Select.Trigger
									id={sourceId}
									aria-labelledby="{sourceId}-label {sourceId}"
									class="h-10 rounded-lg bg-white px-2.5 text-sm shadow-2xs data-[size=default]:h-10"
								>
									{sourceLabel}
								</Select.Trigger>
								<Select.Content>
									{#each SOURCE_OPTIONS as option (option.value)}
										<Select.Item value={option.value} label={option.label} />
									{/each}
								</Select.Content>
							</Select.Root>
						</div>
					{/if}

					<div class="flex flex-col gap-1.5">
						<Label id="{sortId}-label" for={sortId} class="text-xs font-semibold text-slate-600">
							เรียง
						</Label>
						<Select.Root type="single" bind:value={sortOrder}>
							<Select.Trigger
								id={sortId}
								aria-labelledby="{sortId}-label {sortId}"
								class="h-10 rounded-lg bg-white px-2.5 text-sm shadow-2xs data-[size=default]:h-10"
							>
								{sortLabel}
							</Select.Trigger>
							<Select.Content>
								{#each SORT_OPTIONS as option (option.value)}
									<Select.Item value={option.value} label={option.label} />
								{/each}
							</Select.Content>
						</Select.Root>
					</div>
				</div>
			</div>
		</div>

		<!-- Mobile cards (< md) -->
		<div class="space-y-3 p-4 md:hidden">
			{#if loading}
				<div
					class="rounded-xl border border-slate-200/80 bg-white p-8 text-center text-sm text-slate-500 shadow-2xs"
				>
					กำลังโหลดข้อมูล...
				</div>
			{:else if error}
				{@render loadError()}
			{:else if filteredRequests.length === 0}
				<div
					class="rounded-xl border border-slate-200/80 bg-white p-8 text-center text-sm text-slate-500 shadow-2xs"
				>
					{copy.empty}
				</div>
			{:else}
				{#each pagedRequests as req (donationActionRef(req) ?? req.declared_at)}
					<article class="space-y-3 rounded-xl border border-slate-200/80 bg-white p-4 shadow-2xs">
						<div>
							{#if isM6Donation(req)}
								<M6SourceBadge row={req} showCode={false} />
							{:else}
								<div class="text-base font-bold text-slate-900">
									{req.donor_name || 'ไม่ระบุชื่อ'}
								</div>
							{/if}
							<div class="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
								<Badge
									variant="outline"
									class="text-xs font-bold {STATUS_BADGE[queueGroupOf(req.status)]}"
								>
									{donationStatusLabel(req.status)}
								</Badge>
								<span class="font-semibold text-slate-500">{donationRefLabel(req)}</span>
								<span class="text-slate-400">·</span>
								<span class="text-slate-500">{formatRelativeTime(req.declared_at)}</span>
							</div>
						</div>

						<div class="rounded-lg border border-slate-200/80 bg-slate-50/80 p-3">
							<p class="text-xs font-semibold text-slate-500">{copy.itemsHead}</p>
							<p class="mt-1 text-sm font-medium text-slate-800">{itemsSummary(req)}</p>
						</div>

						<div
							class="inline-flex items-start gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-sm font-medium text-sky-900"
						>
							<Info class="mt-0.5 h-4 w-4 shrink-0 text-sky-700" />
							<span>{getTriggerReason(req)}</span>
						</div>

						<Button
							variant="outline"
							type="button"
							onclick={() => onViewDetails(req)}
							class="min-h-11 w-full gap-1.5 rounded-xl border-sky-200 bg-sky-50 px-3.5 text-sm font-bold text-sky-900 hover:bg-sky-100"
						>
							<SlidersHorizontal class="h-4 w-4" />
							จัดการ
						</Button>
					</article>
				{/each}
			{/if}
		</div>

		<!-- Desktop table (md+) -->
		<div class="hidden overflow-x-auto md:block">
			<Table.Root class="w-full border-collapse text-left">
				<Table.Header>
					<Table.Row
						class="border-b border-border bg-muted/15 text-xs font-bold text-muted-foreground"
					>
						<Table.Head class="px-4 py-3 text-xs font-bold whitespace-nowrap text-foreground/80"
							>{copy.sourceHead}</Table.Head
						>
						<Table.Head class="px-4 py-3 text-xs font-bold whitespace-nowrap text-foreground/80"
							>{copy.itemsHead}</Table.Head
						>
						<Table.Head class="px-4 py-3 text-xs font-bold whitespace-nowrap text-foreground/80"
							>ประเภท</Table.Head
						>
						<Table.Head class="px-4 py-3 text-xs font-bold whitespace-nowrap text-foreground/80"
							>สถานะ</Table.Head
						>
						<Table.Head
							class="px-4 py-3 text-right text-xs font-bold whitespace-nowrap text-foreground/80"
							><span class="sr-only">จัดการ</span></Table.Head
						>
					</Table.Row>
				</Table.Header>
				<Table.Body class="divide-y divide-border/60 text-xs">
					{#if loading}
						<Table.Row>
							<Table.Cell colspan={5} class="px-6 py-12 text-center text-muted-foreground">
								กำลังโหลดข้อมูล...
							</Table.Cell>
						</Table.Row>
					{:else if error}
						<Table.Row>
							<Table.Cell colspan={5} class="px-6 py-8">{@render loadError()}</Table.Cell>
						</Table.Row>
					{:else if filteredRequests.length === 0}
						<Table.Row>
							<Table.Cell colspan={5} class="px-6 py-12 text-center text-muted-foreground">
								{copy.empty}
							</Table.Cell>
						</Table.Row>
					{:else}
						{#each pagedRequests as req (donationActionRef(req) ?? req.declared_at)}
							<Table.Row class="transition-colors hover:bg-muted/10">
								<!-- Donor Info & Ref -->
								<Table.Cell class="px-4 py-3">
									{#if isM6Donation(req)}
										<M6SourceBadge row={req} showCode={false} />
									{:else}
										<div class="text-sm font-bold text-foreground">
											{req.donor_name || 'ไม่ระบุชื่อ'}
										</div>
									{/if}
									<div class="mt-1 flex flex-wrap items-center gap-x-2 text-2xs">
										<span class="font-semibold text-muted-foreground">
											{donationRefLabel(req)}
										</span>
										<span class="text-muted-foreground">·</span>
										<span class="text-muted-foreground">
											{formatRelativeTime(req.declared_at)}
										</span>
									</div>
								</Table.Cell>

								<!-- Items Proposed -->
								<Table.Cell class="max-w-md px-4 py-3 text-xs font-medium text-foreground">
									<p class="line-clamp-2 break-words" title={itemsSummary(req)}>
										{itemsSummary(req)}
									</p>
								</Table.Cell>

								<!-- Source: the full sentence stays in the tooltip -->
								<Table.Cell class="px-4 py-3">
									<span
										class="inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap text-slate-700"
										title={getTriggerReason(req)}
									>
										<Info class="h-3.5 w-3.5 shrink-0 text-blue-600" aria-hidden="true" />
										{bookingKind(req)}
									</span>
								</Table.Cell>

								<Table.Cell class="px-4 py-3">
									<Badge
										variant="outline"
										class="text-2xs font-bold whitespace-nowrap {STATUS_BADGE[
											queueGroupOf(req.status)
										]}"
									>
										{donationStatusLabel(req.status)}
									</Badge>
								</Table.Cell>

								<!-- Action Button -->
								<Table.Cell class="px-4 py-3 text-right">
									<Button
										variant="outline"
										type="button"
										onclick={() => onViewDetails(req)}
										class="h-9 gap-1.5 rounded-xl border-blue-200 bg-blue-50/80 px-3.5 text-xs font-bold text-blue-700 hover:bg-blue-100 hover:text-blue-800 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300 dark:hover:bg-blue-900/60"
									>
										<SlidersHorizontal class="h-3.5 w-3.5" />
										จัดการ
									</Button>
								</Table.Cell>
							</Table.Row>
						{/each}
					{/if}
				</Table.Body>
			</Table.Root>
		</div>

		{#if filteredRequests.length > PAGE_SIZE}
			<div
				class="flex flex-col items-center justify-between gap-3 border-t border-border/60 p-4 sm:flex-row"
			>
				<p class="text-2xs text-muted-foreground">
					แสดง {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(
						safePage * PAGE_SIZE,
						filteredRequests.length
					)}
					จาก {filteredRequests.length} คำขอ
				</p>
				<Pagination.Root
					bind:page={currentPage}
					count={filteredRequests.length}
					perPage={PAGE_SIZE}
				>
					{#snippet children({ pages })}
						<Pagination.Content>
							<Pagination.Previous />
							{#each pages as p, i (p.type === 'page' ? `page-${p.value}` : `ellipsis-${i}`)}
								<Pagination.Item>
									{#if p.type === 'page'}
										<Pagination.Link page={p} isActive={p.value === safePage} />
									{:else}
										<Pagination.Ellipsis />
									{/if}
								</Pagination.Item>
							{/each}
							<Pagination.Next />
						</Pagination.Content>
					{/snippet}
				</Pagination.Root>
			</div>
		{/if}
	{/if}
</div>
