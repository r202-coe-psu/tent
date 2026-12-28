<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import CircleMinus from '@lucide/svelte/icons/circle-minus';
	import { ZONE_TYPE_LABELS, type ZoneType } from '$lib/features/shelters';
	import { latestScreeningByEvacuee, recommendZoneKind } from '../../domain/intake-pipeline';
	import {
		formatPersonName,
		planHouseholdZoneMove,
		type Evacuee,
		type Screening
	} from '../../domain/people';
	import HouseholdChip from './household-chip.svelte';
	import HouseholdDialog from './household-dialog.svelte';
	import {
		EMPTY_HINT,
		PRIMARY_BUTTON,
		SECONDARY_BUTTON,
		skipReasonText,
		zoneText
	} from './household-profile-display';

	interface Zone {
		code: string;
		name?: string;
		type?: string;
		status?: string;
		capacity?: number | null;
	}

	let {
		members,
		zones,
		occupants,
		screenings,
		busy,
		error,
		onClose,
		onMove
	}: {
		members: Evacuee[];
		zones: Zone[];
		/** People staying per zone code. */
		occupants: Record<string, number>;
		/** `undefined` until loaded: nothing is recommended without knowing who needs quarantine. */
		screenings: Screening[] | undefined;
		busy: boolean;
		error: string;
		onClose: () => void;
		onMove: (zone: string) => void;
	} = $props();

	let target = $state('');
	const openZones = $derived(zones.filter((zone) => zone.status !== 'closed'));
	const plan = $derived(planHouseholdZoneMove(members, target || undefined));

	const latestScreenings = $derived(latestScreeningByEvacuee(screenings ?? []));
	const kinds = $derived(
		planHouseholdZoneMove(members).movers.map((person) => {
			const screening = latestScreenings.get(person._id);
			return {
				person,
				kind: recommendZoneKind(person, {
					symptoms: screening?.symptoms,
					triage: screening?.triage_level
				})
			};
		})
	);
	const quarantined = $derived(kinds.filter(({ kind }) => kind === 'quarantine'));
	/**
	 * One zone for the whole family, so one person who needs the vulnerable zone decides it. Someone
	 * who needs quarantine gets a zone of their own, so then no zone suits everyone.
	 */
	const recommendedType = $derived(
		!screenings || quarantined.length > 0
			? null
			: kinds.some(({ kind }) => kind === 'vulnerable')
				? 'vulnerable'
				: 'general'
	);
	const hasRecommended = $derived(openZones.some(isRecommended));

	function isRecommended(zone: Zone): boolean {
		return (zone.type || 'general') === recommendedType;
	}

	function capacityText(zone: Zone): string {
		const count = occupants[zone.code] ?? 0;
		const used = zone.capacity ? `${count} / ${zone.capacity} คน` : `${count} คน`;
		return `${ZONE_TYPE_LABELS[(zone.type || 'general') as ZoneType] ?? zone.type} · ${used}`;
	}
</script>

<HouseholdDialog
	title="ย้ายโซน"
	description="ย้ายเฉพาะสมาชิกที่พักอยู่ในศูนย์ และบันทึกเป็นประวัติการย้ายของแต่ละคน"
	titleId="household-zone-title"
	widthClass="max-w-[640px]"
	{busy}
	{error}
	{onClose}
