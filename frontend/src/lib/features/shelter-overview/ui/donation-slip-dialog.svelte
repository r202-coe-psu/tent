<script lang="ts">
	import type { DonationSlip } from '../domain/donations';
	import OverviewDialog from './overview-dialog.svelte';

	let { slip, onclose }: { slip: DonationSlip; onclose: () => void } = $props();

	const facts = $derived([
		['เวลานัด', slip.when],
		['ผู้บริจาค', slip.donorName],
		...(slip.donorPhone ? [['เบอร์โทร', slip.donorPhone]] : []),
		['วิธีส่ง', slip.delivery]
	]);
</script>

<OverviewDialog
	title="ใบบริจาค {slip.ref}"
	description="ชื่อและเบอร์ปิดบางส่วน ดูข้อมูลเต็มได้ที่หน้าของบริจาค"
	href="/back-office/stock-donations"
	linkLabel="ไปหน้าของบริจาค"
	{onclose}
>
	<dl class="grid gap-3 text-sm sm:grid-cols-2">
		{#each facts as [label, value] (label)}
			<div>
				<dt class="text-slate-600">{label}</dt>
				<dd class="font-semibold text-slate-900 tabular-nums">{value}</dd>
			</div>
		{/each}
	</dl>
	<h3 class="mt-4 text-sm font-semibold text-slate-700">รายการที่ยังไม่ได้รับ</h3>
	<ul class="mt-1 divide-y divide-slate-200">
		<!-- eslint-disable-next-line svelte/require-each-key -- lines have no id and never change here -->
		{#each slip.items as item}
			<li class="flex flex-wrap justify-between gap-x-4 gap-y-0.5 py-2 text-sm">
				<div class="min-w-0">
					<p class="font-medium break-words text-slate-900">{item.name}</p>
					<p class="text-slate-600">{item.point}</p>
				</div>
				<p class="text-slate-900 tabular-nums">{item.qty} {item.unit}</p>
			</li>
		{/each}
	</ul>
</OverviewDialog>
