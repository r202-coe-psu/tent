<script lang="ts">
	/**
	 * T-32 — "วิเคราะห์ความต้องการเสบียง (Sphere Standard)" dashboard.
	 *
	 * Reads ONE day's persisted `daily_calc` snapshot (the real T-31 engine output, keyed by SOP
	 * ratios) and renders it as an operational needs board: KPI tiles (with a 14-day occupancy
	 * sparkline) + a severity-sorted table with days-of-supply. Reactivity comes from the changes
	 * feed via `useDailyCalc` — no polling.
	 */
	import { toast } from 'svelte-sonner';
	import Users from '@lucide/svelte/icons/users';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import Eye from '@lucide/svelte/icons/eye';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import FileDown from '@lucide/svelte/icons/file-down';
	import Search from '@lucide/svelte/icons/search';
	import { Input } from '$lib/components/ui/input/index.js';
	import { RATIO_LABELS, isVisibleSopRatioKey } from '$lib/features/sop-ratios';
	import type { SopRatioKey } from '$lib/features/sop-ratios';
	import { useDailyCalc } from '../application/use-daily-calc';
	import { useCalcRange } from '../application/use-calc-range';
	import {
		daysOfSupply,
		rowSeverity,
		sortBySeverity,
		summarizeStatuses
	} from '../domain/dashboard-view';
	import type { Severity } from '../domain/dashboard-view';
	import { CATEGORY_LABELS, categoryOf, type ResourceCategory } from './sop-category';
	import { SEVERITY_LABEL, severityBar } from './severity-style';
	import CalcStatusBadge from './calc-status-badge.svelte';
	import ResourceNeedsTable from './resource-needs-table.svelte';

	/** Today's calendar date (local), `YYYY-MM-DD`. */
	function todayLocal(): string {
		const d = new Date();
		const mm = String(d.getMonth() + 1).padStart(2, '0');
		const dd = String(d.getDate()).padStart(2, '0');
		return `${d.getFullYear()}-${mm}-${dd}`;
	}
	/** Shift an ISO date by `days` (timezone-safe, local). */
	function addDays(iso: string, days: number): string {
		const [y, m, d] = iso.split('-').map(Number);
		const dt = new Date(y, m - 1, d + days);
		const mm = String(dt.getMonth() + 1).padStart(2, '0');
		const dd = String(dt.getDate()).padStart(2, '0');
		return `${dt.getFullYear()}-${mm}-${dd}`;
	}

	let date = $state(todayLocal());
	let category = $state<'all' | ResourceCategory>('all');
	let status = $state<'all' | Severity>('all');
	let search = $state('');

	const record = useDailyCalc(() => date);
	const snapshot = $derived(record.data);
	// Only the Sphere variables kept by the 2026-09-16 requirement are shown (display-only filter).
	const results = $derived((snapshot?.results ?? []).filter((r) => isVisibleSopRatioKey(r.key)));

	// 14-day occupancy trend for the KPI sparkline (bounded range scan — not the full trend view).
	const from14 = $derived(addDays(date, -13));
	const range = useCalcRange(
		() => from14,
		() => date
	);
	const occTrend = $derived((range.data ?? []).map((r) => r.occupancy_snapshot));

	const summary = $derived(summarizeStatuses(results));
	const occupancy = $derived(snapshot?.occupancy_snapshot ?? 0);

	const nf = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 0 });
	const labelOf = (key: string) => RATIO_LABELS[key as SopRatioKey]?.label ?? key;

	// ─── Sparkline geometry ─────────────────────────────────────────────────────
	const SPARK_W = 96;
	const SPARK_H = 34;
	const spark = $derived.by(() => {
		const vals = occTrend;
		if (vals.length < 2) return null;
		const min = Math.min(...vals);
		const max = Math.max(...vals);
		const span = max - min || 1;
		const px = (i: number) => (i / (vals.length - 1)) * (SPARK_W - 4) + 2;
		const py = (v: number) => SPARK_H - 4 - ((v - min) / span) * (SPARK_H - 10);
		const pts = vals.map((v, i) => [px(i), py(v)] as const);
		const line = pts
			.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1))
			.join(' ');
		const area =
			`M${pts[0][0].toFixed(1)} ${SPARK_H}` +
			pts.map((p) => `L${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ') +
			`L${pts[pts.length - 1][0].toFixed(1)} ${SPARK_H}Z`;
		return { line, area, last: pts[pts.length - 1] };
	});

	// ─── Filtering ──────────────────────────────────────────────────────────────
	const filtered = $derived(
		results.filter((r) => {
			if (category !== 'all' && categoryOf(r.key) !== category) return false;
			if (status !== 'all' && rowSeverity(r) !== status) return false;
			const q = search.trim().toLowerCase();
			if (q && !labelOf(r.key).toLowerCase().includes(q) && !r.key.toLowerCase().includes(q))
				return false;
			return true;
		})
	);
	const sorted = $derived(sortBySeverity(filtered));
	const critLabels = $derived(
		sortBySeverity(results.filter((r) => rowSeverity(r) === 'crit')).map((r) => labelOf(r.key))
	);

	// counts for the filter chips / segments
	const catCounts = $derived.by(() => {
		const m = {} as Record<ResourceCategory, number>;
		for (const r of results) {
			const c = categoryOf(r.key);
			m[c] = (m[c] ?? 0) + 1;
		}
		return m;
	});
	const cats = $derived(
		(Object.keys(CATEGORY_LABELS) as ResourceCategory[]).filter((c) => (catCounts[c] ?? 0) > 0)
	);
	const sevOrder: Severity[] = ['crit', 'watch', 'ok', 'constraint', 'nodata'];

	// ─── KPI tiles (same look as the food-sphere summary cards) ─────────────────
	// The three status cards double as the status filter, like the food-sphere ones.
	const kpis = $derived([
		{
			key: 'crit' as const,
			label: 'ต้องเร่งจัดหา',
			value: summary.crit,
			icon: AlertTriangle,
			iconClass: 'text-red-600',
			numberClass: summary.crit > 0 ? 'text-red-700' : 'text-slate-900',
			hint: 'คงเหลือ < 3 วัน / ขาดมาก'
		},
		{
			key: 'watch' as const,
			label: 'เฝ้าระวัง',
			value: summary.watch,
			icon: Eye,
			iconClass: 'text-amber-600',
			numberClass: summary.watch > 0 ? 'text-amber-700' : 'text-slate-900',
			hint: 'คงเหลือ 3–7 วัน'
		},
		{
			key: 'ok' as const,
			label: 'เพียงพอ',
			value: summary.ok,
			icon: CheckCircle2,
			iconClass: 'text-emerald-600',
			numberClass: 'text-emerald-700',
			hint: `+ รอ sync ${summary.nodata} · มาตรฐาน ${summary.constraint}`
		}
	]);

	const CARD_IDLE = 'border border-slate-200/80 bg-white shadow-2xs';
	const CARD_SELECTED = 'border-2 border-[#0284C7] bg-sky-50';

	// active/idle classes for a filter chip
	const chip = (active: boolean) =>
		active
			? 'border-[#0284C7] bg-sky-50 text-sky-900'
			: 'border-slate-200 bg-white text-slate-700 hover:border-slate-300';

	function exportCsv() {
		if (sorted.length === 0) {
			toast.error('ไม่มีรายการให้ส่งออก');
			return;
		}
		const head = ['หมวดหมู่', 'รายการ', 'เป้าหมาย/วัน', 'หน่วย', 'สต็อก', 'วันคงเหลือ', 'สถานะ'];
		const rows = sorted.map((r) => {
			const dos = daysOfSupply(r);
			return [
				CATEGORY_LABELS[categoryOf(r.key)],
				labelOf(r.key),
				r.need ?? '',
				RATIO_LABELS[r.key as SopRatioKey]?.unit ?? '',
				r.have ?? '',
				dos != null ? dos.toFixed(1) : '',
				SEVERITY_LABEL[rowSeverity(r)]
			];
		});
		const csv = [head, ...rows]
			.map((line) => line.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
			.join('\r\n');
		const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = `resource-needs-${date}.csv`;
		a.rel = 'noopener';
		// Some browsers (Firefox) only fire the download when the anchor is in the DOM,
		// and revoking the blob URL synchronously can abort the download — defer it.
		document.body.appendChild(a);
		a.click();
		a.remove();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
		toast.success('ส่งออกรายงานแล้ว');
	}
</script>

<div class="space-y-4">
	<!-- Header (same pattern as the food-sphere tab) -->
	<div class="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
		<div class="space-y-1">
			<h2 class="text-lg font-bold text-slate-900 sm:text-xl">วิเคราะห์ความต้องการเสบียง</h2>
			<p class="max-w-2xl text-sm text-slate-600">
				ประเมินความต้องการทรัพยากรตามมาตรฐาน Sphere แบบรายวัน — คำนวณจากยอดผู้พักพิงและอัตราส่วน SOP
			</p>
		</div>
		<CalcStatusBadge {date} />
	</div>

	{#if record.isPending}
		<p class="py-16 text-center text-sm text-slate-500">กำลังโหลดข้อมูล…</p>
	{:else if record.isError}
		<p class="py-16 text-center text-sm text-red-700">
			โหลดข้อมูลไม่สำเร็จ: {record.error?.message}
		</p>
	{:else}
		<section
			aria-label="สรุปสถานะความต้องการ"
			class="grid grid-cols-2 gap-2.5 xl:grid-cols-4 xl:gap-3"
		>
			<div
				class="flex min-h-[72px] flex-col items-start justify-center gap-0.5 rounded-xl px-3.5 py-2.5 xl:min-h-28 xl:gap-1 xl:px-4 xl:py-3.5 {CARD_IDLE}"
			>
				<span class="flex w-full items-center justify-between gap-2">
					<span class="text-sm font-semibold text-slate-700">ยอดผู้พักพิง</span>
					<Users class="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
				</span>
				<span class="flex w-full items-end justify-between gap-2">
					<span class="text-2xl font-bold text-slate-900 tabular-nums xl:text-3xl">
						{nf.format(occupancy)}
						<span class="text-sm font-medium text-slate-500">คน</span>
					</span>
					{#if spark}
						<svg
							class="h-8 w-24 shrink-0 text-sky-600"
							viewBox="0 0 {SPARK_W} {SPARK_H}"
							preserveAspectRatio="none"
							aria-hidden="true"
						>
							<path d={spark.area} fill="currentColor" class="opacity-15" />
							<path
								d={spark.line}
								fill="none"
								stroke="currentColor"
								stroke-width="1.6"
								stroke-linejoin="round"
								stroke-linecap="round"
							/>
							<circle
								cx={spark.last[0].toFixed(1)}
								cy={spark.last[1].toFixed(1)}
								r="2.4"
								fill="currentColor"
							/>
						</svg>
					{/if}
				</span>
				<span class="text-xs text-slate-500">14 วันล่าสุด</span>
			</div>
			{#each kpis as k (k.key)}
				{@const isSelected = status === k.key}
				<button
					type="button"
					aria-pressed={isSelected}
					disabled={!snapshot}
					onclick={() => (status = isSelected ? 'all' : k.key)}
					class="flex min-h-[72px] flex-col items-start justify-center gap-0.5 rounded-xl px-3.5 py-2.5 text-left transition-colors focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 focus-visible:outline-none disabled:opacity-60 xl:min-h-28 xl:gap-1 xl:px-4 xl:py-3.5 {isSelected
						? CARD_SELECTED
						: `${CARD_IDLE} hover:border-slate-300`}"
				>
					<span class="flex w-full items-center justify-between gap-2">
						<span class="text-sm font-semibold text-slate-700">{k.label}</span>
						<k.icon class="h-4 w-4 shrink-0 {k.iconClass}" aria-hidden="true" />
					</span>
					<span class="text-2xl font-bold tabular-nums xl:text-3xl {k.numberClass}">
						{nf.format(k.value)}
						<span class="text-sm font-medium text-slate-500">รายการ</span>
					</span>
					<span class="text-xs text-slate-500">{k.hint}</span>
				</button>
			{/each}
		</section>

		{#if critLabels.length > 0}
			<div class="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3">
				<AlertTriangle class="mt-0.5 h-5 w-5 shrink-0 text-red-600" aria-hidden="true" />
				<div class="text-sm">
					<span class="font-bold text-red-700">ต้องเร่งจัดหา {critLabels.length} รายการ:</span>
					<span class="text-slate-900">{critLabels.slice(0, 5).join(' · ')}</span>
					{#if critLabels.length > 5}
						<span class="text-slate-500">และอีก {critLabels.length - 5} รายการ</span>
					{/if}
				</div>
			</div>
		{/if}

		<!-- At least a screen tall: a filter that leaves few rows must not shrink the page under the
		     reader, or the browser clamps the scroll and the filters jump out of view. -->
		<div class="flex min-h-dvh flex-col rounded-2xl border border-slate-200/80 bg-white shadow-2xs">
			<div class="space-y-3 border-b border-slate-200/80 p-3 md:p-4">
				<div class="flex flex-wrap items-end gap-3">
					<div class="flex flex-col gap-1.5">
						<label for="resource-needs-date" class="text-xs font-semibold text-slate-600">
							วันที่
						</label>
						<input
							id="resource-needs-date"
							type="date"
							bind:value={date}
							class="h-10 rounded-lg border border-input bg-white px-3 text-sm text-slate-900 shadow-2xs"
						/>
					</div>
					<div class="relative min-w-[220px] flex-1">
						<Search
							class="pointer-events-none absolute top-3 left-3 h-4 w-4 text-slate-400"
							aria-hidden="true"
						/>
						<Input
							type="search"
							bind:value={search}
							placeholder="ค้นหารายการ"
							aria-label="ค้นหารายการความต้องการ"
							class="h-10 w-full rounded-lg border-input bg-white pl-9 text-sm shadow-2xs placeholder:text-slate-400"
						/>
					</div>
					<button
						type="button"
						onclick={exportCsv}
						disabled={!snapshot}
						class="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 shadow-2xs transition-colors hover:bg-slate-50 disabled:opacity-60"
					>
						<FileDown class="h-4 w-4" aria-hidden="true" /> ส่งออกรายงาน
					</button>
				</div>

				{#if snapshot}
					<div class="flex flex-wrap items-center gap-1.5" aria-label="กรองหมวดหมู่">
						<button
							type="button"
							aria-pressed={category === 'all'}
							onclick={() => (category = 'all')}
							class="inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors {chip(
								category === 'all'
							)}"
						>
							ทุกหมวดหมู่
							<span class="text-xs text-slate-500 tabular-nums">{results.length}</span>
						</button>
						{#each cats as c (c)}
							<button
								type="button"
								aria-pressed={category === c}
								onclick={() => (category = c)}
								class="inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors {chip(
									category === c
								)}"
							>
								{CATEGORY_LABELS[c]}
								<span class="text-xs text-slate-500 tabular-nums">{catCounts[c]}</span>
							</button>
						{/each}
					</div>

					<div class="flex flex-wrap items-center gap-1.5" aria-label="กรองสถานะ">
						<button
							type="button"
							aria-pressed={status === 'all'}
							onclick={() => (status = 'all')}
							class="inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 text-sm font-medium transition-colors {chip(
								status === 'all'
							)}"
						>
							ทุกสถานะ
						</button>
						{#each sevOrder as s (s)}
							<button
								type="button"
								aria-pressed={status === s}
								onclick={() => (status = s)}
								class="inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 text-sm font-medium transition-colors {chip(
									status === s
								)}"
							>
								<span class="h-2 w-2 rounded-full {severityBar(s)}" aria-hidden="true"></span>
								{SEVERITY_LABEL[s]}
								<span class="text-xs text-slate-500 tabular-nums">{summary[s]}</span>
							</button>
						{/each}
					</div>
				{/if}
			</div>

			{#if snapshot}
				<p
					class="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-slate-100 px-4 py-2.5 text-sm text-slate-600"
				>
					<span>
						กำลังแสดง <strong class="font-semibold text-slate-900 tabular-nums"
							>{sorted.length}</strong
						>
						จาก {results.length} รายการ
					</span>
					<span aria-hidden="true" class="text-slate-400">·</span>
					<span>ผู้พักพิง {nf.format(occupancy)} คน</span>
					<span aria-hidden="true" class="text-slate-400">·</span>
					<span>สูตร {snapshot.formula_v} · SOP v{snapshot.sop_profile_version}</span>
				</p>
				<ResourceNeedsTable rows={sorted} />
			{:else}
				<div
					class="flex flex-1 items-center justify-center p-12 text-center text-sm text-slate-500"
				>
					ยังไม่มีผลคำนวณสำหรับวันที่ {date} — กดปุ่ม "คำนวณใหม่" ด้านบนเพื่อสร้างสแนปช็อต
				</div>
			{/if}
		</div>
	{/if}
</div>
