<script lang="ts">
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import { MEAL_PERIOD_LABELS } from '$lib/features/kitchen';
	import type { ShelterOverview } from '../application/overview.svelte';
	import type { OccupancyLevel } from '../domain/occupancy-card';
	import CardHint from './card-hint.svelte';
	import SectionBody from './section-body.svelte';
	import StatusBadge from './status-badge.svelte';
	import {
		CARD_TITLE,
		TEXT_LINK,
		TONE_BORDER,
		TONE_FILL,
		TONED_CARD,
		type HintRow,
		type Tone
	} from './styles';

	let { overview, onshowgaps }: { overview: ShelterOverview; onshowgaps: () => void } = $props();

	const PEOPLE_LEVEL: Record<OccupancyLevel, { tone: Tone; label: string }> = {
		normal: { tone: 'ok', label: 'ปกติ' },
		warning: { tone: 'warning', label: 'ต้องดู' },
		full: { tone: 'critical', label: 'เต็ม' },
		unknown: { tone: 'muted', label: 'ไม่มีข้อมูลความจุ' }
	};
	const HINTS = {
		ผู้เข้าพัก: [
			{ term: 'ผู้เข้าพัก', detail: 'เข้าพักแล้ว + ยืนยันถึงโซนแล้ว + ออกชั่วคราว' },
			{ term: 'รอเข้าพัก', detail: 'ลงทะเบียนที่ตู้ + รายงานตัวแล้วรอจัดโซน' },
			{ term: 'ว่าง', detail: 'ความจุ − ผู้เข้าพัก − รอเข้าพัก' },
			{
				term: 'ไม่รวม',
				detail: 'ลงทะเบียนล่วงหน้า (ยังไม่กันที่ให้), ย้ายศูนย์, ออกจากศูนย์แล้ว, เสียชีวิต'
			}
		],
		มื้ออาหาร: [
			{ term: 'จำนวนชุด', detail: 'ผลรวมทุกเมนูที่ครัววางแผนไว้ในมื้อถัดไปของวันนี้' },
			{
				term: 'เมื่อครัวบันทึกผลทุกมื้อแล้ว',
				detail: 'แสดงจำนวนที่ทำได้จริงของมื้อล่าสุด'
			},
			{ term: 'ขาด', detail: 'เป้าหมายของมื้อ − จำนวนชุด' },
			{ term: 'ไม่รวม', detail: 'ของว่าง' }
		],
		อาสาสมัครวันนี้: [
			{
				term: 'จำนวนคน',
				detail: 'รับกะแล้ว + รอเข้ากะ + กำลังปฏิบัติหน้าที่ + เสร็จงานแล้ว ของทุกกะที่เริ่มวันนี้'
			},
			{ term: 'ขาด', detail: 'จำนวนที่ต้องการ − จำนวนคน คิดแยกทีละกะ' },
			{
				term: 'ไม่รวม',
				detail: 'งานที่เสนอแล้วรอตอบรับ, ยกเลิก, ไม่มา, คนที่เกินจำนวนของกะ และเจ้าหน้าที่'
			}
		]
	} satisfies Record<string, HintRow[]>;
	const shortLevel = (short: number) => (short > 0 ? PEOPLE_LEVEL.warning : PEOPLE_LEVEL.normal);
	/** No level while a card loads, fails or has nothing to judge: no badge, neutral border. */
	const peopleLevel = $derived(
		overview.people.status === 'ready' ? PEOPLE_LEVEL[overview.people.data.level] : undefined
	);
	const mealLevel = $derived(
		overview.meal.status === 'ready' && overview.meal.data.kind !== 'none'
			? shortLevel(overview.meal.data.short)
			: undefined
	);
	const volunteerLevel = $derived(
		overview.volunteers.status === 'ready' && overview.volunteers.data.need > 0
			? shortLevel(overview.volunteers.data.short)
			: undefined
	);
	const num = (value: number) => value.toLocaleString('th-TH');
	const share = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0);
</script>

