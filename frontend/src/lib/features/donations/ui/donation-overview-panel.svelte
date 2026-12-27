<script lang="ts">
	import { onMount } from 'svelte';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import Download from '@lucide/svelte/icons/download';
	import { toast } from 'svelte-sonner';
	import { Alert, AlertDescription } from '$lib/components/ui/alert/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Skeleton } from '$lib/components/ui/skeleton/index.js';
	import { formatUnit, useUnitsOfMeasure } from '$lib/features/catalog';
	import { useStockFormItems } from '$lib/features/operations';
	import { langState } from '$lib/states/i18n.svelte';
	import { bangkokToday, formatThaiTime } from '$lib/utils/date';
	import { downloadCsv } from '$lib/utils/download-csv';
	import { useDonationOverview } from '../application/queries';
	import {
		nextOverviewChangeAt,
		OVERVIEW_MAX_DAYS,
		type DayRange,
		type DonationOverview,
		type OverviewLine,
		type OverviewSlip
	} from '../domain/donation-overview';
	import Attendance from './donation-overview-attendance.svelte';
	import Daily from './donation-overview-daily.svelte';
	import Kpis from './donation-overview-kpis.svelte';
	import RangeSelect from './donation-overview-range.svelte';
	import SlipDialog from './donation-overview-slip-dialog.svelte';
	import Statuses from './donation-overview-statuses.svelte';
	import Upcoming from './donation-overview-upcoming.svelte';
	import {
		dayOf,
		overviewCsv,
		overviewCsvFilename,
		overviewRange,
		rangeDates,
		rangeDayCount,
		rangePhrase,
		type OverviewPreset
	} from './donation-overview-view';

	let { shelterCode }: { shelterCode: string } = $props();

	let preset = $state<OverviewPreset>('7d');
	let customRange = $state<DayRange | undefined>();
	// Moves on at midnight, so a page left open keeps asking for the right days.
	let today = $state(bangkokToday());
	onMount(() => {
		const tick = setInterval(() => (today = bangkokToday()), 60_000);
		return () => clearInterval(tick);
	});

	const range = $derived(overviewRange(preset, today, customRange));
	const tooLong = $derived(range !== null && rangeDayCount(range) > OVERVIEW_MAX_DAYS);
	const query = useDonationOverview(
		() => shelterCode,
		() => (tooLong ? null : range)
	);
	const overview = $derived(query.data);

	// No document changes when a window ends, so read again then. Counted from the server's clock:
	// this device's may be off.
	$effect(() => {
		if (!overview || query.isPlaceholderData) return;
		const wait = nextOverviewChangeAt(overview) - Date.parse(overview.generatedAt) + 1_000;
		const timer = setTimeout(() => query.refetch(), wait);
		return () => clearTimeout(timer);
	});

	// Walk-in lines name a catalog item only, and units are stored as codes.
	const stockItems = useStockFormItems(() => shelterCode);
	const unitsQuery = useUnitsOfMeasure();
	const namesLoading = $derived(stockItems.isLoading || unitsQuery.isLoading);
	const itemNames = $derived(new Map(stockItems.items.map((item) => [item._id, item.name])));
	const lineName = (line: OverviewLine) =>
		line.name || (line.itemId && (itemNames.get(line.itemId) ?? line.itemId)) || '-';
	const withUnits = <T extends { items: OverviewLine[] }>(rows: readonly T[]): T[] =>
		rows.map((row) => ({
			...row,
			items: row.items.map((line) => ({
				...line,
				unit: formatUnit(line.unit, unitsQuery.data ?? [], langState.current)
			}))
		}));

	let opened = $state.raw<OverviewSlip | null>(null);
	const openSlip = (slip: OverviewSlip) => (opened = slip);

	function exportCsv({ range: days, exportRows }: DonationOverview) {
		downloadCsv(
			overviewCsvFilename(shelterCode, days),
			overviewCsv(withUnits(exportRows), lineName)
		);
		toast.success('ส่งออกรายการแล้ว');
	}
</script>

