<script lang="ts">
	import Package from '@lucide/svelte/icons/package';
	import Search from '@lucide/svelte/icons/search';
	import PaginationControls from '$lib/components/pagination-controls.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import * as Table from '$lib/components/ui/table/index.js';
	import { formatQty, qtyIsZero } from '$lib/utils/qty';
	import {
		donorShelters,
		EMPTY_ITEM_FILTER,
		totalDonorItems,
		type DonorItemFilter,
		type DonorItemOutcome,
		type DonorItemTotal,
		type DonorSlip
	} from '../domain/donor-profile';
	import DonorFilterSelect from './donor-filter-select.svelte';

	let { slips, unitLabel }: { slips: readonly DonorSlip[]; unitLabel: (unit: string) => string } =
		$props();

	const PAGE_SIZE = 5;
	const uid = $props.id();

	const VIEWS = [
		{ value: 'item', label: 'ตามสิ่งของ' },
		{ value: 'shelter', label: 'แยกตามศูนย์' }
	] as const;
	const OUTCOMES: { value: DonorItemOutcome; label: string; tone: string }[] = [
		{ value: 'received', label: 'รับแล้ว', tone: 'font-semibold text-emerald-800' },
		{ value: 'waiting', label: 'รอนำส่ง', tone: '' },
		{ value: 'refused', label: 'ไม่รับ', tone: '' }
	];

	let view = $state<'item' | 'shelter'>('item');
	// The form is a draft: the totals change when "ค้นหา" is pressed.
	let draft = $state<DonorItemFilter>({ ...EMPTY_ITEM_FILTER });
	let applied = $state.raw<DonorItemFilter>(EMPTY_ITEM_FILTER);
	let page = $state(1);

	const rows = $derived(totalDonorItems(slips, applied, view));
	const shown = $derived(rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE));
	const shelterOptions = $derived(
		donorShelters(slips).map(({ code, name }) => ({ value: code, label: name }))
	);

	function apply(next: DonorItemFilter) {
		applied = { ...next };
		page = 1;
	}
	function submit(event: SubmitEvent) {
		event.preventDefault();
		apply(draft);
	}
	function clear() {
		draft = { ...EMPTY_ITEM_FILTER };
		apply(EMPTY_ITEM_FILTER);
	}
	function show(next: 'item' | 'shelter') {
		view = next;
		page = 1;
	}

	const amount = (row: DonorItemTotal, outcome: DonorItemOutcome) =>
		qtyIsZero(row[outcome]) ? '-' : `${formatQty(row[outcome])} ${unitLabel(row.unit)}`;
</script>