>
	<div class="flex flex-col gap-2">
		<p class="m-0 text-[15px] font-semibold text-[#0F172A]">เลือกโซนปลายทาง</p>
		{#if openZones.length === 0}
			<p class={EMPTY_HINT}>ศูนย์นี้ยังไม่มีโซนที่เปิดใช้งาน</p>
		{:else if !screenings}
			<p role="status" class="m-0 text-sm text-amber-900">
				ยังไม่มีผลคัดกรองให้ตรวจ จึงบอกไม่ได้ว่ามีใครควรแยกโซนหรือไม่
			</p>
		{:else if quarantined.length > 0}
			<p
				role="status"
				class="m-0 rounded-[10px] border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900"
			>
				ไม่ควรย้ายทั้งครอบครัวไปโซนเดียวกัน ควรจัดโซนแยกให้
				{quarantined.map(({ person }) => formatPersonName(person)).join(', ')} ที่หน้าจัดโซน
			</p>
		{:else if recommendedType && !hasRecommended}
			<p class="m-0 text-sm text-amber-900">
				แนะนำโซน{ZONE_TYPE_LABELS[recommendedType]} แต่ตอนนี้ไม่มีโซนประเภทนี้เปิดอยู่
			</p>
		{/if}
		<div class="grid grid-cols-1 gap-2.5 min-[641px]:grid-cols-2">
			{#each openZones as zone (zone.code)}
				{@const selected = zone.code === target}
				<button
					type="button"
					aria-pressed={selected}
					disabled={busy}
					onclick={() => (target = zone.code)}
					class={[
						'flex min-h-16 min-w-0 cursor-pointer items-center justify-between gap-2 rounded-[10px] border-2 px-3.5 py-2.5 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none disabled:opacity-60',
						selected
							? 'border-[#0A2647] bg-[#F0F4F8]'
							: 'border-[#CBD5E1] bg-white hover:bg-slate-50'
					]}
				>
					<span class="flex min-w-0 flex-col">
						<span class="font-bold break-words text-[#0F172A]">{zoneText(zone.code, zones)}</span>
						<span class="text-sm text-[#475569] tabular-nums">{capacityText(zone)}</span>
					</span>
					<span class="flex shrink-0 items-center gap-2">
						{#if isRecommended(zone)}<HouseholdChip label="แนะนำ" tone="teal" />{/if}
						{#if selected}<Check class="size-5 text-[#0A2647]" />{/if}
					</span>
				</button>
			{/each}
		</div>
	</div>
	<div class="grid grid-cols-1 items-start gap-2.5 min-[641px]:grid-cols-2">
		<div class="rounded-[10px] border border-emerald-200 bg-emerald-50 px-3.5 py-3">
			<p class="m-0 flex items-center gap-1.5 text-[15px] font-bold text-emerald-900">
				<CircleCheck class="size-[18px] shrink-0" />
				จะย้าย {plan.movers.length} คน
			</p>
			<ul class="m-0 mt-1 list-disc pl-6 text-[15px] text-[#0F172A]">
				{#each plan.movers as person (person._id)}
					<li class="break-words">{formatPersonName(person)}</li>
				{/each}
			</ul>
		</div>
		{#if plan.skipped.length > 0}
			<div class="rounded-[10px] border border-amber-200 bg-amber-50 px-3.5 py-3">
				<p class="m-0 flex items-center gap-1.5 text-[15px] font-bold text-amber-900">
					<CircleMinus class="size-[18px] shrink-0" />
					ข้าม {plan.skipped.length} คน
				</p>
				<ul class="m-0 mt-1 list-disc pl-6 text-[15px] text-[#0F172A]">
					{#each plan.skipped as { evacuee, reason } (evacuee._id)}
						<li class="break-words">
							{formatPersonName(evacuee)}
							<span class="block text-sm text-amber-900">{skipReasonText(reason)}</span>
						</li>
					{/each}
				</ul>
			</div>
		{/if}
	</div>
	{#snippet footer()}
		<button type="button" class={SECONDARY_BUTTON} disabled={busy} onclick={onClose}>ยกเลิก</button>
		<button
			type="button"
			class={PRIMARY_BUTTON}
			disabled={busy || !target || plan.movers.length === 0}
			onclick={() => onMove(target)}
		>
			{#if busy}
				กำลังย้าย...
			{:else if !target}
				เลือกโซนก่อน
			{:else if plan.movers.length === 0}
				ไม่มีคนที่ต้องย้าย
			{:else}
				ย้าย {plan.movers.length} คนไป{zoneText(target, zones)}
			{/if}
		</button>
	{/snippet}
</HouseholdDialog>
