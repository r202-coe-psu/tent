<script lang="ts">
	import ClipboardList from '@lucide/svelte/icons/clipboard-list';
	import Eye from '@lucide/svelte/icons/eye';
	import Truck from '@lucide/svelte/icons/truck';
	import UserRound from '@lucide/svelte/icons/user-round';
	import type { Component } from 'svelte';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { formatThaiMediumDate } from '$lib/utils/date';
	import {
		countDonorSlips,
		donorNames,
		donorPlates,
		donorSlipLabel,
		formatDonorPhone,
		incomingDonorSlips,
		isDonorSlipOverdue,
		waitingSlipItems,
		type CountedValue,
		type DonorProfile,
		type DonorSlip
	} from '../domain/donor-profile';
	import { deliveryMethodLabel } from '../domain/tracking';
	import DonorSlipBadge from './donor-slip-badge.svelte';
	import { donorDueText } from './donor-profile-text';

	let {
		profile,
		unitLabel,
		onOpenSlip,
		onShowWaiting
	}: {
		profile: DonorProfile;
		unitLabel: (unit: string) => string;
		onOpenSlip: (slip: DonorSlip) => void;
		onShowWaiting: () => void;
	} = $props();

	/** Slips after the first that are listed in short; the rest are one press away. */
	const COMPACT_MAX = 2;

	const counts = $derived(countDonorSlips(profile.slips));
	const names = $derived(donorNames(profile.slips));
	const plates = $derived(donorPlates(profile.slips));
	const incoming = $derived(incomingDonorSlips(profile.slips));
	const next = $derived(incoming.at(0));
	const later = $derived(incoming.slice(1, 1 + COMPACT_MAX));
	const hidden = $derived(incoming.length - 1 - later.length);
	const newest = $derived(profile.slips.at(0));
	const oldest = $derived(profile.slips.at(-1));

	const kpis = $derived([
		{ label: 'ทั้งหมด', value: counts.total, tone: 'border-slate-200 bg-slate-50 text-slate-900' },
		{
			label: 'รับเข้าคลังแล้ว',
			value: counts.received,
			tone: 'border-emerald-200 bg-emerald-50 text-emerald-800'
		},
		{
			label: 'รอนำส่ง',
			value: counts.waiting,
			tone: 'border-amber-200 bg-amber-50 text-amber-800'
		},
		{ label: 'ไม่รับ', value: counts.refused, tone: 'border-red-200 bg-red-50 text-red-800' }
	]);

	const day = (iso?: string) => (iso ? formatThaiMediumDate(iso) : '—');
</script>

