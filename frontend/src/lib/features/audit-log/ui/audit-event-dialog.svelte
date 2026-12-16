<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import { formatThaiDateTime } from '$lib/utils/date';
	import type { AuditEventView } from '../domain/audit-query';
	import { auditEntityLabel, auditEventLabel } from '../domain/labels';
	import AuditEventDetails from './audit-event-details.svelte';
	import { actorLabel, shortIdOf } from './audit-event-view';

	let { item, class: className = '' }: { item: AuditEventView; class?: string } = $props();
</script>

<Dialog.Root>
	<Dialog.Trigger>
		{#snippet child({ props })}
			<Button
				{...props}
				type="button"
				variant="outline"
				size="sm"
				class={className}
				aria-label="ดูรายละเอียด {auditEventLabel(item.event)}"
			>
				ดูรายละเอียด
			</Button>
		{/snippet}
	</Dialog.Trigger>
	<Dialog.Content
		class="max-h-[85dvh] grid-rows-[auto_minmax(0,1fr)] p-5 sm:max-w-3xl sm:p-6"
		data-testid="audit-event-dialog"
	>
		<Dialog.Header class="gap-1 pr-10">
			<Dialog.Title class="text-lg leading-snug font-semibold text-slate-900">
				{auditEventLabel(item.event)}
			</Dialog.Title>
			<Dialog.Description class="space-y-0.5 wrap-anywhere text-slate-600">
				<span class="block">
					{auditEntityLabel(item.entity.type)}: {item.entity.label ?? item.entity.id}
					{#if shortIdOf(item)}(รหัส {shortIdOf(item)}){/if}
				</span>
				<span class="block tabular-nums">
					โดย {actorLabel(item)} เมื่อ {formatThaiDateTime(item.occurred_at)}
				</span>
			</Dialog.Description>
		</Dialog.Header>
		<div class="space-y-3 overflow-y-auto text-sm">
			<AuditEventDetails {item} />
		</div>
	</Dialog.Content>
</Dialog.Root>
