<script lang="ts">
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import { Button } from '$lib/components/ui/button/index.js';
	import PaginationControls from '$lib/components/pagination-controls.svelte';
	import LedgerLoading from './ledger-loading.svelte';

	let {
		page,
		perPage,
		rowCount,
		hasNext,
		total,
		totalLoading,
		loading,
		onpage
	}: {
		page: number;
		perPage: number;
		/** Rows on this page. */
		rowCount: number;
		hasNext: boolean;
		/** Rows of every page; `null` = not known, so there are no page numbers either. */
		total: number | null;
		totalLoading: boolean;
		/** The page itself is being read. */
		loading: boolean;
		onpage: (page: number) => void;
	} = $props();

	const first = $derived((page - 1) * perPage + 1);
	const shownPage = $derived(
		total === null ? page : Math.min(page, Math.max(1, Math.ceil(total / perPage)))
	);
</script>

<div
	class="flex flex-col items-center justify-between gap-2 border-t border-slate-200/80 p-3 sm:flex-row"
>
	<span class="flex flex-wrap items-center gap-x-2 text-sm text-slate-600 tabular-nums">
		{#if loading}
			<LedgerLoading />
		{:else}
			แสดง {first}–{first + rowCount - 1}
			{#if total !== null}
				จาก {total} รายการ
			{:else if totalLoading}
				<LedgerLoading />
			{/if}
		{/if}
	</span>
	<!-- A disabled fieldset turns off every button in it, whichever pager is shown. -->
	<fieldset disabled={loading} class="min-w-0" aria-label="เปลี่ยนหน้า">
		{#if total !== null}
			<PaginationControls bind:page={() => shownPage, onpage} count={total} {perPage} />
		{:else if page > 1 || hasNext}
			<div class="flex items-center gap-1">
				<Button
					type="button"
					variant="ghost"
					aria-label="ไปหน้าก่อนหน้า"
					disabled={page <= 1}
					onclick={() => onpage(page - 1)}
				>
					<ChevronLeftIcon data-icon="inline-start" />
					ก่อนหน้า
				</Button>
				<Button
					type="button"
					variant="ghost"
					aria-label="ไปหน้าถัดไป"
					disabled={!hasNext}
					onclick={() => onpage(page + 1)}
				>
					ถัดไป
					<ChevronRightIcon data-icon="inline-end" />
				</Button>
			</div>
		{/if}
	</fieldset>
</div>
