<script lang="ts">
	import { formatThaiDateTime } from '$lib/utils/date';
	import type { AuditEventView } from '../domain/audit-query';
	import { AUDIT_ACTION_LABELS, auditEntityLabel, auditEventLabel } from '../domain/labels';
	import AuditEventDialog from './audit-event-dialog.svelte';
	import {
		actorLabel,
		hasDetails,
		keyOf,
		shortIdOf,
		type AuditValueNamer
	} from './audit-event-view';

	let {
		items,
		showShelter = false,
		hideEntity = false,
		valueText
	}: {
		items: AuditEventView[];
		showShelter?: boolean;
		hideEntity?: boolean;
		valueText?: AuditValueNamer;
	} = $props();
</script>

<ul class="divide-y divide-slate-100" data-testid="audit-event-list">
	{#each items as item (keyOf(item))}
		<li class="py-3">
			<div class="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
				<div class="min-w-0 space-y-0.5">
					<p class="text-sm font-semibold text-slate-900">
						{auditEventLabel(item.event)}
						{#if !hideEntity}
							<span class="font-normal text-slate-500">
								· {auditEntityLabel(item.entity.type)}
								{item.entity.label ?? item.entity.id}
							</span>
						{/if}
					</p>
					<p class="text-xs text-slate-500">
						<span>{actorLabel(item)}</span>
						<span class="tabular-nums"> · {formatThaiDateTime(item.occurred_at)}</span>
						<span> · {AUDIT_ACTION_LABELS[item.action] ?? item.action}</span>
						{#if showShelter && item.shelter_code}
							<span> · {item.shelter_code}</span>
						{/if}
						{#if !hideEntity && shortIdOf(item)}
							<span class="wrap-anywhere"> · รหัส {shortIdOf(item)}</span>
						{/if}
					</p>
				</div>
				{#if hasDetails(item)}
					<AuditEventDialog {item} {hideEntity} {valueText} class="min-h-11 self-start" />
				{/if}
			</div>
		</li>
	{/each}
</ul>
