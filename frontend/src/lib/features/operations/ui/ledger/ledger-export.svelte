<script lang="ts">
	import { onDestroy } from 'svelte';
	import { toast } from 'svelte-sonner';
	import Download from '@lucide/svelte/icons/download';
	import Loader2 from '@lucide/svelte/icons/loader-2';
	import * as AlertDialog from '$lib/components/ui/alert-dialog/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { downloadCsv } from '$lib/utils/download-csv';
	import { exportLedger } from '../../application/queries';
	import { LEDGER_EXPORT_MAX } from '../../application/ledger-export';
	import type { LedgerFilter } from '../../domain/ledger-query';
	import { ledgerToCsv, toLedgerRow, type LedgerLookup } from './ledger-view';

	let {
		filter,
		lookup,
		disabled = false
	}: {
		/** What the list shows now; `null` while it is not known yet. */
		filter: LedgerFilter | null;
		lookup: LedgerLookup;
		disabled?: boolean;
	} = $props();

	/** Rows read so far; `null` = no export running. */
	let rowsRead = $state<number | null>(null);
	/** A file that holds only part of the rows waits for the user to agree. */
	let partial = $state.raw<{ filename: string; csv: string } | null>(null);
	let left = false;
	onDestroy(() => (left = true));

	const count = (n: number) => n.toLocaleString('th-TH');

	function save(file: { filename: string; csv: string }) {
		downloadCsv(file.filename, file.csv);
		toast.success('ส่งออกรายการแล้ว');
	}

	async function run() {
		if (!filter || rowsRead !== null) return;
		const span = [filter.range.from, filter.range.to].filter(Boolean).join('_') || 'all';
		rowsRead = 0;
		try {
			const result = await exportLedger(filter, {
				onProgress: (n) => (rowsRead = n),
				isCancelled: () => left
			});
			if (!result) return;
			if (result.entries.length === 0) {
				toast.error('ไม่มีรายการให้ส่งออก');
				return;
			}
			const fileLookup = { ...lookup, refLabel: (id: string) => result.refLabels.get(id) };
			const file = {
				filename: `stock-movements-${span}.csv`,
				csv: ledgerToCsv(result.entries.map((entry) => toLedgerRow(entry, fileLookup)))
			};
			if (result.truncated) partial = file;
			else save(file);
		} catch {
			if (!left) toast.error('ส่งออกไม่สำเร็จ ยังไม่มีไฟล์ถูกดาวน์โหลด กรุณาลองใหม่');
		} finally {
			rowsRead = null;
		}
	}
</script>

<Button
	type="button"
	variant="outline"
	onclick={run}
	disabled={disabled || !filter || rowsRead !== null}
	aria-busy={rowsRead !== null}
	class="ml-auto h-10 gap-2 rounded-lg border-input bg-white px-3.5 text-sm font-semibold text-slate-800 shadow-2xs"
>
	{#if rowsRead !== null}
		<Loader2 class="h-4 w-4 animate-spin" aria-hidden="true" />
		<span class="tabular-nums">กำลังส่งออก {count(rowsRead)} แถว…</span>
	{:else}
		<Download class="h-4 w-4" aria-hidden="true" />
		ส่งออก CSV
	{/if}
</Button>

<AlertDialog.Root bind:open={() => partial !== null, (open) => !open && (partial = null)}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>ไฟล์มีแค่ {count(LEDGER_EXPORT_MAX)} แถวล่าสุด</AlertDialog.Title>
			<AlertDialog.Description>
				รายการที่ตรงกับตัวกรองมีมากกว่า {count(LEDGER_EXPORT_MAX)} แถว รายการที่เก่ากว่านั้นไม่อยู่ในไฟล์นี้
				ถ้าต้องการครบทุกแถว ให้ย่อช่วงวันที่แล้วส่งออกทีละช่วง
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>ยกเลิก</AlertDialog.Cancel>
			<AlertDialog.Action
				onclick={() => {
					if (partial) save(partial);
					partial = null;
				}}
			>
				ดาวน์โหลดไฟล์นี้
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