{#snippet retry()}
	<Button
		variant="outline"
		class="h-11 bg-white px-4"
		disabled={query.isFetching}
		onclick={() => query.refetch()}
	>
		ลองอีกครั้ง
	</Button>
{/snippet}

<div class="flex flex-col gap-4 text-slate-700 tabular-nums">
	<div class="flex justify-end">
		<div role="group" aria-labelledby="donation-overview-range" class="flex flex-col gap-1.5">
			<span id="donation-overview-range" class="text-sm font-semibold">ช่วงวันที่</span>
			<div class="flex flex-wrap items-center gap-2">
				<RangeSelect bind:preset bind:customRange {today} current={range} />
				<Button
					variant="outline"
					class="h-11 gap-2 rounded-lg border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700"
					disabled={!overview ||
						query.isPlaceholderData ||
						namesLoading ||
						overview.exportRows.length === 0}
					onclick={() => overview && exportCsv(overview)}
				>
					<Download class="size-4" aria-hidden="true" />
					ส่งออก CSV
				</Button>
			</div>
		</div>
	</div>

	{#if !range || tooLong}
		<p class="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm">
			{tooLong
				? `เลือกช่วงวันที่ไม่เกิน ${OVERVIEW_MAX_DAYS} วัน`
				: 'เลือกช่วงวันที่ (ไม่เกินวันนี้)'}
		</p>
	{:else if overview}
		{@const now = dayOf(overview.generatedAt)}
		{@const period = query.isPlaceholderData
			? rangeDates(overview.range)
			: rangePhrase(preset, range)}
		{#if query.isError}
			<Alert class="border-amber-200 bg-amber-50 text-amber-950">
				<CircleAlert aria-hidden="true" />
				<AlertDescription class="flex flex-wrap items-center justify-between gap-3 text-amber-950">
					อัปเดตข้อมูลไม่สำเร็จ ตัวเลขนี้เป็นข้อมูลเมื่อ {formatThaiTime(overview.generatedAt)} น.
					{@render retry()}
				</AlertDescription>
			</Alert>
		{/if}
		<div
			class={['flex flex-col gap-4', query.isPlaceholderData && 'opacity-60']}
			aria-busy={query.isPlaceholderData}
		>
			<Kpis {overview} />
			<div class="flex flex-wrap items-stretch gap-4">
				<Upcoming slips={withUnits(overview.upcoming)} today={now} {lineName} onOpen={openSlip} />
				<Attendance
					counts={overview.attendance}
					{period}
					overdue={withUnits(overview.overdue)}
					today={now}
					{lineName}
					onOpen={openSlip}
				/>
			</div>
			<div class="flex flex-wrap items-stretch gap-4">
				<Daily days={overview.daily} today={now} />
				<Statuses counts={overview.statuses} {period} />
			</div>
		</div>
		<!-- Mounted on opening, so it lands after, and in front of, a list popup already open. -->
		{#if opened}
			<SlipDialog slip={opened} today={now} {lineName} onClose={() => (opened = null)} />
		{/if}
	{:else if query.isError}
		<Alert variant="destructive" class="border-red-200 bg-red-50">
			<CircleAlert aria-hidden="true" />
			<AlertDescription class="flex flex-wrap items-center justify-between gap-3">
				โหลดข้อมูลของบริจาคไม่สำเร็จ
				{@render retry()}
			</AlertDescription>
		</Alert>
	{:else}
		<div class="flex flex-col gap-4" role="status" aria-label="กำลังโหลด">
			<div class="grid grid-cols-[repeat(auto-fit,minmax(min(210px,100%),1fr))] gap-4">
				{#each ['a', 'b', 'c', 'd', 'e'] as card (card)}
					<Skeleton class="h-32 rounded-xl" />
				{/each}
			</div>
			<div class="flex flex-wrap gap-4">
				<Skeleton class="h-96 flex-[1_1_380px] rounded-xl" />
				<Skeleton class="h-96 flex-[1_1_380px] rounded-xl" />
			</div>
			<div class="flex flex-wrap gap-4">
				<Skeleton class="h-80 flex-[7_1_560px] rounded-xl" />
				<Skeleton class="h-80 flex-[5_1_380px] rounded-xl" />
			</div>
		</div>
	{/if}
</div>
