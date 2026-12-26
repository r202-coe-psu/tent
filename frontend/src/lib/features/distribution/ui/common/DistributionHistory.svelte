<script lang="ts">
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import History from '@lucide/svelte/icons/history';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronUp from '@lucide/svelte/icons/chevron-up';
	import Loader from '@lucide/svelte/icons/loader';
	import Search from '@lucide/svelte/icons/search';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { useEvacueeNames } from '$lib/features/people';
	import { useVolunteerNames } from '$lib/features/volunteers';
	import { useShelterStaffDirectory } from '$lib/features/users';
	import { toast } from 'svelte-sonner';
	import {
		resolveShelterCode,
		useRecipientNameSearch,
		useTicketHistoryCounts,
		useTicketHistoryPages,
		useTicketRecipientCount
	} from '../../application/queries';
	import {
		HISTORY_PAGE_SIZE,
		HISTORY_SEARCH_MAX,
		historySearchText,
		type DistributionHistoryRow,
		type HistoryFilter,
		type RequisitionTicket,
		type TicketHistorySearch
	} from '../../domain/food-supplies';
	import {
		HISTORY_FILTER_LABELS,
		HISTORY_FILTER_ORDER,
		historyRecipientIds,
		historyRecipientNames,
		staffIdsByName
	} from '../model/distribution-history';
	import { getLoanStatusBadge } from '../model/loan-return';
	import { staffRecipientLabel } from '../model/staff-recipient-label';

	interface Props {
		ticket: RequisitionTicket;
		shelterCode?: string;
	}

	let { ticket, shelterCode }: Props = $props();

	const SEARCH_DEBOUNCE_MS = 300;

	let open = $state(false);
	let filter = $state<HistoryFilter>('all');
	let query = $state('');
	/** What is searched for: `query` once typing pauses. */
	let searchText = $state('');
	let searchTimer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => () => clearTimeout(searchTimer));

	function onSearchInput() {
		clearTimeout(searchTimer);
		const next = historySearchText(query);
		if (!next) searchText = '';
		else searchTimer = setTimeout(() => (searchText = next), SEARCH_DEBOUNCE_MS);
	}

	// While the panel is closed only the numbers of its header and chips are read (CR-281).
	const countsQuery = useTicketHistoryCounts(
		() => ticket._id,
		() => shelterCode
	);
	const counts = $derived(countsQuery.data);
	const peopleQuery = useTicketRecipientCount(
		() => ticket._id,
		() => shelterCode,
		() => open
	);

	// A log holds ids, so a search text is first looked up as names. The rows wait for every
	// lookup: rows found without one would read as the whole answer.
	const nameSearch = useRecipientNameSearch(
		() => (open ? searchText : ''),
		() => shelterCode
	);
	const search = $derived.by<TicketHistorySearch | null | undefined>(() => {
		if (!searchText) return null;
		const [ids, directory] = [nameSearch.data, staffDirectoryQuery.data];
		if (searchFailed || !ids || !directory) return undefined;
		return {
			text: searchText,
			recipientIds: [...new Set([...ids, ...staffIdsByName(directory, searchText)])].sort()
		};
	});
	const { pages: pagesQuery, showFirstPage } = useTicketHistoryPages(
		() => ({ ticketId: ticket._id, filter, search }),
		() => shelterCode,
		() => open
	);
	const pages = $derived(pagesQuery.data?.pages ?? []);
	const rows = $derived(pages.flatMap((page) => page.rows));

	// Empty id lists disable the name queries, so nothing is fetched while the panel is closed.
	const recipientIds = $derived(historyRecipientIds(open ? rows : []));
	const evacueeNamesQuery = useEvacueeNames(
		() => recipientIds.evacueeIds,
		() => shelterCode
	);
	const volunteerNamesQuery = useVolunteerNames(
		() => recipientIds.volunteerIds,
		() => shelterCode
	);
	const staffDirectoryQuery = useShelterStaffDirectory(() =>
		open && (searchText || recipientIds.staffIds.length > 0)
			? resolveShelterCode(shelterCode)
			: null
	);
	const names = $derived(
		new Map([
			...historyRecipientNames([
				...(evacueeNamesQuery.data ?? []),
				...(volunteerNamesQuery.data ?? [])
			]),
			...recipientIds.staffIds.map(
				(id) => [id, staffRecipientLabel(id, staffDirectoryQuery.data)] as const
			)
		])
	);

	// Arrays, not `||`: svelte-query only refreshes a prop that was read before it changed.
	const searchFailed = $derived(
		[nameSearch.isError, staffDirectoryQuery.isError].includes(true) && searchText !== ''
	);
	const listFailed = $derived(searchFailed || (pagesQuery.isError && !pagesQuery.data));
	const listLoading = $derived(historySearchText(query) !== searchText || !pagesQuery.data);
	const failed = $derived(
		[
			countsQuery.isError,
			open && peopleQuery.isError,
			open && listFailed,
			open && pagesQuery.isRefetchError
		].includes(true)
	);
	const nextPageFailed = $derived(pagesQuery.isFetchNextPageError);
	$effect(() => {
		if (failed || nextPageFailed) {
			toast.error('โหลดประวัติการแจกไม่สำเร็จ', { id: 'ticket-history' });
		}
	});

	const readQueries = [countsQuery, peopleQuery, pagesQuery, nameSearch, staffDirectoryQuery];
	const retrying = $derived(readQueries.map((q) => q.isError && q.isFetching).includes(true));
	function retry() {
		for (const q of readQueries) if (q.isError) void q.refetch();
	}

	const chips = $derived(
		HISTORY_FILTER_ORDER.filter((key) => key === 'all' || (counts?.chips[key] ?? 0) > 0)
	);
	/** Rows left behind the chosen chip; a search has no total, so it is not known then. */
	const remaining = $derived(
		counts && !searchText
			? counts.chips[filter] - pages.reduce((sum, page) => sum + page.rowCount, 0)
			: null
	);
	const hasMore = $derived(pagesQuery.hasNextPage && (remaining === null || remaining > 0));

	let section: HTMLElement | undefined = $state();

	// Shrinking the list would leave the viewport below the panel, so bring its header back.
	async function showLess() {
		await showFirstPage();
		section?.scrollIntoView({ block: 'start', behavior: 'smooth' });
	}

	function itemName(log: DistributionHistoryRow): string {
		return ticket.items.find((i) => i.item_id === log.item_id)?.item_name ?? log.item_id;
	}

	function formatTime(iso: string): string {
		return new Date(iso).toLocaleString('th-TH', {
			day: 'numeric',
			month: 'short',
			hour: '2-digit',
			minute: '2-digit'
		});
	}

	// Nearly every row is an evacuee, so only the exceptions get a type badge.
	const RECIPIENT_TYPE_BADGE: Record<
		Exclude<DistributionHistoryRow['recipient_type'], 'evacuee'>,
		{ label: string; className: string }
	> = {
		volunteer: { label: 'จิตอาสา', className: 'border-violet-200 bg-violet-50 text-violet-800' },
		staff: { label: 'เจ้าหน้าที่', className: 'border-amber-200 bg-amber-50 text-amber-800' },
		outside: { label: 'บุคคลภายนอก', className: 'border-slate-200 bg-slate-50 text-slate-700' }
	};
