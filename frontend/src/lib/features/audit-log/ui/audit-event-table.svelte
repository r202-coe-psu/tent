<script lang="ts">
	import { SvelteSet } from 'svelte/reactivity';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as Table from '$lib/components/ui/table/index.js';
	import { formatThaiMediumDate, formatThaiTime } from '$lib/utils/date';
	import type { AuditEventView } from '../domain/audit-query';
	import { auditEntityLabel, auditEventLabel } from '../domain/labels';
	import AuditEventDetails from './audit-event-details.svelte';
	import { hasDetails, keyOf, shortIdOf } from './audit-event-view';

	let { items, showShelter = false }: { items: AuditEventView[]; showShelter?: boolean } = $props();

	const open = new SvelteSet<string>();
	const HEAD_CLASS = 'px-3 text-sm font-semibold text-slate-700';

	function toggle(id: string) {
		if (open.has(id)) open.delete(id);
		else open.add(id);
	}
</script>

<Table.Root data-testid="audit-event-table">
	<Table.Header class="bg-slate-50">
		<Table.Row class="hover:bg-transparent">
			<Table.Head class={HEAD_CLASS}>วันที่</Table.Head>
			<Table.Head class={HEAD_CLASS}>เวลา</Table.Head>
			<Table.Head class={HEAD_CLASS}>รายการ</Table.Head>
			<Table.Head class={HEAD_CLASS}>ข้อมูล</Table.Head>
			<Table.Head class={HEAD_CLASS}>ผู้ทำ</Table.Head>
			{#if showShelter}
				<Table.Head class={HEAD_CLASS}>ศูนย์</Table.Head>
			{/if}
			<Table.Head class="{HEAD_CLASS} text-right">รายละเอียด</Table.Head>
		</Table.Row>
	</Table.Header>
	<Table.Body>
		{#each items as item (keyOf(item))}
			{@const isOpen = open.has(keyOf(item))}
			<Table.Row class="align-top {isOpen ? 'border-b-0' : ''}">
				<Table.Cell class="px-3 py-3 align-top font-medium text-slate-900 tabular-nums">
					{formatThaiMediumDate(item.occurred_at)}
				</Table.Cell>
				<Table.Cell class="px-3 py-3 align-top text-slate-700 tabular-nums">
					{formatThaiTime(item.occurred_at)}
				</Table.Cell>
				<Table.Cell
					class="min-w-40 px-3 py-3 align-top font-semibold whitespace-normal text-slate-900"
				>
					{auditEventLabel(item.event)}
				</Table.Cell>
				<Table.Cell class="min-w-56 px-3 py-3 align-top whitespace-normal">
					<p class="wrap-anywhere text-slate-900">{item.entity.label ?? item.entity.id}</p>
					<p class="text-xs wrap-anywhere text-slate-500">
						{auditEntityLabel(item.entity.type)}
						{#if shortIdOf(item)}<span> · รหัส {shortIdOf(item)}</span>{/if}
					</p>
				</Table.Cell>
				<Table.Cell class="px-3 py-3 align-top text-slate-700">{item.actor.display_name}</Table.Cell
				>
				{#if showShelter}
					<Table.Cell class="px-3 py-3 align-top text-slate-700 tabular-nums">
						{item.shelter_code ?? 'ส่วนกลาง'}
					</Table.Cell>
				{/if}
				<Table.Cell class="px-3 py-1.5 text-right align-top">
					{#if hasDetails(item)}
						<Button
							type="button"
							variant="ghost"
							size="sm"
							class="min-h-11 sm:min-h-9"
							aria-expanded={isOpen}
							aria-label="{isOpen ? 'ซ่อน' : 'ดู'}รายละเอียด {auditEventLabel(item.event)}"
							onclick={() => toggle(keyOf(item))}
						>
							{isOpen ? 'ซ่อน' : 'ดู'}
							<ChevronDown
								class="ml-1 h-4 w-4 transition-transform {isOpen ? 'rotate-180' : ''}"
								aria-hidden="true"
							/>
						</Button>
					{/if}
				</Table.Cell>
			</Table.Row>
			{#if isOpen}
				<Table.Row class="hover:bg-transparent">
					<Table.Cell colspan={showShelter ? 7 : 6} class="px-3 pt-0 pb-3 whitespace-normal">
						<!-- Sticky: on a phone the table scrolls sideways and the box must stay in view. -->
						<div
							class="sticky left-3 max-w-[calc(100vw-8rem)] space-y-1 rounded-lg border border-slate-200/80 bg-slate-50 p-3 text-sm"
						>
							<AuditEventDetails {item} />
						</div>
					</Table.Cell>
				</Table.Row>
			{/if}
		{/each}
	</Table.Body>
</Table.Root>