{#snippet head(title: keyof typeof HINTS, level?: { tone: Tone; label: string })}
	<div class="flex min-h-6 flex-wrap items-center justify-between gap-x-1 gap-y-2">
		<h3 class={CARD_TITLE}>{title}</h3>
		{#if level}<StatusBadge {...level} />{/if}
	</div>
{/snippet}

{#snippet hint(title: keyof typeof HINTS)}
	<CardHint {title} rows={HINTS[title]} />
{/snippet}

{#snippet figure(value: number, of: string, percent: number | null, tone: Tone)}
	<p class="mt-2 flex flex-wrap items-baseline gap-x-2">
		<span class="text-3xl font-bold text-[#0A2647] tabular-nums">{num(value)}</span>
		<span class="text-sm text-slate-600 tabular-nums">{of}</span>
	</p>
	{#if percent !== null}
		<div class="mt-2 h-2 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
			<div
				class="h-full rounded-full {TONE_FILL[tone]}"
				style:width="{Math.min(100, percent)}%"
			></div>
		</div>
	{/if}
{/snippet}

<div class="grid gap-3 md:grid-cols-3">
	<article class="{TONED_CARD} {TONE_BORDER[peopleLevel?.tone ?? 'ok']} relative">
		{@render head('ผู้เข้าพัก', peopleLevel)}
		<SectionBody state={overview.people}>
			{#snippet children(card)}
				{@render figure(
					card.staying,
					card.capacity === null ? 'คน' : `/ ${num(card.capacity)} คน`,
					card.percent,
					PEOPLE_LEVEL[card.level].tone
				)}
				{#if card.free !== null}
					<p class="mt-2 text-sm text-slate-700 tabular-nums">ว่าง {num(card.free)} ที่</p>
				{/if}
				{#if card.held > 0}
					<p class="mt-1 text-sm text-slate-600 tabular-nums">
						รอเข้าพัก กันที่ไว้แล้ว {num(card.held)} คน
					</p>
				{/if}
				<p class="mt-1 text-sm text-slate-600 tabular-nums">
					ลงทะเบียนล่วงหน้า {num(card.preRegistered)} คน
				</p>
			{/snippet}
		</SectionBody>
		{@render hint('ผู้เข้าพัก')}
	</article>

	<article class="{TONED_CARD} {TONE_BORDER[mealLevel?.tone ?? 'ok']} relative">
		{@render head('มื้ออาหาร', mealLevel)}
		<SectionBody state={overview.meal}>
			{#snippet children(card)}
				{#if card.kind === 'none'}
					<p class="mt-3 text-sm text-slate-600">ยังไม่มีแผนมื้อวันนี้</p>
				{:else}
					{@render figure(
						card.quantity,
						`/ ${num(card.target)} ชุด`,
						share(card.quantity, card.target),
						shortLevel(card.short).tone
					)}
					<p class="mt-2 text-sm text-slate-700">
						{MEAL_PERIOD_LABELS[card.meal]}{card.kind === 'served' ? ' · ทำได้จริง' : ''}
					</p>
					<p class="mt-1 text-sm text-slate-600 tabular-nums">
						{card.short > 0 ? `ขาด ${num(card.short)} ชุด` : 'ครบตามเป้าหมาย'}
					</p>
				{/if}
			{/snippet}
		</SectionBody>
		{@render hint('มื้ออาหาร')}
	</article>

	<article class="{TONED_CARD} {TONE_BORDER[volunteerLevel?.tone ?? 'ok']} relative">
		{@render head('อาสาสมัครวันนี้', volunteerLevel)}
		<SectionBody state={overview.volunteers}>
			{#snippet children(card)}
				{#if card.need === 0}
					<p class="mt-3 text-sm text-slate-600">วันนี้ไม่มีกะงาน</p>
				{:else}
					{@render figure(
						card.have,
						`/ ${num(card.need)} คน`,
						share(card.have, card.need),
						shortLevel(card.short).tone
					)}
					{#if card.short > 0}
						<p class="mt-2 text-sm text-slate-700 tabular-nums">ขาด {num(card.short)} คน</p>
						<button type="button" class={TEXT_LINK} onclick={onshowgaps}>
							ดูกะที่ขาดคน
							<ChevronRight class="h-4 w-4" aria-hidden="true" />
						</button>
					{:else}
						<p class="mt-2 text-sm text-slate-700">คนครบทุกกะ</p>
					{/if}
				{/if}
			{/snippet}
		</SectionBody>
		{@render hint('อาสาสมัครวันนี้')}
	</article>
</div>