{#snippet heading(Icon: Component<{ class?: string }>, title: string)}
	<h2 class="flex items-center gap-3 text-lg font-bold text-slate-900">
		<span class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-tab-amber-soft">
			<Icon class="size-5 text-tab-amber" />
		</span>
		{title}
	</h2>
{/snippet}

{#snippet field(label: string, values: readonly (string | CountedValue)[])}
	<div class="grid gap-x-3 py-3 @sm:grid-cols-[9rem_1fr]">
		<dt class="text-sm leading-6 text-slate-500">{label}</dt>
		<dd class="min-w-0 text-base font-medium break-words text-slate-900">
			{#each values as value, i (i)}
				<p>
					{#if typeof value === 'string'}
						{value}
					{:else}
						{value.value}
						<span class="text-sm font-normal text-slate-500 tabular-nums">({value.count} ใบ)</span>
					{/if}
				</p>
			{/each}
		</dd>
	</div>
{/snippet}

<div class="space-y-5">
	<section class="rounded-2xl border border-tab-amber-border bg-white p-4 shadow-2xs sm:p-5">
		{@render heading(ClipboardList, 'สรุปใบบริจาค')}
		<dl class="mt-4 grid grid-cols-2 gap-3 @3xl:grid-cols-4">
			{#each kpis as kpi, i (kpi.label)}
				<div class="rounded-xl border p-4 {kpi.tone}">
					<dt class="text-sm font-medium text-slate-700">{kpi.label}</dt>
					<dd class="mt-1 text-3xl font-bold tabular-nums">
						{kpi.value}<span class="ml-2 text-sm font-normal text-slate-600">ใบ</span>
					</dd>
					{#if i === 0 && counts.closed > 0}
						<dd class="mt-1 text-sm text-slate-600">
							รวมยกเลิก / หมดอายุ / ส่งต่อ <span class="tabular-nums">{counts.closed}</span> ใบ
						</dd>
					{/if}
				</div>
			{/each}
		</dl>
	</section>

	<div class="grid gap-5 @4xl:grid-cols-2">
		<section class="rounded-2xl border border-tab-amber-border bg-white p-4 shadow-2xs sm:p-5">
			{@render heading(UserRound, 'ข้อมูลผู้บริจาค')}
			<dl class="mt-2 divide-y divide-slate-200">
				{@render field('ชื่อล่าสุดที่ใช้', names.length ? names.slice(0, 1) : ['ไม่ระบุชื่อ'])}
				{#if names.length > 1}{@render field('ชื่ออื่นที่ใช้เบอร์นี้', names.slice(1))}{/if}
				{@render field('เบอร์โทร', [
					profile.phone ? formatDonorPhone(profile.phone) : 'ไม่ระบุเบอร์โทร'
				])}
				{@render field('อีเมล', [profile.email ?? 'ไม่ระบุอีเมล'])}
				{@render field('ทะเบียนรถ', plates.length ? plates : ['ไม่ระบุทะเบียนรถ'])}
				{@render field('บริจาคครั้งแรก', [day(oldest?.declared_at)])}
				{@render field('บริจาคล่าสุด', [day(newest?.declared_at)])}
			</dl>
		</section>

		<section class="rounded-2xl border border-tab-amber-border bg-white p-4 shadow-2xs sm:p-5">
			<div class="flex flex-wrap items-center justify-between gap-3">
				{@render heading(Truck, 'ใบที่กำลังมาส่ง')}
				{#if incoming.length > 1}
					<Button variant="outline" class="min-h-11" onclick={onShowWaiting}>
						ดูทั้งหมด {incoming.length} ใบ
					</Button>
				{/if}
			</div>

			{#if next}
				{@const due = donorDueText(next)}
				<article class="mt-4 rounded-xl border border-tab-amber-border bg-tab-amber-tint p-4">
					<p class="text-sm font-semibold text-tab-amber">มาถึงก่อน</p>
					<h3 class="mt-0.5 flex flex-wrap items-center gap-2 text-base font-bold text-slate-900">
						{donorSlipLabel(next)}
						<DonorSlipBadge status={next.status} />
						{@render overdue(next)}
					</h3>
					<dl class="divide-y divide-tab-amber-border/60">
						{@render field('รายการ', [waitingSlipItems(next, unitLabel)])}
						{@render field('ศูนย์', [next.shelter_name])}
						{#if next.delivery_method}
							{@render field('วิธีส่ง', [deliveryMethodLabel(next.delivery_method)])}
						{/if}
						{#if next.vehicle_plate}{@render field('ทะเบียนรถ', [next.vehicle_plate])}{/if}
						{@render field(due?.label ?? 'นัดส่ง', [due?.text ?? 'ยังไม่มีนัด'])}
					</dl>
				</article>

				{#if later.length > 0}
					<h3 class="mt-4 text-sm font-semibold text-slate-700">ใบถัดไป</h3>
					<ul class="mt-2 divide-y divide-slate-200 rounded-xl border border-slate-200">
						{#each later as slip (slip.donation_id)}
							{@const due = donorDueText(slip)}
							<li class="flex items-center gap-3 p-3">
								<div class="min-w-0 flex-1 text-sm text-slate-600">
									<p class="flex flex-wrap items-center gap-x-2">
										<span class="font-bold text-slate-900">{donorSlipLabel(slip)}</span>
										<span>{due ? `${due.label} ${due.text}` : 'ยังไม่มีนัด'}</span>
										{@render overdue(slip)}
									</p>
									<p class="mt-0.5 break-words">
										{[
											waitingSlipItems(slip, unitLabel),
											slip.shelter_name,
											slip.delivery_method && deliveryMethodLabel(slip.delivery_method)
										]
											.filter(Boolean)
											.join(' · ')}
									</p>
								</div>
								<Button
									variant="outline"
									class="size-11 shrink-0 p-0"
									aria-label="ดูข้อมูลเพิ่มเติมของใบ {donorSlipLabel(slip)}"
									onclick={() => onOpenSlip(slip)}
								>
									<Eye class="size-4" aria-hidden="true" />
								</Button>
							</li>
						{/each}
					</ul>
					{#if hidden > 0}
						<p class="mt-3 text-center text-sm text-slate-600">
							และอีก <span class="tabular-nums">{hidden}</span> ใบ
						</p>
					{/if}
				{/if}
			{:else}
				<p
					class="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-slate-600"
				>
					ไม่มีใบที่กำลังมาส่ง
				</p>
			{/if}
		</section>
	</div>
</div>

{#snippet overdue(slip: DonorSlip)}
	{#if isDonorSlipOverdue(slip)}
		<Badge variant="outline" class="border-red-200 bg-red-50 text-xs font-semibold text-red-900">
			เลยนัด
		</Badge>
	{/if}
{/snippet}