</script>

<section
	bind:this={section}
	class="scroll-mt-4 rounded-2xl border border-slate-200/80 bg-white shadow-2xs"
>
	<button
		type="button"
		onclick={() => (open = !open)}
		aria-expanded={open}
		class="flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl px-5 py-3 text-left focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:outline-none"
	>
		<span class="flex items-center gap-2 text-base font-semibold text-slate-800">
			<History class="size-4 text-slate-500" aria-hidden="true" />
			ประวัติการแจกของตั๋วนี้
			{#if counts}
				<span
					class="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700 tabular-nums"
				>
					{counts.chips.all}
				</span>
			{:else if countsQuery.isError}
				<span class="rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-800">
					โหลดไม่สำเร็จ
				</span>
			{:else}
				<Loader class="size-4 animate-spin text-slate-400" aria-label="กำลังโหลดจำนวน" />
			{/if}
		</span>
		{#if open}
			<ChevronUp class="size-4 text-slate-500" aria-hidden="true" />
		{:else}
			<ChevronDown class="size-4 text-slate-500" aria-hidden="true" />
		{/if}
	</button>

	{#if open}
		<div class="border-t border-slate-100 px-5 py-4">
			{#if failed}
				<div
					class="mb-3 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-800"
					role="alert"
				>
					<AlertCircle class="mt-0.5 size-4 shrink-0 text-red-600" aria-hidden="true" />
					<div class="flex-1">
						<p class="font-bold">โหลดประวัติการแจกไม่สำเร็จ</p>
						<p class="mt-0.5 text-xs">
							{searchFailed
								? 'ค้นชื่อผู้รับไม่สำเร็จ จึงยังแสดงผลค้นหาไม่ได้'
								: 'ข้อมูลในส่วนนี้อาจไม่ครบหรือไม่ล่าสุด ตรวจสอบเครือข่ายแล้วลองใหม่'}
						</p>
					</div>
					<Button type="button" variant="outline" size="sm" onclick={retry} disabled={retrying}>
						{#if retrying}
							<Loader class="size-4 animate-spin" aria-hidden="true" />
						{/if}
						ลองใหม่
					</Button>
				</div>
			{/if}
			{#if !counts}
				{#if !countsQuery.isError}{@render loading()}{/if}
			{:else if counts.chips.all === 0}
				<p class="text-sm text-slate-500">ยังไม่มีการแจกจากตั๋วนี้</p>
			{:else}
				<p class="text-sm font-medium text-slate-700">
					แจกแล้ว {counts.handouts} ครั้ง · {#if peopleQuery.isError}
						<span class="text-red-800">นับจำนวนคนไม่สำเร็จ</span>
					{:else if peopleQuery.data === undefined}
						<span class="text-slate-500">กำลังนับจำนวนคน...</span>
					{:else}
						{peopleQuery.data} คน
					{/if}
				</p>
				<div class="mt-3 flex flex-wrap gap-2">
					{#each chips as key (key)}
						<button
							type="button"
							aria-pressed={filter === key}
							onclick={() => (filter = key)}
							class="min-h-9 rounded-full border px-3 text-xs font-semibold focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:outline-none {filter ===
							key
								? 'border-slate-900 bg-slate-900 text-white'
								: 'border-slate-200 bg-white text-slate-700'}"
							>{HISTORY_FILTER_LABELS[key]}
							<span class="tabular-nums">{counts.chips[key]}</span></button
						>
					{/each}
				</div>
				<div class="relative mt-3">
					<Search
						class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400"
						aria-hidden="true"
					/>
					<Input
						type="search"
						bind:value={query}
						oninput={onSearchInput}
						maxlength={HISTORY_SEARCH_MAX}
						placeholder="ค้นหาชื่อผู้รับ หรือเหตุผล"
						aria-label="ค้นหาประวัติการแจก"
						class="h-11 rounded-lg pl-9 shadow-2xs sm:h-10"
					/>
				</div>
				{#if !listFailed && listLoading}
					<div class="mt-4">{@render loading()}</div>
				{:else if !listFailed}
					{#if rows.length === 0 && !hasMore}
						<p class="mt-4 text-sm text-slate-500">ไม่พบรายการที่ตรงกับการค้นหา</p>
					{/if}
					<ul class="mt-2 divide-y divide-slate-100">
						{#each rows as log (log._id)}
							{@const name = log.recipient_id ? names.get(log.recipient_id) : undefined}
							<li class="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
								<span class="text-xs text-slate-500 tabular-nums sm:w-28 sm:shrink-0">
									{formatTime(log.distributed_at)}
								</span>
								<!-- On a phone the name gets its own first line; the time and item wrap below it. -->
								<span
									class="order-first flex min-w-0 basis-full items-center gap-2 sm:order-none sm:flex-1 sm:basis-auto"
								>
									{#if log.recipient_type !== 'evacuee'}
										{@const typeBadge = RECIPIENT_TYPE_BADGE[log.recipient_type]}
										<span
											class="shrink-0 rounded-full border px-2 py-0.5 text-xs font-semibold {typeBadge.className}"
											>{typeBadge.label}</span
										>
									{/if}
									<span
										class="min-w-0 font-medium break-words sm:truncate {log.status === 'voided'
											? 'text-slate-400 line-through'
											: 'text-slate-900'}"
									>
										{#if log.recipient_type === 'outside'}
											<span class="text-slate-500">ไม่ระบุตัวตน</span>
										{:else if name}
											{name}
										{:else}
											<span class="text-slate-400">{log.recipient_id ?? '—'}</span>
										{/if}
									</span>
								</span>
								<span class="text-slate-700">
									{itemName(log)} × <span class="font-semibold tabular-nums">{log.qty}</span>
								</span>
								<span class="flex flex-wrap gap-1">
									{#if log.status === 'voided'}
										<span
											class="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-semibold text-slate-600"
											>ยกเลิกแล้ว</span
										>
									{/if}
									{#if log.is_returnable && log.status !== 'voided'}
										{@const badge = getLoanStatusBadge(log)}
										<span
											class="rounded-full border px-2 py-0.5 text-xs font-semibold {badge.badgeClass}"
											>{badge.label}</span
										>
									{/if}
									{#if log.is_override}
										<span
											class="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-900"
											title={log.override_reason}>กรณีพิเศษ</span
										>
									{/if}
									{#if log.is_expired_warning}
										<span
											class="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-900"
											>เกินเวลาปลอดภัย</span
										>
									{/if}
								</span>
								{#if log.is_override && log.override_reason}
									<p class="w-full text-xs text-slate-500 sm:pl-31">
										เหตุผล: {log.override_reason}
									</p>
								{/if}
							</li>
						{/each}
					</ul>
					{#if nextPageFailed}
						<p class="mt-2 text-sm font-semibold text-red-800" role="alert">
							โหลดรายการเพิ่มไม่สำเร็จ กดปุ่มด้านล่างเพื่อลองใหม่
						</p>
					{/if}
					{#if hasMore || pages.length > 1}
						<div class="mt-2 flex flex-col gap-2 sm:flex-row">
							{#if hasMore}
								<!-- Off during a re-read too: a next page would cancel it and keep outdated rows. -->
								<Button
									type="button"
									variant="ghost"
									class="min-h-11 flex-1 text-sm font-semibold"
									disabled={pagesQuery.isFetching}
									onclick={() => void pagesQuery.fetchNextPage()}
								>
									{#if pagesQuery.isFetchingNextPage}
										<Loader class="size-4 animate-spin" aria-hidden="true" />
									{/if}
									{remaining === null
										? 'แสดงเพิ่ม'
										: `แสดงเพิ่มอีก ${Math.min(HISTORY_PAGE_SIZE, remaining)} รายการ (เหลือ ${remaining})`}
								</Button>
							{/if}
							{#if pages.length > 1}
								<Button
									type="button"
									variant="ghost"
									class="min-h-11 flex-1 text-sm font-semibold text-slate-600"
									onclick={() => void showLess()}
								>
									แสดงน้อยลง
								</Button>
							{/if}
						</div>
					{/if}
				{/if}
			{/if}
		</div>
	{/if}
</section>

{#snippet loading()}
	<p class="flex items-center gap-2 text-sm text-slate-500">
		<Loader class="size-4 animate-spin" aria-hidden="true" /> กำลังโหลดประวัติ...
	</p>
{/snippet}
