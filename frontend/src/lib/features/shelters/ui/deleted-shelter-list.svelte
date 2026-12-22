<script lang="ts">
	import { formatMasterLabelByCode, useMasterData } from '$lib/features/master-data';
	import { Button } from '$lib/components/ui/button/index.js';
	import ArchiveRestore from '@lucide/svelte/icons/archive-restore';
	import Eye from '@lucide/svelte/icons/eye';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import { formatThaiDateTime } from '$lib/utils/date';
	import type { DeletedShelterSummary } from '../data/shelters.api';
	import { HOST_HOUSE_SITE_KIND } from '../domain/schema';
	import { operationStatusLabel } from '../domain/shelter-delete';

	let {
		shelters,
		onopen,
		onrestore,
		onharddelete
	}: {
		shelters: DeletedShelterSummary[];
		/** FR-20: the row opens the read-only detail page. */
		onopen: (shelter: DeletedShelterSummary) => void;
		onrestore: (shelter: DeletedShelterSummary) => void;
		/** CR-277 FR-20: "ลบถาวร" opens the hard-delete dialog. */
		onharddelete: (shelter: DeletedShelterSummary) => void;
	} = $props();

	const siteKindQuery = useMasterData(() => 'site_kind');
	const siteKindLabel = (code: string) =>
		formatMasterLabelByCode(code, siteKindQuery.data?.items ?? []);

	function locationLine(s: DeletedShelterSummary): string {
		return [s.district, s.province].filter(Boolean).join(' · ');
	}
</script>

{#if shelters.length === 0}
	<div class="flex flex-col items-center justify-center gap-2 bg-white py-12 text-center">
		<div
			class="flex h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-slate-50"
		>
			<Trash2 class="h-5 w-5 text-slate-400" aria-hidden="true" />
		</div>
		<p class="text-sm font-semibold text-slate-800">ไม่มีศูนย์พักพิงที่ถูกลบ</p>
		<p class="text-xs text-slate-500">ศูนย์ที่ลบจากหน้าแก้ไขศูนย์จะแสดงที่นี่ และกู้คืนได้</p>
	</div>
{:else}
	<div class="overflow-x-auto">
		<table class="w-full border-collapse text-left text-sm">
			<thead>
				<tr
					class="border-b border-slate-200/80 bg-slate-50/75 text-xs font-semibold text-slate-500"
				>
					<th class="px-3.5 py-2.5">ศูนย์พักพิง</th>
					<th class="px-3.5 py-2.5">ประเภท / ที่ตั้ง</th>
					<th class="px-3.5 py-2.5">สถานะก่อนลบ</th>
					<th class="px-3.5 py-2.5 whitespace-nowrap">ลบเมื่อ</th>
					<th class="px-3.5 py-2.5">ลบโดย</th>
					<th class="px-3.5 py-2.5 text-right">จัดการ</th>
				</tr>
			</thead>
			<tbody class="divide-y divide-slate-100 bg-white">
				{#each shelters as shelter (shelter.code)}
					<tr
						class="group cursor-pointer transition-colors hover:bg-slate-50/70"
						onclick={() => onopen(shelter)}
					>
						<td class="px-3.5 py-2.5 align-middle">
							<button
								type="button"
								class="text-left font-semibold text-slate-900 group-hover:text-[#0A2647] focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 focus-visible:outline-none"
								onclick={(e) => {
									e.stopPropagation();
									onopen(shelter);
								}}
							>
								{shelter.name}
							</button>
							<div class="text-xs text-slate-400 tabular-nums">รหัส: {shelter.code}</div>
						</td>
						<td class="px-3.5 py-2.5 align-middle">
							<div class="flex flex-col items-start gap-1">
								<span
									class={[
										'inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold',
										shelter.site_kind === HOST_HOUSE_SITE_KIND
											? 'border-purple-200 bg-purple-50 text-purple-900'
											: 'border-sky-200 bg-sky-50 text-sky-900'
									]}
								>
									{siteKindLabel(shelter.site_kind)}
								</span>
								{#if locationLine(shelter)}
									<div class="max-w-xs truncate text-xs text-slate-500">
										{locationLine(shelter)}
									</div>
								{/if}
							</div>
						</td>
						<td class="px-3.5 py-2.5 align-middle text-xs text-slate-700">
							{operationStatusLabel(shelter.operation_status)}
						</td>
						<td class="px-3.5 py-2.5 align-middle">
							<span class="text-xs whitespace-nowrap text-slate-600 tabular-nums">
								{formatThaiDateTime(shelter.deleted_at)}
							</span>
						</td>
						<td class="px-3.5 py-2.5 align-middle text-xs text-slate-700">
							{shelter.deleted_by_name ?? '—'}
						</td>
						<td class="px-3.5 py-2.5 text-right align-middle">
							<div class="flex items-center justify-end gap-1.5">
								<!-- The whole row opens the view too; the button says it can. -->
								<Button
									variant="outline"
									size="sm"
									onclick={(e: MouseEvent) => {
										e.stopPropagation();
										onopen(shelter);
									}}
									class="h-7 border-slate-200/80 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900"
									data-testid="view-deleted-{shelter.code}"
								>
									<Eye class="mr-1 size-3.5" aria-hidden="true" />
									ดูรายละเอียด
								</Button>
								<Button
									variant="outline"
									size="sm"
									onclick={(e: MouseEvent) => {
										e.stopPropagation();
										onrestore(shelter);
									}}
									class="h-7 border-slate-200/80 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900"
								>
									<ArchiveRestore class="mr-1 size-3.5" aria-hidden="true" />
									กู้คืน
								</Button>
								<Button
									variant="outline"
									size="sm"
									onclick={(e: MouseEvent) => {
										e.stopPropagation();
										onharddelete(shelter);
									}}
									class="h-7 border-red-200 px-2.5 text-xs font-medium text-red-700 hover:bg-red-50 hover:text-red-800"
									data-testid="hard-delete-{shelter.code}"
								>
									<Trash2 class="mr-1 size-3.5" aria-hidden="true" />
									ลบถาวร
								</Button>
							</div>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{/if}
