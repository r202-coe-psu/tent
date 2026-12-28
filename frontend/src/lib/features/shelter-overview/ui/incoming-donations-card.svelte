<script lang="ts">
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import { resolve } from '$app/paths';
	import type { PendingDonationRow } from '$lib/features/donations';
	import type { SectionState } from '../application/overview.svelte';
	import type { IncomingDonations } from '../domain/donations';
	import SectionBody from './section-body.svelte';
	import { CARD, SECTION_TITLE, TEXT_LINK } from './styles';

	let {
		state,
		onshow
	}: {
		state: SectionState<IncomingDonations>;
		onshow: (row: PendingDonationRow) => void;
	} = $props();
</script>

<section class={CARD}>
	<h2 class={SECTION_TITLE}>ของบริจาคที่กำลังมา</h2>
	<p class="text-sm text-slate-600">อนุมัติแล้ว นัดเร็วที่สุด 3 ใบ</p>
	<SectionBody {state} skeletonClass="h-40">
		{#snippet children({ nearest, moreCount })}
			{#if nearest.length === 0}
				<p class="mt-3 text-sm text-slate-600">ไม่มีของที่นัดส่ง</p>
			{:else}
				<ul class="mt-2 divide-y divide-slate-200">
					{#each nearest as donation (donation.row)}
						<li class="flex items-center justify-between gap-3 py-2.5">
							<div class="min-w-0">
								<p class="text-sm font-semibold text-slate-900 tabular-nums">{donation.when}</p>
								<p class="text-sm break-words text-slate-600">
									{donation.pointLabel} · {donation.itemCount} รายการ
								</p>
							</div>
							<button
								type="button"
								class="{TEXT_LINK} shrink-0 px-2"
								aria-label="ดูใบบริจาค {donation.ref}"
								onclick={() => onshow(donation.row)}
							>
								ดูใบบริจาค
							</button>
						</li>
					{/each}
				</ul>
				{#if moreCount > 0}
					<p class="mt-2 text-sm text-slate-600 tabular-nums">
						และอีก {moreCount.toLocaleString('th-TH')} ใบ
					</p>
				{/if}
			{/if}
		{/snippet}
	</SectionBody>
	<a href={resolve('/back-office/stock-donations')} class={TEXT_LINK}>
		ดูของบริจาคทั้งหมด
		<ChevronRight class="h-4 w-4" aria-hidden="true" />
	</a>
</section>
