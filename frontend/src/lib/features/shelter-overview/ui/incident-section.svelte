<script lang="ts">
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Eye from '@lucide/svelte/icons/eye';
	import { resolve } from '$app/paths';
	import {
		INCIDENT_SEVERITY_LABELS,
		INCIDENT_STATUS_LABELS,
		type IncidentSeverity
	} from '$lib/features/incidents';
	import type { SectionState } from '../application/overview.svelte';
	import {
		OPEN_INCIDENT_STATUSES,
		type IncidentOverview,
		type OpenIncidentStatus
	} from '../domain/incidents';
	import { durationLabel } from '../domain/todo';
	import SectionBody from './section-body.svelte';
	import StatusBadge from './status-badge.svelte';
	import {
		CARD,
		CARD_BUTTON,
		DETAIL_BUTTON,
		SECTION_TITLE,
		TEXT_LINK,
		TONE_FILL,
		type Tone
	} from './styles';

	let { state, now }: { state: SectionState<IncidentOverview>; now: number } = $props();

	const STATUS_LOOK: Record<
		OpenIncidentStatus,
		{ label: string; tone: Tone; frame: string; color: string }
	> = {
		// The incident pages say "รับแจ้งเหตุ"; here the point is that nobody has started on it.
		reported: {
			label: 'ยังไม่ดำเนินการ',
			tone: 'info',
			frame: 'border-sky-200',
			color: 'text-sky-800'
		},
		action_in_progress: {
			label: INCIDENT_STATUS_LABELS.action_in_progress,
			tone: 'warning',
			frame: 'border-amber-200',
			color: 'text-amber-800'
		},
		resolved: {
			label: INCIDENT_STATUS_LABELS.resolved,
			tone: 'ok',
			frame: 'border-emerald-200',
			color: 'text-emerald-800'
		}
	};
	const SEVERITY_BADGE: Record<IncidentSeverity, string> = {
		critical: 'border-red-200 bg-red-50 text-red-900',
		high: 'border-orange-300 bg-orange-50 text-orange-900',
		medium: 'border-amber-200 bg-amber-50 text-amber-900',
		low: 'border-slate-200 bg-slate-100 text-slate-700'
	};
	const STATUS_CARD =
		'flex min-h-24 flex-1 flex-col justify-between gap-2 rounded-xl border bg-white px-4 py-3 shadow-2xs';
	const num = (value: number) => value.toLocaleString('th-TH');
</script>

<section>
	<div class="flex flex-wrap items-baseline justify-between gap-x-4">
		<h2 class={SECTION_TITLE}>เหตุการณ์ในศูนย์</h2>
		{#if state.status === 'ready'}
			<p class="text-sm text-slate-600 tabular-nums">ยังไม่ปิด {num(state.data.open)} เคส</p>
		{/if}
	</div>
	<SectionBody {state} skeletonClass="h-64">
		{#snippet children({ open, counts, top })}
			<div class="mt-3 grid gap-3 lg:grid-cols-[16rem_minmax(0,1fr)]">
				<div class="flex flex-col gap-3 sm:flex-row lg:flex-col">
					{#each OPEN_INCIDENT_STATUSES as status (status)}
						{@const look = STATUS_LOOK[status]}
						{@const count = counts[status]}
						{#snippet content()}
							<span
								class="flex items-center gap-1.5 text-sm font-semibold {count > 0
									? look.color
									: 'text-slate-600'}"
							>
								<span
									class="h-2 w-2 shrink-0 rounded-full {TONE_FILL[count > 0 ? look.tone : 'muted']}"
									aria-hidden="true"
								></span>
								{look.label}
							</span>
							<span class="flex flex-wrap items-baseline justify-between gap-x-2">
								<span class="flex items-baseline gap-1.5">
									<span
										class="text-2xl font-bold tabular-nums {count > 0
											? 'text-slate-900'
											: 'text-slate-500'}">{num(count)}</span
									>
									<span class="text-sm text-slate-600">เคส</span>
								</span>
								{#if count > 0}
									<span
										class="inline-flex items-center gap-1 text-sm font-medium whitespace-nowrap text-[#124481]"
									>
										ดูรายการ
										<ChevronRight class="h-4 w-4" aria-hidden="true" />
									</span>
								{/if}
							</span>
						{/snippet}
						{#if count > 0}
							<a
								href={resolve(`/back-office/incidents?status=${status}`)}
								class="{STATUS_CARD} {look.frame} {CARD_BUTTON} hover:shadow-sm"
							>
								{@render content()}
							</a>
						{:else}
							<div class="{STATUS_CARD} border-slate-200/80">{@render content()}</div>
						{/if}
					{/each}
				</div>

				<div class="{CARD} @container flex flex-col">
					<h3 class="flex flex-wrap items-baseline gap-x-2 text-base font-semibold text-slate-900">
						เหตุการณ์ที่ยังไม่ปิด
						<span class="text-sm font-normal text-slate-600">เรียงลำดับตามความร้ายแรง</span>
					</h3>
					{#if top.length === 0}
						<p class="mt-3 text-sm text-slate-600">ไม่มีเหตุการณ์ที่ยังไม่ปิด</p>
					{:else}
						<ul class="mt-2 flex-1 divide-y divide-slate-200 border-t border-slate-200">
							{#each top as row (row.id)}
								{@const look = STATUS_LOOK[row.status]}
								<li class="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5">
									<div class="basis-full @2xl:basis-20">
										<span
											class="inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold {SEVERITY_BADGE[
												row.severity
											]}"
										>
											{INCIDENT_SEVERITY_LABELS[row.severity]}
										</span>
									</div>
									<div class="min-w-0 basis-full @2xl:flex-1 @2xl:basis-0">
										<p class="text-sm font-semibold break-words text-slate-900">{row.title}</p>
										<p class="text-sm break-words text-slate-600">
											{row.place} · เจ้าของเคส {row.owner}
										</p>
									</div>
									<div
										class="flex flex-1 flex-col items-start gap-1 @md:flex-row @md:items-center @2xl:flex-none"
									>
										<div class="@md:w-34"><StatusBadge tone={look.tone} label={look.label} /></div>
										<p class="text-xs font-medium text-slate-700 tabular-nums @md:w-40 @md:text-sm">
											เปิดมาแล้ว
											<span class="whitespace-nowrap">
												{durationLabel(Math.max(0, now - row.openedAt))}
											</span>
										</p>
									</div>
									<a
										href={resolve(`/back-office/incidents/${encodeURIComponent(row.id)}`)}
										aria-label="ดูรายละเอียด {row.title}"
										class="{DETAIL_BUTTON} shrink-0"
									>
										<Eye class="h-4 w-4" aria-hidden="true" />
										ดูรายละเอียด
									</a>
								</li>
							{/each}
						</ul>
						<a
							href={resolve('/back-office/incidents?status=open')}
							class="{TEXT_LINK} self-start tabular-nums"
						>
							ดูทั้งหมด {num(open)} รายการ
							<ChevronRight class="h-4 w-4" aria-hidden="true" />
						</a>
					{/if}
				</div>
			</div>
		{/snippet}
	</SectionBody>
</section>
