<script lang="ts">
	import Eye from '@lucide/svelte/icons/eye';
	import Search from '@lucide/svelte/icons/search';
	import PaginationControls from '$lib/components/pagination-controls.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { DateRangePicker } from '$lib/components/ui/date-picker/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import * as Table from '$lib/components/ui/table/index.js';
	import { formatThaiMediumDate } from '$lib/utils/date';
	import {
		DONOR_SLIP_GROUP_LABELS,
		donorShelters,
		donorSlipGroup,
		donorSlipItems,
		donorSlipLabel,
		EMPTY_SLIP_FILTER,
		filterDonorSlips,
		type DonorSlip,
		type DonorSlipFilter,
		type DonorSlipGroup
	} from '../domain/donor-profile';
	import { deliveryMethodLabel } from '../domain/tracking';
	import DonorFilterSelect from './donor-filter-select.svelte';
	import DonorSlipBadge from './donor-slip-badge.svelte';

	let {
		slips,
		initialGroup = '',
		unitLabel,
		onOpenSlip
	}: {
		slips: readonly DonorSlip[];
		/** Status the list opens on ("ดูทั้งหมด" of the arriving slips). */
		initialGroup?: '' | DonorSlipGroup;
		unitLabel: (unit: string) => string;
		onOpenSlip: (slip: DonorSlip) => void;
	} = $props();

	const PAGE_SIZE = 5;
	const uid = $props.id();

	// The form is a draft: the list changes when "ค้นหา" is pressed.
	// svelte-ignore state_referenced_locally
	let draft = $state<DonorSlipFilter>({ ...EMPTY_SLIP_FILTER, group: initialGroup });
	// svelte-ignore state_referenced_locally
	let applied = $state.raw<DonorSlipFilter>({ ...EMPTY_SLIP_FILTER, group: initialGroup });
	let page = $state(1);

	const found = $derived(filterDonorSlips(slips, applied));
	const shown = $derived(found.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE));
	const shelterOptions = $derived(
		donorShelters(slips).map(({ code, name }) => ({ value: code, label: name }))
	);
	const GROUP_OPTIONS = Object.entries(DONOR_SLIP_GROUP_LABELS).map(([value, label]) => ({
		value,
		label
	}));
	const DELIVERY_OPTIONS = ['self_dropoff', 'parcel', 'shelter_pickup'].map((value) => ({
		value,
		label: deliveryMethodLabel(value)
	}));

	function apply(next: DonorSlipFilter) {
		applied = { ...next };
		page = 1;
	}
	function submit(event: SubmitEvent) {
		event.preventDefault();
		apply(draft);
	}
	function clear() {
		draft = { ...EMPTY_SLIP_FILTER };
		apply(EMPTY_SLIP_FILTER);
	}

	const day = (iso?: string) => (iso ? formatThaiMediumDate(iso) : '—');
	/** The appointment matters only while the goods are still to come. */
	const dueDay = (slip: DonorSlip) =>
		slip.slot && donorSlipGroup(slip.status) === 'waiting'
			? `นัด ${formatThaiMediumDate(slip.slot.date)}`
			: null;
	const delivery = (slip: DonorSlip) =>
		slip.delivery_method ? deliveryMethodLabel(slip.delivery_method) : 'หน้าเคาน์เตอร์';
</script>

