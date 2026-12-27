<script lang="ts">
	import { buttonVariants } from '$lib/components/ui/button/index.js';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import { formatThaiDateTime } from '$lib/utils/date';
	import type { OverviewSlip } from '../domain/donation-overview';
	import DialogHeader from './donation-overview-dialog-header.svelte';
	import {
		CHANNEL_LABELS,
		appointmentLabel,
		phoneLabel,
		type LineName
	} from './donation-overview-view';

	interface Props {
		/** The slip to show; `null` = closed. */
		slip: OverviewSlip | null;
		today: string;
		lineName: LineName;
		onClose: () => void;
	}

	let { slip, today, lineName, onClose }: Props = $props();

	const donor = $derived(slip?.donorName || 'ผู้ไม่ระบุชื่อ');
	const rows = $derived(
		slip
			? [
					{ label: 'ผู้บริจาค', value: donor },
					{ label: 'ติดต่อ', value: phoneLabel(slip.donorPhone) },
					{ label: 'ทะเบียนรถ', value: slip.vehiclePlate ?? '—' },
					{ label: 'ช่องทาง', value: CHANNEL_LABELS[slip.channel] ?? slip.channel },
					{ label: 'นัดส่ง', value: appointmentLabel(slip.appointment, today) },
					{ label: 'จุดรับ', value: slip.points.join(' และ ') },
					{ label: 'แจ้งเมื่อ', value: formatThaiDateTime(slip.declaredAt) },
					{ label: 'หมายเหตุ', value: slip.note ?? '—' }
				]
			: []
	);
</script>

<Dialog.Root bind:open={() => slip !== null, (open) => !open && onClose()}>
	<Dialog.Content
		class="top-4 flex max-h-[calc(100dvh-2rem)] translate-y-0 flex-col gap-4 overflow-y-auto rounded-2xl bg-white p-6 text-base text-slate-700 tabular-nums shadow-md ring-0 sm:top-24 sm:max-h-[calc(100dvh-7rem)] sm:max-w-[560px] [&>[data-slot=dialog-close]]:hidden"
	>
		{#if slip}
			<DialogHeader description="รายละเอียดรายการบริจาค · {slip.ref}" title="ใบบริจาคของ {donor}" />
			<dl class="flex flex-col">
				{#each rows as row (row.label)}
					<div class="flex flex-wrap gap-x-4 gap-y-0.5 border-t border-slate-100 py-2.5 text-sm">
						<dt class="flex-[0_0_140px] text-slate-500">{row.label}</dt>
						<dd class="min-w-0 flex-[1_1_200px] font-medium break-words text-slate-900">
							{row.value}
						</dd>
					</div>
				{/each}
			</dl>
			<div class="rounded-lg border border-slate-200 px-3 py-1 text-sm">
				<h3 class="py-2 font-semibold text-slate-900">รายการของในใบนี้</h3>
				<ul>
					<!-- A slip may list the same item twice: a line has no id of its own. -->
					{#each slip.items.map((line, no) => ({ line, no })) as { line, no } (no)}
						<li class="flex justify-between gap-3 border-t border-slate-100 py-2">
							<span class="min-w-0 break-words">{lineName(line)}</span>
							<span class="shrink-0 font-bold text-slate-900">{line.qty} {line.unit}</span>
						</li>
					{/each}
				</ul>
			</div>
			<div class="flex justify-end">
				<Dialog.Close
					class={buttonVariants({
						variant: 'outline',
						class:
							'h-11 rounded-lg border-slate-300 bg-white px-5 text-sm font-semibold text-slate-700'
					})}
				>
					ปิด
				</Dialog.Close>
			</div>
		{/if}
	</Dialog.Content>
</Dialog.Root>
