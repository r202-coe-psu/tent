<script lang="ts">
	import type { AuditEventView } from '../domain/audit-query';
	import { auditFieldLabel } from '../domain/labels';
	import {
		auditIsHouseholdField,
		auditIsZoneField,
		auditMasterType,
		auditNullText,
		auditValueText
	} from '../domain/value-labels';
	import AuditHouseholdValue from './audit-household-value.svelte';
	import AuditZoneValue from './audit-zone-value.svelte';
	import AuditImageValue from './audit-image-value.svelte';
	import AuditMasterValue from './audit-master-value.svelte';
	import { reasonOf, type AuditValueNamer } from './audit-event-view';

	const VALUE_CLASS = 'px-2.5 py-2.5 align-top wrap-anywhere sm:px-4';

	const isEmpty = (value: unknown) =>
		value == null || value === '' || (Array.isArray(value) && value.length === 0);

	const isImageId = (value: unknown): value is string =>
		typeof value === 'string' && value.startsWith('image:');

	let { item, valueText }: { item: AuditEventView; valueText?: AuditValueNamer } = $props();
</script>

{#snippet changeValue(field: string, value: unknown)}
	{@const masterType = auditMasterType(item.entity.type, field)}
	{@const named = isEmpty(value) ? null : (valueText?.(field, value) ?? null)}
	{@const nullText = auditNullText(item.entity.type, field)}
	{#if isEmpty(value) && nullText}
		{nullText}
	{:else if isEmpty(value)}
		<span class="font-normal text-slate-500">ไม่มีข้อมูล</span>
	{:else if named !== null}
		{named}
	{:else if isImageId(value)}
		<AuditImageValue imageId={value} shelterCode={item.shelter_code} />
	{:else if auditIsZoneField(item.entity.type, field)}
		<AuditZoneValue shelterCode={item.shelter_code} entityType={item.entity.type} {field} {value} />
	{:else if typeof value === 'string' && auditIsHouseholdField(item.entity.type, field)}
		<AuditHouseholdValue
			householdId={value}
			shelterCode={item.shelter_code}
			entityType={item.entity.type}
			{field}
		/>
	{:else if masterType}
		<AuditMasterValue
			{masterType}
			shelterCode={item.shelter_code}
			entityType={item.entity.type}
			{field}
			{value}
		/>
	{:else}
		{auditValueText(item.entity.type, field, value)}
	{/if}
{/snippet}

{#if reasonOf(item)}
	<p class="text-slate-700">เหตุผล: {reasonOf(item)}</p>
{/if}
{#if item.changes_unknown}
	<p class="text-slate-600">
		ไม่สามารถเปรียบเทียบรายละเอียดการแก้ไขได้ (ข้อมูลเวอร์ชันก่อนหน้าถูกบีบอัดแล้ว)
	</p>
{/if}
{#if item.changes?.length}
	<div class="overflow-hidden rounded-lg border border-slate-200 bg-white">
		<table class="w-full table-fixed text-left text-sm">
			<thead class="bg-slate-50 text-slate-700">
				<tr class="divide-x divide-slate-200">
					<th scope="col" class="w-[30%] {VALUE_CLASS} font-semibold">ข้อมูล</th>
					<th scope="col" class="{VALUE_CLASS} font-semibold">ค่าเดิม</th>
					<th scope="col" class="{VALUE_CLASS} font-semibold">ค่าใหม่</th>
				</tr>
			</thead>
			<tbody>
				{#each item.changes as change (change.field)}
					<tr class="divide-x divide-slate-200 border-t border-slate-200">
						<th scope="row" class="{VALUE_CLASS} font-normal text-slate-700">
							{auditFieldLabel(item.entity.type, change.field)}
						</th>
						{#if 'from' in change || 'to' in change}
							<td class="{VALUE_CLASS} text-slate-600">
								{@render changeValue(change.field, change.from)}
							</td>
							<td class="{VALUE_CLASS} bg-sky-50 font-semibold text-slate-900">
								{@render changeValue(change.field, change.to)}
							</td>
						{:else if change.masked}
							<td colspan="2" class="{VALUE_CLASS} text-center text-slate-600">มีการเปลี่ยนค่า</td>
						{:else}
							<td class="{VALUE_CLASS} text-slate-600">-</td>
							<td class="{VALUE_CLASS} text-slate-600">-</td>
						{/if}
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{/if}
