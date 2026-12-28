<script lang="ts">
	import * as Table from '$lib/components/ui/table';
	import { formatThaiShortDate } from '$lib/utils/date';
	import type { ShelterOverview } from '../application/overview.svelte';
	import type { StockCardKey, StockCards, StockGroupKey } from '../domain/stock-status';
	import OverviewDialog from './overview-dialog.svelte';
	import { STOCK_CARD_TEXT, STOCK_GROUP_LABELS } from './stock-labels';

	let {
		group,
		card,
		rows,
		incoming,
		unitLabel,
		onclose
	}: {
		group: StockGroupKey;
		card: StockCardKey;
		rows: StockCards[StockCardKey];
		incoming: ShelterOverview['incomingStock'];
		unitLabel: (unit: string) => string;
		onclose: () => void;
	} = $props();

	const qty = (value: string) =>
		Number(value).toLocaleString('th-TH', { maximumFractionDigits: 3 });

	function incomingText(id: string): string {
		if (incoming.status === 'loading') return 'กำลังโหลด';
		if (incoming.status === 'error') return 'โหลดไม่สำเร็จ';
		const item = incoming.data.get(id);
		if (!item) return '—';
		const date = item.earliest_date ? ` · ${formatThaiShortDate(item.earliest_date)}` : '';
		return `${qty(item.qty)}${date}`;
	}
</script>

<OverviewDialog
	title="{STOCK_GROUP_LABELS[group]} · {STOCK_CARD_TEXT[card].label} {rows.length} รายการ"
	description={STOCK_CARD_TEXT[card].rule}
	href="/back-office/supply"
	linkLabel="ไปหน้าคลัง"
	{onclose}
>
	<Table.Root>
		<Table.Header>
			<Table.Row>
				<Table.Head>รายการ</Table.Head>
				<Table.Head class="text-right">คงเหลือ</Table.Head>
				<Table.Head class="text-right">เกณฑ์สั่งเพิ่ม</Table.Head>
				<Table.Head>หมดอายุใกล้สุด</Table.Head>
				<Table.Head>กำลังมา</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each rows as row (row._id)}
				<Table.Row>
					<Table.Cell class="min-w-40 font-medium whitespace-normal">{row.name}</Table.Cell>
					<Table.Cell class="text-right tabular-nums">
						{qty(row.qtyOnHand)}
						{unitLabel(row.unit)}
					</Table.Cell>
					<Table.Cell class="text-right tabular-nums">
						{row.reorderThreshold === null ? '—' : qty(row.reorderThreshold)}
					</Table.Cell>
					<Table.Cell class="tabular-nums">
						{row.earliestExpiry ? formatThaiShortDate(row.earliestExpiry) : '—'}
					</Table.Cell>
					<Table.Cell class="tabular-nums">{incomingText(row._id)}</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
</OverviewDialog>
