<script lang="ts">
	import { resolve } from '$app/paths';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Lock from '@lucide/svelte/icons/lock';
	import NotebookPen from '@lucide/svelte/icons/notebook-pen';
	import Plus from '@lucide/svelte/icons/plus';
	import { getShelterCode } from '$lib/db/shelter';
	import {
		EVACUEE_INCIDENT_ROLE_LABELS,
		INCIDENT_CATEGORY_LABELS,
		INCIDENT_SEVERITY_LABELS,
		INCIDENT_STATUS_LABELS,
		incidentsInvolvingEvacuee
	} from '../domain/incident';
	import { canCreateIncident } from '../domain/incident.policy';
	import { useIncidents } from '../application/queries';
	import {
		SEVERITY_CHIP_STYLE,
		STATUS_CHIP_STYLE,
		currentIncidentActor,
		formatCompactDateTime
	} from './incident.ui-helpers';
	import { DRAWER_BTN, DRAWER_BTN_SECONDARY } from './incident.drawer-styles';
	import EvacueeDrawerShell from '$lib/components/evacuee-drawer-shell.svelte';
	import IncidentCreateForm from './incident-create-form.svelte';

	const { evacueeId, evacueeName }: { evacueeId: string; evacueeName: string } = $props();

	const FORM_ID = 'evacuee-incident-form';
	// Table + chips port the Tabs5 design inline styles.
	const COLUMNS = 'grid-cols-[170px_minmax(0,1fr)_110px_180px_160px]';
	const HEAD_CELL = 'px-3.5 py-2.5 text-[13px] font-semibold text-[#475569]';
	const CELL = 'px-3.5 py-3';
	const LINK =
		'font-semibold text-[#124481] hover:text-[#0B2647] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7]';
	const CHIP =
		'inline-flex items-center gap-1.5 rounded-full px-2.5 py-[3px] text-xs font-semibold whitespace-nowrap';
	const MOBILE_CHIP =
		'inline-flex items-center gap-1 rounded-full px-2 text-xs leading-5 font-medium whitespace-nowrap';

	const incidentsQuery = useIncidents(() => getShelterCode());
	const rows = $derived(incidentsInvolvingEvacuee(incidentsQuery.data ?? [], evacueeId));

	const canCreate = $derived(canCreateIncident(currentIncidentActor()));
	let drawerOpen = $state(false);
</script>

<section
	class="flex min-w-0 flex-col gap-4 rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-[0_1px_1px_rgba(15,23,42,0.04)]"
	aria-label={`เหตุการณ์ของ ${evacueeName}`}
