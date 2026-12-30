<script lang="ts">
	import { mergeProps } from 'bits-ui';
	import Eye from '@lucide/svelte/icons/eye';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import * as Tooltip from '$lib/components/ui/tooltip/index.js';
	import { formatThaiDateTime } from '$lib/utils/date';
	import type { AuditEventView } from '../domain/audit-query';
	import { auditEntityLabel, auditEventLabel } from '../domain/labels';
	import AuditEventDetails from './audit-event-details.svelte';
	import { actorLabel, shortIdOf, type AuditValueNamer } from './audit-event-view';

	/** `icon` is the round eye button of the table; it needs a `Tooltip.Provider` above it. */
	let {
		item,
		class: className = '',
		variant = 'text',
		hideEntity = false,
		valueText
	}: {
		item: AuditEventView;
		class?: string;
		variant?: 'text' | 'icon';
		hideEntity?: boolean;
		valueText?: AuditValueNamer;
	} = $props();
</script>

<Dialog.Root>
	<Dialog.Trigger>
		{#snippet child({ props })}
			{#if variant === 'icon'}
				<Tooltip.Root>
					<Tooltip.Trigger>
						{#snippet child({ props: tooltipProps })}
							<Button
								{...mergeProps(props, tooltipProps)}
								type="button"
								size="icon"
								variant="outline"
								aria-label="ดูรายละเอียด"
								class="size-11 shrink-0 rounded-full border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100 hover:text-sky-800"
							>
								<Eye class="size-4" aria-hidden="true" />
							</Button>
						{/snippet}
					</Tooltip.Trigger>
					<Tooltip.Content>ดูรายละเอียด</Tooltip.Content>
				</Tooltip.Root>
			{:else}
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
			{/if}
		{/snippet}
	</Dialog.Trigger>
	<Dialog.Content
		class="max-h-[85dvh] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-3xl"
		data-testid="audit-event-dialog"
	>
		<Dialog.Header class="gap-1 pr-10">
			<Dialog.Title class="text-lg leading-snug font-semibold text-slate-900">
				{auditEventLabel(item.event)}
			</Dialog.Title>
			<Dialog.Description class="space-y-0.5 wrap-anywhere text-slate-600">
				{#if !hideEntity}
					<span class="block">
						{auditEntityLabel(item.entity.type)}: {item.entity.label ?? item.entity.id}
						{#if shortIdOf(item)}(รหัส {shortIdOf(item)}){/if}
					</span>
				{/if}
				<span class="block tabular-nums">
					โดย {actorLabel(item)} เมื่อ {formatThaiDateTime(item.occurred_at)}
				</span>
			</Dialog.Description>
		</Dialog.Header>
		<div class="space-y-3 overflow-y-auto text-sm">
			<AuditEventDetails {item} {valueText} />
		</div>
		<Dialog.Footer>
			<Dialog.Close>
				{#snippet child({ props })}
					<Button {...props} type="button" variant="outline" class="min-h-11 w-full sm:w-auto">
						ปิด
					</Button>
				{/snippet}
			</Dialog.Close>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