{#snippet shelterNames(row: DonorItemTotal)}
	{#each row.shelters as name (name)}<span class="block">{name}</span>{/each}
{/snippet}

<div class="space-y-4">
	<form
		role="search"
		class="space-y-4 rounded-2xl border border-tab-violet-border bg-white p-4 shadow-2xs sm:p-5"
		onsubmit={submit}
	>
		<div class="flex flex-wrap items-center justify-between gap-3">
			<h2 class="flex items-center gap-3 text-lg font-bold text-slate-900">
				<span
					class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-tab-violet-soft"
				>
					<Package class="size-5 text-tab-violet" />
				</span>
				สิ่งของที่บริจาค
			</h2>
			<div
				role="group"
				aria-label="มุมมอง"
				class="flex w-full gap-1 rounded-xl border border-slate-300 bg-slate-100 p-1 @md:w-auto"
			>
				{#each VIEWS as option (option.value)}
					<Button
						type="button"
						variant={view === option.value ? 'default' : 'ghost'}
						aria-pressed={view === option.value}
						class="min-h-11 flex-1 px-4"
						onclick={() => show(option.value)}
					>
						{option.label}
					</Button>
				{/each}
			</div>
		</div>

		<div class="grid gap-4 @md:grid-cols-2 @4xl:grid-cols-[2fr_1fr_1fr_auto] @4xl:items-end">
			<div class="min-w-0 space-y-1.5 @md:col-span-2 @4xl:col-span-1">
				<Label for="{uid}-text" class="text-sm font-semibold text-slate-700">ค้นหา</Label>
				<div class="relative">
					<Search
						class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400"
						aria-hidden="true"
					/>
					<Input
						id="{uid}-text"
						placeholder="ชื่อสิ่งของ"
						bind:value={draft.text}
						class="h-11 bg-white pl-9"
					/>
				</div>
			</div>
			<DonorFilterSelect
				label="ศูนย์"
				allLabel="ทุกศูนย์"
				options={shelterOptions}
				bind:value={draft.shelter}
			/>
			<DonorFilterSelect
				label="สถานะ"
				allLabel="ทุกสถานะ"
				options={OUTCOMES}
				bind:value={() => draft.outcome, (v) => (draft.outcome = v as DonorItemFilter['outcome'])}
			/>
			<div class="flex justify-end gap-2.5 @md:col-span-2 @4xl:col-span-1">
				<Button type="button" variant="outline" class="min-h-11" onclick={clear}>
					ล้างตัวกรอง
				</Button>
				<Button type="submit" class="min-h-11 px-5">ค้นหา</Button>
			</div>
		</div>
	</form>

	{#if rows.length === 0}
		<p class="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-600">
			ไม่พบสิ่งของตามเงื่อนไขที่เลือก
		</p>
	{:else}
		<ul class="space-y-3 @2xl:hidden">
			{#each shown as row (row.key)}
				<li class="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
					<p class="font-bold break-words text-slate-900">{row.name}</p>
					<p class="mt-0.5 text-sm text-slate-600">{@render shelterNames(row)}</p>
					<dl class="mt-3 grid grid-cols-3 gap-2 border-t border-slate-200 pt-3">
						{#each OUTCOMES as outcome (outcome.value)}
							<div>
								<dt class="text-sm text-slate-500">{outcome.label}</dt>
								<dd
									class="font-medium tabular-nums {qtyIsZero(row[outcome.value])
										? ''
										: outcome.tone}"
								>
									{amount(row, outcome.value)}
								</dd>
							</div>
						{/each}
					</dl>
				</li>
			{/each}
		</ul>

		<div class="hidden overflow-hidden rounded-2xl border border-slate-200 bg-white @2xl:block">
			<Table.Root>
				<Table.Header>
					<Table.Row class="bg-slate-50 hover:bg-slate-50">
						{#if view === 'shelter'}<Table.Head class="px-3.5">ศูนย์</Table.Head>{/if}
						<Table.Head class="px-3.5">สิ่งของ</Table.Head>
						{#each OUTCOMES as outcome (outcome.value)}
							<Table.Head class="px-3.5">{outcome.label}</Table.Head>
						{/each}
						{#if view === 'item'}<Table.Head class="px-3.5">ศูนย์</Table.Head>{/if}
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each shown as row (row.key)}
						<Table.Row>
							{#if view === 'shelter'}
								<Table.Cell class="px-3.5 py-3 font-semibold whitespace-normal">
									{@render shelterNames(row)}
								</Table.Cell>
							{/if}
							<Table.Cell
								class={['px-3.5 py-3 whitespace-normal', view === 'item' && 'font-semibold']}
							>
								{row.name}
							</Table.Cell>
							{#each OUTCOMES as outcome (outcome.value)}
								<Table.Cell
									class="px-3.5 py-3 tabular-nums {qtyIsZero(row[outcome.value])
										? ''
										: outcome.tone}"
								>
									{amount(row, outcome.value)}
								</Table.Cell>
							{/each}
							{#if view === 'item'}
								<Table.Cell class="px-3.5 py-3 whitespace-normal">
									{@render shelterNames(row)}
								</Table.Cell>
							{/if}
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</div>
	{/if}

	<div class="flex flex-col items-center gap-2">
		<PaginationControls bind:page count={rows.length} perPage={PAGE_SIZE} />
		<p class="text-sm text-slate-600" aria-live="polite">
			ทั้งหมด <span class="tabular-nums">{rows.length}</span> รายการ
		</p>
	</div>
</div>
