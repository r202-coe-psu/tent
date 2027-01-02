<script lang="ts">
	import Eye from '@lucide/svelte/icons/eye';
	import Mail from '@lucide/svelte/icons/mail';
	import Phone from '@lucide/svelte/icons/phone';
	import Search from '@lucide/svelte/icons/search';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import * as Select from '$lib/components/ui/select/index.js';
	import * as Table from '$lib/components/ui/table/index.js';
	import DonorProfileLink from './donor-profile-link.svelte';
	import M6ConfirmStatus from './m6-confirm-status.svelte';
	import M6SourceBadge from './m6-source-badge.svelte';
	import {
		donationActionRef,
		donationRefLabel,
		type PendingDonationRow
	} from '../domain/back-office';
	import { isM6Donation } from '../domain/m6';
	import { type ReceivedSearchBy } from '../domain/received-search';
	import { type ReceivedSearchTerm } from '../application/queries';
	import { ItemCombobox, useStockFormItems } from '$lib/features/operations';
	import { formatUnit, useUnitsOfMeasure } from '$lib/features/catalog';
	import { langState } from '$lib/states/i18n.svelte';
	import { formatThaiDateTime } from '$lib/utils/date';

	/** A submitted search: what the server is asked, plus what to call it on screen. */
	export type SubmittedReceivedSearch = ReceivedSearchTerm & { label: string };

	/**
	 * "รับแล้ว" (#821) — donations already received, newest first, laid out like the other
	 * queue filters (filter bar, cards below md, table from md). The rows arrive from the server
	 * with the donor contact already masked (FR-10) and are shown as they are; the full contact
	 * is on the detail view only. Paged by the server: "โหลดเพิ่ม" asks for more.
	 *
	 * The search box asks the server (FR-8): one type at a time, sent on Enter / the button, never
	 * per keystroke. The page owns the submitted search and feeds this list the rows it found.
	 */
	let {
		rows,
		shelterCode = '',
		searchTerm = null,
		loading = false,
		error = null,
		hasMore = false,
		loadingMore = false,
		onLoadMore,
		onRetry,
		onSearch,
		onClearSearch,
		onViewDetails,
		variant = 'donation'
	}: {
		rows: PendingDonationRow[];
		/** Shelter whose catalog the item picker lists. */
		shelterCode?: string;
		/** The search the rows answer, or `null` for the plain list. */
		searchTerm?: SubmittedReceivedSearch | null;
		loading?: boolean;
		error?: string | null;
		hasMore?: boolean;
		loadingMore?: boolean;
		onLoadMore: () => void;
		onRetry?: () => void;
		onSearch: (term: SubmittedReceivedSearch) => void;
		onClearSearch: () => void;
		onViewDetails: (row: PendingDonationRow) => void;
		/**
		 * `m6` = received central-warehouse deliveries (CR-274 FR-8): there is no donor to name or
		 * call, so the name / phone searches are left out and the copy names the warehouse.
		 */
		variant?: 'donation' | 'm6';
	} = $props();

	const RECEIVED_BADGE = 'border-emerald-200 bg-emerald-50 text-emerald-900';

	const unitsQuery = useUnitsOfMeasure();
	const units = $derived(unitsQuery.data ?? []);

	type SearchType = { value: ReceivedSearchBy; label: string; placeholder: string };
	const DONATION_SEARCH_TYPES: SearchType[] = [
		{ value: 'booking_ref', label: 'เลขใบ', placeholder: 'เลขใบเต็ม เช่น DN-306892' },
		{ value: 'name', label: 'ชื่อผู้บริจาค', placeholder: 'ชื่อ นามสกุล หรือชื่อเต็ม (ตรงทั้งคำ)' },
		{ value: 'phone', label: 'เบอร์โทร', placeholder: 'เบอร์เต็ม 10 หลัก เช่น 0812345678' },
		{ value: 'item', label: 'สินค้า', placeholder: 'เลือกสินค้า' },
		{ value: 'lot', label: 'เลขล็อต', placeholder: 'เช่น L-261029-001' }
	];
	// An M6 delivery's booking_ref is its M6 request code.
	const M6_SEARCH_TYPES: SearchType[] = [
		{ value: 'booking_ref', label: 'เลขคำขอ', placeholder: 'เลขคำขอเบิกเต็ม (ตรงทั้งคำ)' },
		{ value: 'item', label: 'สินค้า', placeholder: 'เลือกสินค้า' },
		{ value: 'lot', label: 'เลขล็อต', placeholder: 'เช่น L-261029-001' }
	];
	const SEARCH_TYPES = $derived(variant === 'm6' ? M6_SEARCH_TYPES : DONATION_SEARCH_TYPES);

	const COPY = {
		donation: {
			empty: 'ยังไม่มีรายการของบริจาคที่รับแล้ว',
			sourceHead: 'ผู้ส่งและรหัสคำขอ (DONOR INFO)',
			contactHead: 'ติดต่อผู้บริจาค (CONTACT)'
		},
		m6: {
			empty: 'ยังไม่มีสิ่งของจากคลังกลางที่รับแล้ว',
			sourceHead: 'คลังต้นทางและเลขคำขอ',
			contactHead: 'ยืนยันกับ OneData M6'
		}
	} as const;
	const copy = $derived(COPY[variant]);

	// The form is a draft: nothing is asked until it is submitted.
	// It starts from the search that is showing (coming back from a detail view remounts the list).
	// svelte-ignore state_referenced_locally
	let by = $state<ReceivedSearchBy>(searchTerm?.by ?? 'booking_ref');
	// svelte-ignore state_referenced_locally
	let text = $state(searchTerm && searchTerm.by !== 'item' ? searchTerm.q : '');
	// svelte-ignore state_referenced_locally
	let itemId = $state(searchTerm?.by === 'item' ? searchTerm.q : '');
	// svelte-ignore state_referenced_locally
	let itemName = $state(searchTerm?.by === 'item' ? searchTerm.label : '');

	const searching = $derived(searchTerm !== null);
	const typeInfo = $derived(SEARCH_TYPES.find((t) => t.value === by) ?? SEARCH_TYPES[0]);
	const canSubmit = $derived(by === 'item' ? itemId !== '' : text.trim() !== '');

	const stockItems = useStockFormItems(() => shelterCode);
	// A walk-in line carries only `item_id`: show the catalog name, not the raw id (FR-4).
	const itemNameById = $derived(new Map(stockItems.items.map((item) => [item._id, item.name])));

	function chooseType(value: string) {
		by = value as ReceivedSearchBy;
		text = '';
		itemId = '';
		itemName = '';
	}

	function submit(event: SubmitEvent) {
		event.preventDefault();
		if (!canSubmit) return;
		const q = by === 'item' ? itemId : text.trim();
		onSearch({ by, q, label: by === 'item' ? itemName : q });
	}

	function clear() {
		text = '';
		itemId = '';
		itemName = '';
		onClearSearch();
	}

	/** What was received (counted, turned-away lines left out); declared items on older docs. */
	function itemsSummary(row: PendingDonationRow): string {
		const lines = row.received_items ?? row.items;
		if (lines.length === 0) return '—';
		return lines
			.map(
				(it) =>
					`${it.free_text ?? (it.item_id && itemNameById.get(it.item_id)) ?? it.item_id ?? 'ไม่ระบุ'} ${it.qty} ${formatUnit(it.unit, units, langState.current)}`
			)
			.join(', ');
	}

	/** Same shape as the queue's "ส่งเมื่อ …", for when the donation was received. */
	function formatReceivedAgo(dateStr?: string | null): string {
		if (!dateStr) return '—';
		const parsed = Date.parse(dateStr);
		if (Number.isNaN(parsed)) return '—';
		const diffMins = Math.floor((Date.now() - parsed) / 60000);
		if (diffMins < 1) return 'รับเมื่อสักครู่';
		if (diffMins < 60) return `รับเมื่อ ${diffMins} นาทีที่แล้ว`;
		const diffHours = Math.floor(diffMins / 60);
		if (diffHours < 24) return `รับเมื่อ ${diffHours} ชั่วโมงที่แล้ว`;
		return `รับเมื่อ ${Math.floor(diffHours / 24)} วันที่แล้ว`;
	}
