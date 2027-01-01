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
	import DatePicker from '$lib/components/date-picker.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import * as Select from '$lib/components/ui/select/index.js';
	import { RATIO_LABELS, isVisibleSopRatioKey } from '$lib/features/sop-ratios';
	import type { SopRatioKey } from '$lib/features/sop-ratios';
	import { formatThaiShortDate } from '$lib/utils/date';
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
	import { SEVERITY_LABEL } from './severity-style';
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

	type NeedsFilter = {
		text: string;
		category: '' | ResourceCategory;
		status: '' | Severity;
		date: string;
	};
	const emptyFilter = (): NeedsFilter => ({
		text: '',
		category: '',
		status: '',
		date: todayLocal()
	});

	let filter = $state(emptyFilter());
	let applied = $state(emptyFilter());
	const date = $derived(applied.date);

	function applyFilter(event: SubmitEvent) {
		event.preventDefault();
		applied = { ...filter };
	}

	function clearFilter() {
		filter = emptyFilter();
		applied = emptyFilter();
	}

	function toggleStatus(next: Severity) {
		const status = applied.status === next ? '' : next;
		filter.status = status;
		applied.status = status;
	}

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
			if (applied.category && categoryOf(r.key) !== applied.category) return false;
			if (applied.status && rowSeverity(r) !== applied.status) return false;
			const q = applied.text.trim().toLowerCase();
			if (q && !labelOf(r.key).toLowerCase().includes(q) && !r.key.toLowerCase().includes(q))
				return false;
			return true;
		})
	);
	const sorted = $derived(sortBySeverity(filtered));
	const critLabels = $derived(
		sortBySeverity(results.filter((r) => rowSeverity(r) === 'crit')).map((r) => labelOf(r.key))
	);

	const cats = $derived(
		(Object.keys(CATEGORY_LABELS) as ResourceCategory[]).filter((c) =>
			results.some((r) => categoryOf(r.key) === c)
		)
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
			hint:
				summary.nodata > 0 ? `รอข้อมูลอีก ${summary.nodata} รายการ` : 'คงเหลือ 7 วันขึ้นไป / ไม่ขาด'
		}
	]);

	const CARD_IDLE = 'border border-slate-200/80 bg-white shadow-2xs';
	const CARD_SELECTED = 'border-2 border-[#0284C7] bg-sky-50';

	const FOCUS_RING =
		'focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2';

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
	<div class="flex flex-wrap items-center justify-between gap-3">
		<h2 class="text-lg font-bold text-slate-900 sm:text-xl">ผลวิเคราะห์รายวัน</h2>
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
				{@const isSelected = applied.status === k.key}
				<button
					type="button"
					aria-pressed={isSelected}
					disabled={!snapshot}
					onclick={() => toggleStatus(k.key)}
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

		<form
			onsubmit={applyFilter}
			role="search"
			aria-label="ค้นหาและกรองรายการความต้องการ"
			class="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs"
		>
			<div class="flex flex-col gap-4 xl:flex-row xl:items-end">
				<div
					class="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-[1fr_11rem_11rem_11rem]"
				>
					<div class="min-w-0 space-y-1.5">
						<Label for="resource-needs-text" class="text-sm font-semibold text-slate-700">
							คำค้นหา
						</Label>
						<div class="relative">
							<Search
								class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-500"
								aria-hidden="true"
							/>
							<Input
								type="search"
								id="resource-needs-text"
								bind:value={filter.text}
								placeholder="ค้นหารายการ"
								autocomplete="off"
								class="h-11 pl-9 text-sm {FOCUS_RING}"
							/>
						</div>
					</div>
					<div class="min-w-0 space-y-1.5">
						<Label for="resource-needs-category" class="text-sm font-semibold text-slate-700">
							หมวดหมู่
						</Label>
						<Select.Root type="single" bind:value={filter.category}>
							<Select.Trigger
								id="resource-needs-category"
								class="w-full data-[size=default]:h-11 {FOCUS_RING}"
							>
								{filter.category ? CATEGORY_LABELS[filter.category] : 'ทุกหมวดหมู่'}
							</Select.Trigger>
							<Select.Content>
								<Select.Item value="" label="ทุกหมวดหมู่" />
								{#each cats as c (c)}
									<Select.Item value={c} label={CATEGORY_LABELS[c]} />
								{/each}
							</Select.Content>
						</Select.Root>
					</div>
					<div class="min-w-0 space-y-1.5">
						<Label for="resource-needs-status" class="text-sm font-semibold text-slate-700">
							สถานะ
						</Label>
						<Select.Root type="single" bind:value={filter.status}>
							<Select.Trigger
								id="resource-needs-status"
								class="w-full data-[size=default]:h-11 {FOCUS_RING}"
							>
								{filter.status ? SEVERITY_LABEL[filter.status] : 'ทุกสถานะ'}
							</Select.Trigger>
							<Select.Content>
								<Select.Item value="" label="ทุกสถานะ" />
								{#each sevOrder as s (s)}
									<Select.Item value={s} label={SEVERITY_LABEL[s]} />
								{/each}
							</Select.Content>
						</Select.Root>
					</div>
					<div class="min-w-0 space-y-1.5">
						<Label for="resource-needs-date" class="text-sm font-semibold text-slate-700">
							วันที่
						</Label>
						<DatePicker
							id="resource-needs-date"
							bind:value={() => filter.date, (next) => (filter.date = next || todayLocal())}
							class="h-11 w-full bg-white text-sm {FOCUS_RING}"
						/>
					</div>
				</div>
				<div class="flex flex-col gap-2 sm:flex-row-reverse">
					<Button type="submit" class="h-11 w-full sm:w-auto {FOCUS_RING}">ค้นหา</Button>
					<Button
						type="button"
						variant="outline"
						class="h-11 w-full sm:w-auto {FOCUS_RING}"
						onclick={clearFilter}
					>
						ล้างตัวกรอง
					</Button>
				</div>
			</div>
		</form>

		<div
			class="flex flex-col overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-2xs"
		>
			{#if snapshot}
				<div
					class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-2.5"
				>
					<p class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-600">
						<span>
							กำลังแสดง <strong class="font-semibold text-slate-900 tabular-nums"
								>{sorted.length}</strong
							>
							จาก {results.length} รายการ
						</span>
						<span aria-hidden="true" class="text-slate-400">·</span>
						<span>ผู้พักพิง {nf.format(occupancy)} คน</span>
					</p>
					<Button variant="outline" class="h-11 px-4 {FOCUS_RING}" onclick={exportCsv}>
						<FileDown aria-hidden="true" /> ส่งออกรายงาน
					</Button>
				</div>
				<ResourceNeedsTable rows={sorted} />
			{:else}
				<div
					class="flex flex-1 items-center justify-center p-12 text-center text-sm text-slate-500"
				>
					ยังไม่มีผลคำนวณสำหรับวันที่ {formatThaiShortDate(date)} — กดปุ่ม "คำนวณใหม่" ด้านบนเพื่อเริ่มคำนวณ
				</div>
			{/if}
		</div>
	{/if}
</div>
