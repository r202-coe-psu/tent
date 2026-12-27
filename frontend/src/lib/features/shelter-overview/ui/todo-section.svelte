<script lang="ts">
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import type { ShelterOverview } from '../application/overview.svelte';
	import { ageLabel, durationLabel, type TodoAreaKey } from '../domain/todo';
	import GroupBar from './group-bar.svelte';
	import SectionBody from './section-body.svelte';
	import StatusBadge from './status-badge.svelte';
	import { CARD_TITLE, SECTION_TITLE, TEXT_LINK, TONE_BORDER, TONED_CARD } from './styles';

	let {
		areas,
		now,
		onshow
	}: { areas: ShelterOverview['todo']; now: number; onshow: (key: TodoAreaKey) => void } = $props();

	/** Areas whose tasks are named by a document number, which says nothing on the card. */
	const NUMBERED: readonly TodoAreaKey[] = ['donations', 'tickets'];
	const num = (value: number) => value.toLocaleString('th-TH');
</script>

<section>
	<div class="flex flex-wrap items-baseline justify-between gap-x-4">
		<h2 class={SECTION_TITLE}>ต้องจัดการ</h2>
		<p class="text-sm text-slate-600">แดง = ค้างเกินเกณฑ์</p>
	</div>
	<div class="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
		{#each areas as { key, name, state } (key)}
			{@const tone =
				state.status !== 'ready' || state.data.total === 0
					? 'ok'
					: state.data.overdue > 0
						? 'critical'
						: 'warning'}
			<article class="{TONED_CARD} {TONE_BORDER[tone]} flex flex-col">
				<div class="flex min-h-6 flex-wrap items-center justify-between gap-2">
					<h3 class={CARD_TITLE}>{name}</h3>
					{#if state.status === 'ready' && state.data.overdue > 0}
						<StatusBadge tone="critical" label="เกินเกณฑ์ {num(state.data.overdue)}" />
					{/if}
				</div>
				<SectionBody {state}>
					{#snippet children(area)}
						{#if area.total === 0}
							<p class="mt-3 text-sm text-slate-600">ไม่มีงานค้าง</p>
						{:else}
							{@const oldest = area.tasks.find((task) => task.since !== null)}
							<p class="mt-2 flex items-baseline gap-2">
								<span class="text-3xl font-bold text-[#0A2647] tabular-nums">{num(area.total)}</span
								>
								<span class="text-sm text-slate-600">{area.unit}</span>
							</p>
							<!-- Always two lines from sm up, so the bars of cards side by side share a baseline. -->
							<div class="mt-1 text-sm text-slate-700 sm:min-h-10">
								{#if oldest?.since && NUMBERED.includes(key)}
									<p>ค้างนานสุด {durationLabel(now - oldest.since)}</p>
								{:else if oldest}
									<p class="truncate" title={oldest.title}>{oldest.title}</p>
									<p class="truncate">{ageLabel(oldest.since, now)}</p>
								{/if}
							</div>
							{@const max = Math.max(...area.groups.map((group) => group.count))}
							<dl class="mt-3 flex text-center">
								{#each area.groups as group (group.key)}
									{@const late = group.overdue > 0}
									<div class="flex min-w-0 flex-1 flex-col">
										<dt
											class="order-2 px-1 pt-1.5 text-xs break-words {late
												? 'font-semibold text-red-700'
												: 'text-slate-700'}"
										>
											{group.label}
										</dt>
										<dd><GroupBar {group} {max} class="h-28 max-w-10" /></dd>
									</div>
								{/each}
							</dl>
							<div class="mt-auto pt-1 text-right">
								<button
									type="button"
									class={TEXT_LINK}
									aria-label="ดูงาน{area.name}"
									onclick={() => onshow(key)}
								>
									ดูงาน
									<ChevronRight class="h-4 w-4" aria-hidden="true" />
								</button>
							</div>
						{/if}
					{/snippet}
				</SectionBody>
			</article>
		{/each}
	</div>
</section>