</script>

{#snippet contact(row: PendingDonationRow)}
	{#if isM6Donation(row)}
		<!-- No donor to call: what staff need is whether M6 has been told the goods arrived. -->
		<M6ConfirmStatus {row} />
	{:else}
		<span class="flex items-center gap-1.5 tabular-nums">
			<Phone class="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
			<span class="sr-only">เบอร์โทร</span>
			{row.donor_phone ?? 'ไม่ระบุเบอร์โทร'}
		</span>
		<span class="flex items-center gap-1.5 break-all">
			<Mail class="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
			<span class="sr-only">อีเมล</span>
			{row.donor_email ?? 'ไม่ระบุอีเมล'}
		</span>
	{/if}
{/snippet}

{#snippet receivedStamp(row: PendingDonationRow, dotClass: string, textClass: string)}
	{#if row.received_at}
		<span class={dotClass}>·</span>
		<time class="{textClass} tabular-nums" datetime={row.received_at} data-testid="received-at"
			>{formatThaiDateTime(row.received_at)}</time
		>
	{/if}
{/snippet}

{#snippet loadError()}
	<div
		class="flex flex-col items-center gap-3 rounded-xl border border-red-200 bg-white p-6 text-center"
		role="alert"
	>
		<p class="text-base font-semibold text-red-900">
			{searching ? 'ค้นหารายการที่รับแล้วไม่สำเร็จ' : 'โหลดรายการที่รับแล้วไม่สำเร็จ'}
		</p>
		<p class="text-sm text-slate-600">{error}</p>
		{#if onRetry}
			<Button type="button" variant="outline" class="min-h-11" onclick={onRetry}>ลองใหม่</Button>
		{/if}
	</div>
{/snippet}

{#snippet emptyText()}
	{#if hasMore}
		<!-- The server stopped short before finding a match (CR-274 FR-8): more may still match. -->
		ยังไม่พบในช่วงที่ค้นแล้ว กด "โหลดเพิ่ม" เพื่อค้นต่อ
	{:else if searchTerm}
		ไม่พบรายการที่ตรงกับ "{searchTerm.label}"
	{:else}
		{copy.empty}
	{/if}
{/snippet}

<!-- Filter Bar — same geometry as the other queue filters; the search asks the server -->
<div class="border-b border-border/60 bg-card p-4">
	<form class="flex flex-col gap-3 md:flex-row md:items-end" onsubmit={submit} role="search">
		<div class="md:w-44">
			<label for="received-search-by" class="mb-1.5 block text-xs font-semibold text-slate-600">
				ค้นหาด้วย
			</label>
			<Select.Root type="single" value={by} onValueChange={chooseType}>
				<Select.Trigger
					id="received-search-by"
					class="h-10 w-full rounded-lg bg-white px-2.5 text-sm shadow-2xs data-[size=default]:h-10"
				>
					{typeInfo.label}
				</Select.Trigger>
				<Select.Content>
					{#each SEARCH_TYPES as type (type.value)}
						<Select.Item value={type.value} label={type.label} />
					{/each}
				</Select.Content>
			</Select.Root>
		</div>

		<div class="min-w-0 flex-1">
			<label for="received-search" class="mb-1.5 block text-xs font-semibold text-slate-600">
				ค้นทั้งศูนย์ — ตรงทั้งคำ ไม่ค้นบางส่วน
			</label>
			{#if by === 'item'}
				<ItemCombobox
					id="received-search"
					items={stockItems.items}
					isLoading={stockItems.isLoading}
					bind:value={itemId}
					placeholder={typeInfo.placeholder}
					onSelect={(item) => (itemName = item?.name ?? '')}
					class="min-h-10 rounded-lg shadow-2xs"
				/>
			{:else}
				<div class="relative">
					<Search class="absolute top-2.5 left-3 h-4 w-4 text-slate-400" aria-hidden="true" />
					<Input
						id="received-search"
						type="text"
						placeholder={typeInfo.placeholder}
						bind:value={text}
						class="h-10 w-full rounded-lg pl-9 text-sm shadow-2xs placeholder:text-slate-400"
					/>
				</div>
			{/if}
		</div>

		<div class="flex gap-2">
			<Button type="submit" class="h-10 rounded-lg px-4" disabled={!canSubmit || loading}>
				ค้นหา
			</Button>
			{#if searching}
				<Button type="button" variant="outline" class="h-10 rounded-lg px-4" onclick={clear}>
					ล้าง
				</Button>
			{/if}
		</div>
	</form>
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
	{:else if rows.length === 0}
		<div
			class="rounded-xl border border-slate-200/80 bg-white p-8 text-center text-sm text-slate-500 shadow-2xs"
		>
			{@render emptyText()}
		</div>
	{:else}
		{#each rows as row (donationActionRef(row) ?? row.received_at)}
			<article class="space-y-3 rounded-xl border border-slate-200/80 bg-white p-4 shadow-2xs">
				<div>
					{#if isM6Donation(row)}
						<M6SourceBadge {row} showCode={false} />
					{:else}
						<div class="text-base font-bold text-slate-900">{row.donor_name || 'ไม่ระบุชื่อ'}</div>
					{/if}
					<div class="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
						<Badge variant="outline" class="text-xs font-bold {RECEIVED_BADGE}">รับแล้ว</Badge>
						<span class="font-semibold text-slate-500">{donationRefLabel(row)}</span>
						<span class="text-slate-400">·</span>
						<span class="text-slate-500">{formatReceivedAgo(row.received_at)}</span>
						{@render receivedStamp(row, 'text-slate-400', 'text-slate-500')}
					</div>
				</div>

				<div class="rounded-lg border border-slate-200/80 bg-slate-50/80 p-3">
					<p class="text-xs font-semibold text-slate-500">รายการที่รับ</p>
					<p class="mt-1 text-sm font-medium text-slate-800">{itemsSummary(row)}</p>
				</div>

				<div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
					{@render contact(row)}
				</div>

				<Button
					variant="outline"
					type="button"
					onclick={() => onViewDetails(row)}
					class="min-h-11 w-full gap-1.5 rounded-xl border-sky-200 bg-sky-50 px-3.5 text-sm font-bold text-sky-900 hover:bg-sky-100"
				>
					<Eye class="h-4 w-4" />
					ดูรายละเอียด
				</Button>
				<DonorProfileLink {row} class="w-full" />
			</article>
		{/each}
	{/if}
</div>

<!-- Desktop table (md+) -->
<div class="hidden overflow-x-auto md:block">
	<Table.Root class="w-full border-collapse text-left">
		<Table.Header>
			<Table.Row class="border-b border-border bg-muted/15 text-xs font-bold text-muted-foreground">
				<Table.Head class="px-6 py-4 text-xs font-bold text-foreground/80"
					>{copy.sourceHead}</Table.Head
				>
				<Table.Head class="px-6 py-4 text-xs font-bold text-foreground/80"
					>รายการที่รับ (ITEMS RECEIVED)</Table.Head
				>
				<Table.Head class="px-6 py-4 text-xs font-bold text-foreground/80"
					>{copy.contactHead}</Table.Head
				>
				<Table.Head class="px-6 py-4 text-right text-xs font-bold text-foreground/80"
					>การจัดการ (ACTION)</Table.Head
				>
			</Table.Row>
		</Table.Header>
		<Table.Body class="divide-y divide-border/60 text-xs">
			{#if loading}
				<Table.Row>
					<Table.Cell colspan={4} class="px-6 py-12 text-center text-muted-foreground">
						กำลังโหลดข้อมูล...
					</Table.Cell>
				</Table.Row>
			{:else if error}
				<Table.Row>
					<Table.Cell colspan={4} class="px-6 py-8">{@render loadError()}</Table.Cell>
				</Table.Row>
			{:else if rows.length === 0}
				<Table.Row>
					<Table.Cell colspan={4} class="px-6 py-12 text-center text-muted-foreground">
						{@render emptyText()}
					</Table.Cell>
				</Table.Row>
			{:else}
				{#each rows as row (donationActionRef(row) ?? row.received_at)}
					<Table.Row class="transition-colors hover:bg-muted/10">
						<Table.Cell class="min-w-[240px] px-6 py-4">
							{#if isM6Donation(row)}
								<M6SourceBadge {row} showCode={false} />
							{:else}
								<div class="text-sm font-bold text-foreground">
									{row.donor_name || 'ไม่ระบุชื่อ'}
								</div>
							{/if}
							<div class="mt-1.5 flex flex-wrap items-center gap-2 text-2xs">
								<Badge variant="outline" class="text-2xs font-bold {RECEIVED_BADGE}">รับแล้ว</Badge>
								<span class="font-semibold text-muted-foreground">{donationRefLabel(row)}</span>
								<span class="text-muted-foreground">·</span>
								<span class="text-muted-foreground">{formatReceivedAgo(row.received_at)}</span>
								{@render receivedStamp(row, 'text-muted-foreground', 'text-muted-foreground')}
							</div>
						</Table.Cell>

						<Table.Cell class="min-w-[260px] px-6 py-4 text-xs font-medium text-foreground">
							{itemsSummary(row)}
						</Table.Cell>

						<Table.Cell class="min-w-[200px] px-6 py-4">
							<div class="flex flex-col gap-1 text-xs text-muted-foreground">
								{@render contact(row)}
							</div>
						</Table.Cell>

						<Table.Cell class="px-6 py-4 text-right whitespace-nowrap">
							<DonorProfileLink {row} class="mr-2 h-9 min-h-9 text-xs" />
							<Button
								variant="outline"
								type="button"
								onclick={() => onViewDetails(row)}
								class="h-9 gap-1.5 rounded-xl border-blue-200 bg-blue-50/80 px-3.5 text-xs font-bold text-blue-700 hover:bg-blue-100 hover:text-blue-800"
							>
								<Eye class="h-3.5 w-3.5" />
								ดูรายละเอียด
							</Button>
						</Table.Cell>
					</Table.Row>
				{/each}
			{/if}
		</Table.Body>
	</Table.Root>
</div>

{#if !loading && !error && (rows.length > 0 || hasMore)}
	<!-- Footer — same place and tone as the queue's pagination footer -->
	<div
		class="flex flex-col items-center justify-between gap-3 border-t border-border/60 p-4 sm:flex-row"
	>
		<p class="text-2xs text-muted-foreground" aria-live="polite" data-testid="received-count">
			{searching ? 'พบ' : 'แสดง'}
			<span class="tabular-nums">{rows.length}</span>
			รายการ{hasMore ? ' (ยังมีอีก)' : ''}
		</p>
		{#if hasMore}
			<Button
				type="button"
				variant="outline"
				class="min-h-11 rounded-xl"
				disabled={loadingMore}
				onclick={onLoadMore}
			>
				{loadingMore ? 'กำลังโหลด...' : 'โหลดเพิ่ม'}
			</Button>
		{/if}
	</div>
{/if}