>
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div class="flex min-w-0 items-center gap-2.5">
			<span
				class="flex size-9 flex-none items-center justify-center rounded-[10px] bg-[#EDE9FE] text-[#6D28D9]"
			>
				<NotebookPen class="size-[18px]" aria-hidden="true" />
			</span>
			<div class="min-w-0">
				<h3 class="m-0 text-[17px] font-bold text-[#0F172A]">เหตุการณ์ที่เกี่ยวข้อง</h3>
				<span class="text-[13px] text-[#64748B]">
					เหตุที่คนนี้เป็นผู้แจ้ง / ผู้เสียหาย หรือเป็นคู่กรณี · {rows.length} รายการ
				</span>
			</div>
		</div>
		{#if canCreate}
			<button
				type="button"
				aria-haspopup="dialog"
				onclick={() => (drawerOpen = true)}
				class="{DRAWER_BTN} border border-[#6D28D9] bg-[#6D28D9] text-white max-sm:hidden"
			>
				<Plus class="size-4" aria-hidden="true" />
				แจ้งเหตุใหม่
			</button>
		{/if}
	</div>

	<div
		class="flex items-center gap-2 rounded-[10px] border border-[#DDD6FE] bg-[#F5F3FF] px-3 py-2.5 text-sm text-[#5B21B6]"
	>
		<Lock class="size-4 flex-none" aria-hidden="true" />
		แท็บนี้แสดงเฉพาะเจ้าหน้าที่รักษาความปลอดภัยและผู้จัดการศูนย์
	</div>

	{#if incidentsQuery.isLoading}
		<p class="py-10 text-center text-sm text-[#64748B]">กำลังโหลดข้อมูล...</p>
	{:else if incidentsQuery.isError}
		<div
			class="rounded-[10px] border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#7F1D1D]"
			role="alert"
		>
			โหลดบันทึกเหตุการณ์ไม่สำเร็จ — ตรวจสอบการเชื่อมต่อแล้วลองใหม่
		</div>
	{:else if rows.length === 0}
		<p
			class="rounded-[10px] border border-dashed border-[#CBD5E1] py-10 text-center text-sm text-[#64748B]"
		>
			ยังไม่มีเหตุการณ์ที่เกี่ยวข้องกับ {evacueeName}
		</p>
	{:else}
		<!-- ≥ sm: ARIA table -->
		<div class="hidden overflow-x-auto rounded-[10px] border border-[#E2E8F0] sm:block">
			<div role="table" aria-label="เหตุการณ์ที่เกี่ยวข้อง" class="min-w-[820px] text-[15px]">
				<div role="row" class="grid {COLUMNS} border-b border-[#E2E8F0] bg-[#F8FAFC]">
					<div role="columnheader" class={HEAD_CELL}>วันที่ · เวลา</div>
					<div role="columnheader" class={HEAD_CELL}>ประเภทเหตุ</div>
					<div role="columnheader" class={HEAD_CELL}>ความรุนแรง</div>
					<div role="columnheader" class={HEAD_CELL}>บทบาทของคนนี้</div>
					<div role="columnheader" class={HEAD_CELL}>สถานะ</div>
				</div>
				{#each rows as { incident, role } (incident._id)}
					<div role="row" class="grid {COLUMNS} items-center border-b border-[#F1F5F9]">
						<div role="cell" class="{CELL} whitespace-nowrap text-[#334155] tabular-nums">
							{formatCompactDateTime(incident.occurred_at)}
						</div>
						<div role="cell" class="{CELL} min-w-0">
							<a
								href={resolve(`/back-office/incidents/${encodeURIComponent(incident._id)}`)}
								class={LINK}
							>
								{INCIDENT_CATEGORY_LABELS[incident.category]}
							</a>
						</div>
						<div role="cell" class={CELL}>
							<span class={CHIP} style={SEVERITY_CHIP_STYLE[incident.severity]}>
								{INCIDENT_SEVERITY_LABELS[incident.severity]}
							</span>
						</div>
						<div role="cell" class="{CELL} font-medium text-[#0F172A]">
							{EVACUEE_INCIDENT_ROLE_LABELS[role]}
						</div>
						<div role="cell" class={CELL}>
							<span class={CHIP} style={STATUS_CHIP_STYLE[incident.current_status]}>
								{INCIDENT_STATUS_LABELS[incident.current_status]}
							</span>
						</div>
					</div>
				{/each}
			</div>
		</div>

		<!-- < sm: MobileIncident link rows -->
		<ul class="m-0 flex list-none flex-col gap-2 p-0 sm:hidden">
			{#each rows as { incident, role } (incident._id)}
				<li>
					<a
						href={resolve(`/back-office/incidents/${encodeURIComponent(incident._id)}`)}
						class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-[10px] border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#0284C7]"
					>
						<span class="flex min-w-0 flex-1 flex-col">
							<span class="text-[15px] font-semibold text-[#124481]">
								{INCIDENT_CATEGORY_LABELS[incident.category]}
							</span>
							<span class="text-[13px] text-[#64748B] tabular-nums">
								{formatCompactDateTime(incident.occurred_at)} · {EVACUEE_INCIDENT_ROLE_LABELS[role]}
								· {INCIDENT_SEVERITY_LABELS[incident.severity]}
							</span>
						</span>
						<span class={MOBILE_CHIP} style={STATUS_CHIP_STYLE[incident.current_status]}>
							{INCIDENT_STATUS_LABELS[incident.current_status]}
						</span>
						<ChevronRight class="size-4 flex-none text-[#64748B]" aria-hidden="true" />
					</a>
				</li>
			{/each}
		</ul>
	{/if}

	{#if canCreate}
		<button
			type="button"
			aria-haspopup="dialog"
			onclick={() => (drawerOpen = true)}
			class="flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] border border-[#CBD5E1] bg-white text-[15px] font-semibold text-[#0F172A] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#0284C7] sm:hidden"
		>
			<Plus class="size-4" aria-hidden="true" />
			แจ้งเหตุใหม่
		</button>
	{/if}
</section>

{#if canCreate}
	<EvacueeDrawerShell
		bind:open={drawerOpen}
		title="แจ้งเหตุใหม่"
		subtitle="ผู้แจ้งเป็นผู้พักพิงคนนี้ · แก้ได้"
		mobileSubtitle={`ผู้แจ้ง: ${evacueeName}`}
		iconClass="bg-[#EDE9FE] text-[#6D28D9]"
		formId={FORM_ID}
		mobileAction={{ label: 'บันทึก', class: 'text-[#6D28D9]' }}
		bodyClass="gap-4 p-4 pb-10 sm:gap-5 sm:p-5"
	>
		{#snippet icon()}
			<NotebookPen class="size-[18px]" aria-hidden="true" />
		{/snippet}
		<IncidentCreateForm
			variant="drawer"
			formId={FORM_ID}
			initialComplainantEvacueeId={evacueeId}
			initialComplainantEvacueeName={evacueeName}
			oncreated={() => (drawerOpen = false)}
		/>
		{#snippet footer()}
			<button type="button" class={DRAWER_BTN_SECONDARY} onclick={() => (drawerOpen = false)}>
				ยกเลิก
			</button>
			<button
				type="submit"
				form={FORM_ID}
				class="{DRAWER_BTN} border border-[#6D28D9] bg-[#6D28D9] text-white"
			>
				บันทึกเหตุการณ์
			</button>
		{/snippet}
	</EvacueeDrawerShell>
{/if}
