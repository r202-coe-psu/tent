<script lang="ts">
	import * as Table from '$lib/components/ui/table/index.js';
	import * as Tooltip from '$lib/components/ui/tooltip/index.js';
	import { formatThaiMediumDate, formatThaiTime } from '$lib/utils/date';
	import type { AuditEventView } from '../domain/audit-query';
	import { auditEntityLabel, auditEventLabel } from '../domain/labels';
	import AuditActionBadge from './audit-action-badge.svelte';
	import AuditEventDialog from './audit-event-dialog.svelte';
	import { actorLabel, hasDetails, keyOf, shortIdOf } from './audit-event-view';

	let {
		items,
		showShelter = false,
		shelterNames
	}: {
		items: AuditEventView[];
		showShelter?: boolean;
		/** Shelter code → full name, shown when pointing at a shelter's code. */
		shelterNames?: ReadonlyMap<string, string>;
	} = $props();

	const HEAD_CLASS = 'h-12 px-4 font-semibold text-foreground';
</script>

<div
	class="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-2xs"
	data-testid="audit-event-table"
>
	<Tooltip.Provider delayDuration={150}>
		<Table.Root>
			<Table.Header>
				<Table.Row class="bg-muted/40 hover:bg-muted/40">
					<Table.Head class={HEAD_CLASS}>วันที่</Table.Head>
					<Table.Head class={HEAD_CLASS}>เวลา</Table.Head>
					<Table.Head class="{HEAD_CLASS} text-center">การดำเนินการ</Table.Head>
					<Table.Head class={HEAD_CLASS}>ข้อมูลที่เกี่ยวข้อง</Table.Head>
					<Table.Head class={HEAD_CLASS}>ผู้ดำเนินการ</Table.Head>
					{#if showShelter}
						<Table.Head class={HEAD_CLASS}>ศูนย์</Table.Head>
					{/if}
					<Table.Head class={HEAD_CLASS}><span class="sr-only">รายละเอียด</span></Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each items as item (keyOf(item))}
					<Table.Row class="hover:bg-muted/20">
						<Table.Cell class="px-4 py-3 font-semibold text-slate-900 tabular-nums">
							{formatThaiMediumDate(item.occurred_at)}
						</Table.Cell>
						<Table.Cell class="px-4 py-3 text-slate-500 tabular-nums">
							{formatThaiTime(item.occurred_at)}
						</Table.Cell>
						<Table.Cell class="max-w-64 min-w-56 px-4 py-3 text-center whitespace-normal">
							<AuditActionBadge action={item.action} label={auditEventLabel(item.event)} />
						</Table.Cell>
						<Table.Cell class="min-w-56 px-4 py-3 whitespace-normal">
							<p class="font-semibold wrap-anywhere text-slate-900">
								{item.entity.label ?? item.entity.id}
							</p>
							<p class="mt-0.5 text-xs wrap-anywhere text-slate-500">
								{auditEntityLabel(item.entity.type)}
								{#if shortIdOf(item)}<span> · รหัส {shortIdOf(item)}</span>{/if}
							</p>
						</Table.Cell>
						<Table.Cell
							class="max-w-44 px-4 py-3 wrap-anywhere whitespace-normal {item.actor.kind === 'user'
								? 'text-slate-700'
								: 'text-slate-500'}"
						>
							{actorLabel(item)}
						</Table.Cell>
						{#if showShelter}
							{@const shelterName = item.shelter_code
								? shelterNames?.get(item.shelter_code)
								: undefined}
							<Table.Cell class="px-4 py-3">
								{#if item.shelter_code && shelterName}
									<Tooltip.Root>
										<Tooltip.Trigger
											aria-label="{item.shelter_code} {shelterName}"
											class="cursor-default rounded-md bg-primary/10 px-2 py-1 text-xs font-semibold text-primary tabular-nums focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 focus-visible:outline-none"
										>
											{item.shelter_code}
										</Tooltip.Trigger>
										<Tooltip.Content>{shelterName}</Tooltip.Content>
									</Tooltip.Root>
								{:else}
									<span
										class="rounded-md px-2 py-1 text-xs font-semibold tabular-nums {item.shelter_code
											? 'bg-primary/10 text-primary'
											: 'bg-slate-100 text-slate-700'}"
									>
										{item.shelter_code ?? 'ส่วนกลาง'}
									</span>
								{/if}
							</Table.Cell>
						{/if}
						<Table.Cell class="px-4 py-2 text-center">
							{#if hasDetails(item)}
								<AuditEventDialog {item} variant="icon" />
							{:else}
								<span class="text-slate-500" aria-hidden="true">—</span>
								<span class="sr-only">ไม่มีรายละเอียด</span>
							{/if}
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</Tooltip.Provider>
</div>
