<script lang="ts">
	import * as Table from '$lib/components/ui/table/index.js';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as Sheet from '$lib/components/ui/sheet/index.js';
	import Plus from '@lucide/svelte/icons/plus';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import { resolve } from '$app/paths';
	import { getShelterCode } from '$lib/db/shelter';
	import {
		EVACUEE_INCIDENT_ROLE_LABELS,
		INCIDENT_CATEGORY_LABELS,
		incidentTitle,
		incidentsInvolvingEvacuee
	} from '../domain/incident';
	import { canCreateIncident } from '../domain/incident.policy';
	import { useIncidents } from '../application/queries';
	import { currentIncidentActor, formatDateTime } from './incident.ui-helpers';
	import IncidentCreateForm from './incident-create-form.svelte';
	import IncidentSeverityBadge from './incident-severity-badge.svelte';
	import IncidentStatusBadge from './incident-status-badge.svelte';

	const { evacueeId, evacueeName }: { evacueeId: string; evacueeName: string } = $props();

	const incidentsQuery = useIncidents(() => getShelterCode());
	const rows = $derived(incidentsInvolvingEvacuee(incidentsQuery.data ?? [], evacueeId));

	const canCreate = $derived(canCreateIncident(currentIncidentActor()));
	let drawerOpen = $state(false);
</script>

<section class="space-y-4" aria-label={`เหตุการณ์ของ ${evacueeName}`}>
	<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
		<p class="text-sm text-muted-foreground">
			เหตุที่คนนี้เป็นผู้แจ้ง / ผู้เสียหาย หรือเป็นคู่กรณี · {rows.length} รายการ
		</p>
		{#if canCreate}
			<Button onclick={() => (drawerOpen = true)} class="min-h-11 gap-2 rounded-xl font-semibold">
				<Plus class="size-4" aria-hidden="true" />
				แจ้งเหตุใหม่
			</Button>
		{/if}
	</div>

	<p
		class="flex items-center gap-2 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2.5 text-sm text-violet-800"
	>
		<ShieldCheck class="size-4 shrink-0" aria-hidden="true" />
		แท็บนี้แสดงเฉพาะเจ้าหน้าที่รักษาความปลอดภัยและผู้จัดการศูนย์
	</p>

	{#if incidentsQuery.isLoading}
		<p class="py-10 text-center text-sm text-muted-foreground">กำลังโหลดข้อมูล...</p>
	{:else if incidentsQuery.isError}
		<div
			class="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
			role="alert"
		>
			โหลดบันทึกเหตุการณ์ไม่สำเร็จ — ตรวจสอบการเชื่อมต่อแล้วลองใหม่
		</div>
	{:else if rows.length === 0}
		<p
			class="rounded-xl border border-dashed border-border py-10 text-center text-sm text-muted-foreground"
		>
			ยังไม่มีเหตุการณ์ที่เกี่ยวข้องกับ {evacueeName}
		</p>
	{:else}
		<ul class="space-y-3 md:hidden">
			{#each rows as { incident, role } (incident._id)}
				<li>
					<a
						href={resolve(`/back-office/incidents/${encodeURIComponent(incident._id)}`)}
						class="block space-y-2 rounded-xl border border-border bg-card px-4 py-3 shadow-2xs focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 focus-visible:outline-none"
					>
						<div class="flex flex-wrap items-center gap-2">
							<span class="font-semibold text-foreground">
								{INCIDENT_CATEGORY_LABELS[incident.category]}
							</span>
							<IncidentSeverityBadge severity={incident.severity} />
							<IncidentStatusBadge status={incident.current_status} />
						</div>
						<p class="text-xs text-muted-foreground tabular-nums">
							{formatDateTime(incident.occurred_at)} · {incident.incident_no}
						</p>
						<p class="text-sm text-foreground">
							{incidentTitle(incident)}
						</p>
						<Badge variant="outline" class="font-semibold">
							{EVACUEE_INCIDENT_ROLE_LABELS[role]}
						</Badge>
					</a>
				</li>
			{/each}
		</ul>

		<div class="hidden overflow-x-auto rounded-xl border border-border shadow-sm md:block">
			<Table.Root>
				<Table.Header>
					<Table.Row class="bg-muted/40 hover:bg-muted/40">
						<Table.Head class="font-semibold text-foreground">วันที่ · เวลา</Table.Head>
						<Table.Head class="font-semibold text-foreground">ประเภทเหตุ</Table.Head>
						<Table.Head class="font-semibold text-foreground">ความรุนแรง</Table.Head>
						<Table.Head class="font-semibold text-foreground">บทบาทของคนนี้</Table.Head>
						<Table.Head class="font-semibold text-foreground">สถานะ</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each rows as { incident, role } (incident._id)}
						<Table.Row class="transition-colors hover:bg-muted/20">
							<Table.Cell class="text-sm text-muted-foreground tabular-nums">
								{formatDateTime(incident.occurred_at)}
							</Table.Cell>
							<Table.Cell class="max-w-xs">
								<a
									href={resolve(`/back-office/incidents/${encodeURIComponent(incident._id)}`)}
									class="block truncate rounded-sm font-semibold text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:outline-none"
								>
									{INCIDENT_CATEGORY_LABELS[incident.category]}
								</a>
								<p class="truncate text-xs text-muted-foreground">
									{incident.incident_no} · {incidentTitle(incident)}
								</p>
							</Table.Cell>
							<Table.Cell><IncidentSeverityBadge severity={incident.severity} /></Table.Cell>
							<Table.Cell>
								<Badge variant="outline" class="font-semibold">
									{EVACUEE_INCIDENT_ROLE_LABELS[role]}
								</Badge>
							</Table.Cell>
							<Table.Cell><IncidentStatusBadge status={incident.current_status} /></Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</div>
	{/if}
</section>

{#if canCreate}
	<Sheet.Root bind:open={drawerOpen}>
		<Sheet.Content side="right" class="w-full overflow-y-auto p-4 sm:max-w-3xl sm:p-6">
			<Sheet.Header class="p-0 pr-10">
				<Sheet.Title class="text-xl font-bold">แจ้งเหตุใหม่</Sheet.Title>
				<Sheet.Description>ผู้แจ้งเป็นผู้พักพิงคนนี้ · แก้ได้</Sheet.Description>
			</Sheet.Header>
			<IncidentCreateForm
				initialComplainantEvacueeId={evacueeId}
				oncreated={() => (drawerOpen = false)}
				oncancel={() => (drawerOpen = false)}
			/>
		</Sheet.Content>
	</Sheet.Root>
{/if}
