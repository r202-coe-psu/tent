<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import { useAuditLog } from '../application/queries';
	import AuditEventList from './audit-event-list.svelte';
	import { keyOf, type AuditValueNamer } from './audit-event-view';

	let {
		entityType,
		entityId,
		shelterCode = null,
		title = 'ประวัติการแก้ไข',
		emptyText = 'ยังไม่มีประวัติการแก้ไข',
		hideEntity = false,
		valueText
	}: {
		entityType: string;
		entityId: string;
		shelterCode?: string | null;
		title?: string;
		/** For a record whose edits are not all logged, where "no edits yet" would be untrue. */
		emptyText?: string;
		/** Leaves out the record's name and id, for a page that is already about that record. */
		hideEntity?: boolean;
		/** Names a changed value the page knows better (e.g. a person's id); `null` keeps the default. */
		valueText?: AuditValueNamer;
	} = $props();

	const query = useAuditLog(
		() => ({
			entity_type: entityType,
			entity_id: entityId,
			shelter_code: shelterCode ?? undefined,
			limit: 10
		}),
		() => Boolean(entityId)
	);

	/** An entry written between two loads pushes the last one onto the next page: show it once. */
	const items = $derived([
		...new Map(
			(query.data?.pages.flatMap((p) => p.items) ?? []).map((item) => [keyOf(item), item])
		).values()
	]);
</script>

<section
	class="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs sm:p-6"
	data-testid="entity-history"
>
	<h3 class="text-base font-semibold text-slate-800">{title}</h3>
	{#if query.isLoading}
		<p class="text-sm text-slate-500" role="status">กำลังโหลดประวัติ...</p>
	{:else if query.isError && items.length === 0}
		<p class="text-sm text-red-700" role="status">โหลดประวัติไม่สำเร็จ</p>
		<Button
			type="button"
			variant="outline"
			class="min-h-11 w-full sm:w-auto"
			disabled={query.isFetching}
			onclick={() => query.refetch()}
		>
			ลองใหม่
		</Button>
	{:else if items.length === 0}
		<p class="text-sm text-slate-500">{emptyText}</p>
	{:else}
		<AuditEventList {items} showShelter={!shelterCode} {hideEntity} {valueText} />
		{#if query.isError}
			<p class="text-sm text-red-700" role="status">โหลดประวัติเพิ่มไม่สำเร็จ</p>
		{/if}
		{#if query.hasNextPage}
			<Button
				type="button"
				variant="outline"
				class="min-h-11 w-full sm:w-auto"
				disabled={query.isFetchingNextPage}
				onclick={() => query.fetchNextPage()}
			>
				{query.isFetchingNextPage ? 'กำลังโหลด...' : 'โหลดเพิ่ม'}
			</Button>
		{/if}
	{/if}
</section>
