<script lang="ts">
	import type { AuditEventView } from '../domain/audit-query';
	import { auditChangeValue, auditFieldLabel } from '../domain/labels';
	import { reasonOf } from './audit-event-view';

	let { item }: { item: AuditEventView } = $props();
</script>

{#if reasonOf(item)}
	<p class="text-slate-700">เหตุผล: {reasonOf(item)}</p>
{/if}
{#if item.changes_unknown}
	<p class="text-slate-600">
		ไม่สามารถเปรียบเทียบรายละเอียดการแก้ไขได้ (ข้อมูลเวอร์ชันก่อนหน้าถูกบีบอัดแล้ว)
	</p>
{/if}
{#each item.changes ?? [] as change (change.field)}
	<p class="wrap-anywhere text-slate-700">
		<span class="font-semibold">{auditFieldLabel(item.entity.type, change.field)}:</span>
		{#if 'from' in change || 'to' in change}
			{auditChangeValue(change.from)} → {auditChangeValue(change.to)}
		{:else}
			มีการแก้ไข
		{/if}
	</p>
{/each}
