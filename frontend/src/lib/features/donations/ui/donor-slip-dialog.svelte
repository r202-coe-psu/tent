<script lang="ts">
	import type { Snippet } from 'svelte';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import { formatQty } from '$lib/utils/qty';
	import { formatThaiDateTime } from '$lib/utils/date';
	import { donorSlipLabel, type DonorItemOutcome, type DonorSlip } from '../domain/donor-profile';
	import { deliveryMethodLabel, vehicleLabel } from '../domain/tracking';
	import DonorSlipBadge from './donor-slip-badge.svelte';
	import { donorDueText } from './donor-profile-text';

	let {
		slip = $bindable(null),
		unitLabel
	}: { slip?: DonorSlip | null; unitLabel: (unit: string) => string } = $props();

	const OUTCOME: Record<DonorItemOutcome, { label: string; tone: string }> = {
		received: { label: 'รับแล้ว', tone: 'text-emerald-800' },
		waiting: { label: 'รอนำส่ง', tone: 'text-amber-800' },
		refused: { label: 'ไม่รับ', tone: 'text-red-800' }
	};
</script>

{#snippet field(label: string, value: Snippet | string)}
	<div class="grid gap-0.5 py-2.5 sm:grid-cols-[9rem_1fr] sm:gap-3">
		<dt class="text-sm text-slate-500">{label}</dt>
		<dd class="text-base font-medium break-words text-slate-900">
			{#if typeof value === 'string'}{value}{:else}{@render value()}{/if}
		</dd>
	</div>
{/snippet}

<Dialog.Root bind:open={() => slip !== null, (open) => !open && (slip = null)}>
	<Dialog.Content class="max-h-[85dvh] overflow-y-auto sm:max-w-xl">
		{#if slip}
			{@const due = donorDueText(slip)}
			<Dialog.Header>
				<Dialog.Title class="flex flex-wrap items-center gap-2.5 text-lg font-bold">
					ใบ {donorSlipLabel(slip)}
					<DonorSlipBadge status={slip.status} />
				</Dialog.Title>
				<Dialog.Description>รายละเอียดใบบริจาค</Dialog.Description>
			</Dialog.Header>

			{#snippet lines()}
				<ul class="space-y-1">
					{#each slip?.lines ?? [] as line, i (i)}
						<li>
							{line.name}
							<span class="tabular-nums">{formatQty(line.qty)}</span>
							{unitLabel(line.unit)}
							{#if line.outcome}
								<span class="text-sm {OUTCOME[line.outcome].tone}">
									({OUTCOME[line.outcome].label})
								</span>
							{/if}
						</li>
					{:else}
						<li>—</li>
					{/each}
				</ul>
			{/snippet}

			<dl class="divide-y divide-slate-200">
				{@render field('ชื่อในใบ', slip.donor_name ?? 'ไม่ระบุชื่อ')}
				{@render field('ศูนย์', slip.shelter_name)}
				{@render field('รายการ', lines)}
				{#if slip.reject_reason}{@render field('เหตุผลที่ไม่รับ', slip.reject_reason)}{/if}
				{#if slip.delivery_method}
					{@render field('วิธีส่ง', deliveryMethodLabel(slip.delivery_method))}
				{/if}
				{#if slip.vehicle}{@render field('ประเภทรถ', vehicleLabel(slip.vehicle))}{/if}
				{#if slip.vehicle_plate}{@render field('ทะเบียนรถ', slip.vehicle_plate)}{/if}
				{#if slip.pickup_address}{@render field('ที่อยู่ให้ไปรับ', slip.pickup_address)}{/if}
				{#if due}{@render field(due.label, due.text)}{/if}
				{@render field('วันที่จอง', formatThaiDateTime(slip.declared_at) || '—')}
				{#if slip.received_at}
					{@render field('วันที่รับ', formatThaiDateTime(slip.received_at))}
				{/if}
			</dl>
		{/if}
	</Dialog.Content>
</Dialog.Root>