{#snippet more(slip: DonorSlip, className: string)}
	<Button
		variant="outline"
		class={className}
		aria-label="ดูข้อมูลเพิ่มเติมของใบ {donorSlipLabel(slip)}"
		onclick={() => onOpenSlip(slip)}
	>
		<Eye class="size-4" aria-hidden="true" />
		ดูข้อมูลเพิ่มเติม
	</Button>
{/snippet}

<div class="space-y-4">
	<form
		role="search"
		class="space-y-4 rounded-2xl border border-tab-sky-border bg-white p-4 shadow-2xs sm:p-5"
		onsubmit={submit}
	>
		<div class="space-y-1.5">
			<Label for="{uid}-text" class="text-sm font-semibold text-slate-700">ค้นหา</Label>
			<div class="relative">
				<Search
					class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400"
					aria-hidden="true"
				/>
				<Input
					id="{uid}-text"
					placeholder="เลขใบ หรือชื่อสิ่งของ"
					bind:value={draft.text}
					class="h-11 bg-white pl-9"
				/>
			</div>
		</div>
		<div class="grid grid-cols-1 gap-4 @md:grid-cols-2 @4xl:grid-cols-4">
			<DonorFilterSelect
				label="ศูนย์"
				allLabel="ทุกศูนย์"
				options={shelterOptions}
				bind:value={draft.shelter}
			/>
			<DonorFilterSelect
				label="สถานะ"
				allLabel="ทุกสถานะ"
				options={GROUP_OPTIONS}
				bind:value={() => draft.group, (v) => (draft.group = v as DonorSlipFilter['group'])}
			/>
			<DonorFilterSelect
				label="วิธีส่ง"
				allLabel="ทุกวิธีส่ง"
				options={DELIVERY_OPTIONS}
				bind:value={draft.delivery}
			/>
			<div class="min-w-0 space-y-1.5">
				<Label for="{uid}-dates" class="text-sm font-semibold text-slate-700">วันที่จอง</Label>
				<DateRangePicker
					id="{uid}-dates"
					ariaLabel="วันที่จอง"
					from={draft.from}
					to={draft.to}
					class="h-11 min-w-0"
					onRangeChange={({ from, to }) => {
						draft.from = from;
						draft.to = to;
					}}
				/>
			</div>
		</div>
		<div class="flex justify-end gap-2.5">
			<Button type="button" variant="outline" class="min-h-11" onclick={clear}>ล้างตัวกรอง</Button>
			<Button type="submit" class="min-h-11 px-5">ค้นหา</Button>
		</div>
	</form>

	{#if found.length === 0}
		<p class="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-600">
			ไม่พบใบบริจาคตามเงื่อนไขที่เลือก
		</p>
	{:else}
		<ul class="space-y-3 @2xl:hidden">
			{#each shown as slip (slip.donation_id)}
				<li class="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
					<div class="flex items-center justify-between gap-2">
						<span class="font-bold text-slate-900">{donorSlipLabel(slip)}</span>
						<DonorSlipBadge status={slip.status} />
					</div>
					<p class="mt-2 break-words text-slate-800">{donorSlipItems(slip, unitLabel)}</p>
					<p class="mt-1 text-sm break-words text-slate-600">
						จอง {day(slip.declared_at)} · {slip.shelter_name} · {delivery(slip)}
					</p>
					{#if dueDay(slip)}<p class="text-sm text-amber-800">{dueDay(slip)}</p>{/if}
					{@render more(slip, 'mt-3 min-h-11 w-full')}
				</li>
			{/each}
		</ul>

		<div class="hidden overflow-hidden rounded-2xl border border-slate-200 bg-white @2xl:block">
			<Table.Root>
				<Table.Header>
					<Table.Row class="bg-slate-50 hover:bg-slate-50">
						<Table.Head class="px-3.5">เลขใบ</Table.Head>
						<Table.Head class="hidden px-3.5 @5xl:table-cell">วันที่จอง</Table.Head>
						<Table.Head class="px-3.5">ศูนย์</Table.Head>
						<Table.Head class="px-3.5">รายการ</Table.Head>
						<Table.Head class="hidden px-3.5 @5xl:table-cell">วิธีส่ง</Table.Head>
						<Table.Head class="px-3.5">สถานะ</Table.Head>
						<Table.Head class="px-3.5">จัดการ</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each shown as slip (slip.donation_id)}
						<Table.Row>
							<Table.Cell class="px-3.5 py-3">
								<span class="font-bold text-slate-900">{donorSlipLabel(slip)}</span>
								<span class="block text-slate-600 @5xl:hidden">{day(slip.declared_at)}</span>
								{#if dueDay(slip)}
									<span class="block text-amber-800 @5xl:hidden">{dueDay(slip)}</span>
								{/if}
							</Table.Cell>
							<Table.Cell class="hidden px-3.5 py-3 @5xl:table-cell">
								{day(slip.declared_at)}
								{#if dueDay(slip)}<span class="block text-amber-800">{dueDay(slip)}</span>{/if}
							</Table.Cell>
							<Table.Cell class="px-3.5 py-3 whitespace-normal">{slip.shelter_name}</Table.Cell>
							<Table.Cell class="px-3.5 py-3 whitespace-normal">
								{donorSlipItems(slip, unitLabel)}
							</Table.Cell>
							<Table.Cell class="hidden px-3.5 py-3 @5xl:table-cell">{delivery(slip)}</Table.Cell>
							<Table.Cell class="px-3.5 py-3"><DonorSlipBadge status={slip.status} /></Table.Cell>
							<Table.Cell class="px-3.5 py-3">{@render more(slip, 'min-h-11')}</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</div>
	{/if}

	<div class="flex flex-col items-center gap-2">
		<PaginationControls bind:page count={found.length} perPage={PAGE_SIZE} />
		<p class="text-sm text-slate-600" aria-live="polite">
			ทั้งหมด <span class="tabular-nums">{found.length}</span> ใบ
		</p>
	</div>
</div>
