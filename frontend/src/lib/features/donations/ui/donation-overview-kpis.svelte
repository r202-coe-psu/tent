<script lang="ts">
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import CircleCheckBig from '@lucide/svelte/icons/circle-check-big';
	import Gift from '@lucide/svelte/icons/gift';
	import Inbox from '@lucide/svelte/icons/inbox';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import type { DonationOverview } from '../domain/donation-overview';
	import { attendanceShares, waitLabel } from './donation-overview-view';

	let { overview }: { overview: DonationOverview } = $props();

	const NEUTRAL = 'border-slate-200';
	const WARN = 'border-amber-200';

	type Card = {
		id: string;
		label: string;
		value: string | number;
		unit: string;
		hint: string;
		icon: typeof Gift;
		color: string;
		border: string;
	};

	const receivedHint = $derived.by(() => {
		const { slips, lines, donors } = overview.receivedToday;
		if (slips === 0) return 'ยังไม่มีของเข้าวันนี้';
		return `${lines} รายการ จาก ${donors > 0 ? `${donors} ผู้บริจาค` : 'คลังกลาง'}`;
	});

	const cards = $derived.by<Card[]>(() => {
		const { pendingReview, receivedToday, openNeeds, statuses, generatedAt } = overview;
		const shares = attendanceShares(overview.attendance);
		return [
			{
				id: 'pending',
				label: 'รอประเมิน',
				value: pendingReview.count,
				unit: 'รายการ',
				hint: pendingReview.oldestDeclaredAt
					? `ต้องดู · รอนานสุด ${waitLabel(pendingReview.oldestDeclaredAt, generatedAt)}`
					: 'ไม่มีใบที่รอ',
				icon: TriangleAlert,
				color: 'text-amber-600',
				border: pendingReview.count > 0 ? WARN : NEUTRAL
			},
			{
				id: 'received',
				label: 'รับจริงวันนี้',
				value: receivedToday.slips,
				unit: 'ใบ',
				hint: receivedHint,
				icon: Gift,
				color: 'text-domain-donation-strong',
				border: NEUTRAL
			},
			{
				id: 'attendance',
				label: 'นัดแล้วมาจริง',
				value: shares ? `${shares.came}%` : '–',
				unit: '',
				hint: shares
					? `ไม่มาตามนัด ${shares.noShow}% · ยกเลิก ${shares.cancelled}%`
					: 'ยังไม่มีใบที่ถึงกำหนด',
				icon: CircleCheckBig,
				color: 'text-green-600',
				border: shares ? 'border-emerald-200' : NEUTRAL
			},
			{
				id: 'needs',
				label: 'ความต้องการที่ยังขาด',
				value: openNeeds.count,
				unit: 'รายการ',
				hint:
					openNeeds.count === 0
						? 'ไม่มีรายการที่ยังขาด'
						: openNeeds.critical > 0
							? `ต้องดู · เร่งด่วน ${openNeeds.critical} รายการ`
							: 'ไม่มีรายการเร่งด่วน',
				icon: CircleAlert,
				color: 'text-amber-600',
				border: openNeeds.count > 0 ? WARN : NEUTRAL
			},
			{
				id: 'refused',
				label: 'ปฏิเสธ / ส่งต่อ',
				value: statuses.rejected + statuses.redirected,
				unit: 'ใบ',
				hint: `ปฏิเสธ ${statuses.rejected} · ส่งต่อศูนย์อื่น ${statuses.redirected}`,
				icon: Inbox,
				color: 'text-slate-600',
				border: NEUTRAL
			}
		];
	});
</script>

<section
	aria-label="ตัวเลขหลัก"
	class="grid grid-cols-[repeat(auto-fit,minmax(min(210px,100%),1fr))] gap-4"
>
	{#each cards as card (card.id)}
		<article data-kpi={card.id} class="rounded-xl border bg-white p-4 shadow-2xs {card.border}">
			<div class="flex items-center justify-between gap-2">
				<h3 class="text-sm font-semibold text-slate-700">{card.label}</h3>
				<card.icon class="size-5 shrink-0 {card.color}" aria-hidden="true" />
			</div>
			<p class="mt-2 text-3xl leading-tight font-bold text-slate-900">
				{card.value}{#if card.unit}<span class="ml-1.5 text-sm font-medium text-slate-500"
						>{card.unit}</span
					>{/if}
			</p>
			<p class="mt-0.5 text-sm text-slate-500">{card.hint}</p>
		</article>
	{/each}
</section>
