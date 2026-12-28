<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import StaffPageShell from '$lib/components/staff-page-shell.svelte';
	import BackLink from '$lib/components/back-link.svelte';
	import { spatial } from '$lib/tokens';
	import { Input } from '$lib/components/ui/input/index.js';
	import Search from '@lucide/svelte/icons/search';
	import X from '@lucide/svelte/icons/x';
	import { formatMasterLabel, useMasterData } from '$lib/features/master-data';
	import { langState } from '$lib/states/i18n.svelte';
	import {
		DeletedShelterList,
		ShelterRestoreDialog,
		ShelterHardDeleteDialog,
		filterDeletedShelters,
		useDeletedShelters,
		type DeletedShelterSummary
	} from '$lib/features/shelters';

	let siteKindFilter = $state<string>('all');
	let searchQuery = $state('');
	let restoreTarget = $state.raw<DeletedShelterSummary | null>(null);
	let restoreOpen = $state(false);
	let hardDeleteTarget = $state.raw<DeletedShelterSummary | null>(null);
	let hardDeleteOpen = $state(false);

	const siteKindQuery = useMasterData(() => 'site_kind');
	const siteKindOptions = $derived([
		{ value: 'all', label: 'ทั้งหมด' },
		...(siteKindQuery.data?.items ?? [])
			.filter((i) => i.status === 'active')
			.map((i) => ({ value: i.code, label: formatMasterLabel(i, langState.current) }))
	]);

	const deletedQuery = useDeletedShelters();
	const filtered = $derived(
		filterDeletedShelters(deletedQuery.data ?? [], { query: searchQuery, siteKind: siteKindFilter })
	);

	function openDetail(shelter: DeletedShelterSummary) {
		goto(resolve(`/system-management/shelters/view/${encodeURIComponent(shelter.code)}`));
	}

	function askRestore(shelter: DeletedShelterSummary) {
		restoreTarget = shelter;
		restoreOpen = true;
	}

	function askHardDelete(shelter: DeletedShelterSummary) {
		hardDeleteTarget = shelter;
		hardDeleteOpen = true;
	}
</script>

<svelte:head>
	<title>ศูนย์พักพิงที่ถูกลบ · SmartShelter</title>
</svelte:head>

<StaffPageShell
	title="จัดการศูนย์พักพิงที่ถูกลบ"
	description="ศูนย์ที่ถูกลบจะไม่แสดงในรายการและหน้าสาธารณะ กู้คืนได้จากหน้านี้"
>
	{#snippet backLink()}
		<BackLink
			href={resolve('/system-management/shelters')}
			label="กลับไปจัดการศูนย์พักพิง"
			class="-ml-3"
		/>
	{/snippet}

	<div class={spatial.container.staffPageCard}>
		<div
			class="flex flex-col gap-2.5 border-b border-slate-200/80 bg-white p-3 sm:flex-row sm:items-center sm:justify-between sm:px-4"
		>
			<div class="relative w-full sm:max-w-xs">
				<Search
					class="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-slate-400"
				/>
				<Input
					type="text"
					placeholder="ค้นหาชื่อหรือรหัสศูนย์..."
					aria-label="ค้นหาศูนย์ที่ถูกลบ"
					bind:value={searchQuery}
					class="h-8 rounded-lg border-slate-200/80 bg-slate-50/60 pr-7 pl-8 text-xs placeholder:text-slate-400 focus:bg-white"
				/>
				{#if searchQuery}
					<button
						type="button"
						onclick={() => (searchQuery = '')}
						class="absolute top-1/2 right-2 -translate-y-1/2 rounded-full p-0.5 text-slate-400 hover:text-slate-600"
						aria-label="ล้างคำค้นหา"
					>
						<X class="size-3" />
					</button>
				{/if}
			</div>

			<div class="flex flex-wrap items-center justify-between gap-x-2.5 gap-y-2 sm:justify-end">
				<div
					class="inline-flex rounded-lg border border-slate-200/80 bg-slate-50/70 p-0.5"
					role="tablist"
					aria-label="กรองตามประเภทศูนย์"
				>
					{#each siteKindOptions as option (option.value)}
						<button
							type="button"
							onclick={() => (siteKindFilter = option.value)}
							role="tab"
							aria-selected={siteKindFilter === option.value}
							class={[
								'rounded-md px-2.5 py-1 text-xs font-medium transition-all',
								siteKindFilter === option.value
									? 'bg-white font-semibold text-[#0A2647] shadow-2xs'
									: 'text-slate-600 hover:text-slate-900'
							]}
						>
							{option.label}
						</button>
					{/each}
				</div>
				<span class="shrink-0 text-xs text-slate-500 tabular-nums">
					พบ <strong class="font-bold text-slate-800">{filtered.length}</strong> แห่ง
				</span>
			</div>
		</div>

		{#if deletedQuery.isLoading}
			<div class="flex items-center justify-center py-12 text-xs text-slate-400">
				กำลังโหลดข้อมูล...
			</div>
		{:else if deletedQuery.isError}
			<div class="p-6 text-center text-xs text-red-600">
				เกิดข้อผิดพลาด: {deletedQuery.error?.message}
			</div>
		{:else}
			<DeletedShelterList
				shelters={filtered}
				onopen={openDetail}
				onrestore={askRestore}
				onharddelete={askHardDelete}
			/>
		{/if}
	</div>
</StaffPageShell>

{#if restoreTarget}
	<ShelterRestoreDialog
		bind:open={restoreOpen}
		code={restoreTarget.code}
		name={restoreTarget.name}
		operationStatus={restoreTarget.operation_status}
	/>
{/if}

{#if hardDeleteTarget}
	<ShelterHardDeleteDialog
		bind:open={hardDeleteOpen}
		code={hardDeleteTarget.code}
		name={hardDeleteTarget.name}
	/>
{/if}
