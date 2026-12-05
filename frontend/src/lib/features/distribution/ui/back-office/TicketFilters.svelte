<script lang="ts">
	import type { RequisitionTicketStatus, RequisitionType } from '../../domain/food-supplies';
	import { TICKET_STATUS_LABELS, getRequisitionTypeLabel } from '../model/ticket-status';
	import DatePicker from '$lib/components/date-picker.svelte';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as Select from '$lib/components/ui/select/index.js';
	import Search from '@lucide/svelte/icons/search';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';

	interface Props {
		search: string;
		destination: string | 'all';
		destinations: readonly string[];
		requisitionType?: RequisitionType | 'all';
		onSearchChange: (value: string) => void;
		onDestinationChange: (destination: string | 'all') => void;
		onTypeChange?: (type: RequisitionType | 'all') => void;
		onResetFilters?: () => void;
		/** Statuses selectable under the active workflow group. */
		statusOptions?: readonly RequisitionTicketStatus[];
		statuses?: readonly RequisitionTicketStatus[];
		onStatusesChange?: (statuses: RequisitionTicketStatus[]) => void;
		createdFrom?: string;
		createdTo?: string;
		onCreatedFromChange?: (value: string) => void;
		onCreatedToChange?: (value: string) => void;
	}

	let {
		search,
		destination,
		destinations,
		requisitionType = 'all',
		onSearchChange,
		onDestinationChange,
		onTypeChange,
		onResetFilters,
		statusOptions = [],
		statuses = [],
		onStatusesChange,
		createdFrom = '',
		createdTo = '',
		onCreatedFromChange,
		onCreatedToChange
	}: Props = $props();

	const hasActiveFilters = $derived(
		search.trim().length > 0 ||
			destination !== 'all' ||
			requisitionType !== 'all' ||
			statuses.length > 0 ||
			createdFrom !== '' ||
			createdTo !== ''
	);

	function toggleStatus(status: RequisitionTicketStatus, checked: boolean) {
		const next = checked
			? [...statuses.filter((s) => s !== status), status]
			: statuses.filter((s) => s !== status);
		onStatusesChange?.(next);
	}
</script>

<div class="space-y-3">
	<!-- Search + reset -->
	<div class="flex flex-col gap-2 sm:flex-row sm:items-center">
		<div class="relative min-w-0 flex-1">
			<Search class="absolute top-2.5 left-3 h-4 w-4 text-slate-400" aria-hidden="true" />
			<Input
				type="text"
				id="ticket-search-input"
				value={search}
				oninput={(e) => onSearchChange(e.currentTarget.value)}
				placeholder="ค้นหาเลขที่ตั๋ว, ผู้ร้องขอ, จุดหมาย..."
				aria-label="ค้นหาเลขที่ตั๋ว, ผู้ร้องขอ, จุดหมาย"
				class="h-10 w-full rounded-lg pl-9 text-sm shadow-2xs placeholder:text-slate-400"
			/>
		</div>

		{#if hasActiveFilters && onResetFilters}
			<Button
				type="button"
				variant="outline"
				onclick={onResetFilters}
				class="h-10 shrink-0 rounded-lg px-3 text-sm font-medium"
			>
				<RotateCcw class="h-3.5 w-3.5 text-slate-400" />
				ล้างตัวกรอง
			</Button>
		{/if}
	</div>

	<!-- Filters fill every row: 2 cols on phones, 3 on tablets, one row of 4 on desktop -->
	<div
		class="grid grid-cols-2 items-end gap-3 sm:grid-cols-3 lg:grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,1.6fr)]"
	>
		<div class="flex min-w-0 flex-col gap-1.5">
			<label for="requisition-type-filter" class="text-xs font-semibold text-slate-600">
				ประเภท
			</label>
			<Select.Root
				type="single"
				value={requisitionType}
				onValueChange={(val) => {
					if (val && onTypeChange) onTypeChange(val as RequisitionType | 'all');
				}}
			>
				<Select.Trigger
					id="requisition-type-filter"
					aria-label="กรองตามประเภท"
					class="h-9 w-full rounded-lg px-2.5 text-sm shadow-2xs data-[size=default]:h-9"
				>
					<span class="truncate">
						{requisitionType === 'all' ? 'ทุกประเภท' : getRequisitionTypeLabel(requisitionType)}
					</span>
				</Select.Trigger>
				<Select.Content>
					<Select.Item value="all" label="ทุกประเภท" />
					<Select.Item value="food" label="อาหาร" />
					<Select.Item value="supplies" label="พัสดุ" />
				</Select.Content>
			</Select.Root>
		</div>

		<div class="flex min-w-0 flex-col gap-1.5">
			<label for="destination-filter" class="text-xs font-semibold text-slate-600"> จุดหมาย </label>
			<Select.Root
				type="single"
				value={destination}
				onValueChange={(val) => {
					if (val) onDestinationChange(val);
				}}
			>
				<Select.Trigger
					id="destination-filter"
					aria-label="กรองตามจุดหมาย"
					class="h-9 w-full rounded-lg px-2.5 text-sm shadow-2xs data-[size=default]:h-9"
				>
					<span class="truncate">
						{destination === 'all' ? 'ทุกจุดหมาย' : destination}
					</span>
				</Select.Trigger>
				<Select.Content>
					<Select.Item value="all" label="ทุกจุดหมาย" />
					{#each destinations as dest (dest)}
						<Select.Item value={dest} label={dest} />
					{/each}
				</Select.Content>
			</Select.Root>
		</div>

		{#if onStatusesChange}
			<div class="col-span-2 flex min-w-0 flex-col gap-1.5 sm:col-span-1">
				<span class="text-xs font-semibold text-slate-600">สถานะ</span>
				<DropdownMenu.Root>
					<DropdownMenu.Trigger>
						{#snippet child({ props })}
							<Button
								{...props}
								type="button"
								variant="outline"
								aria-label="กรองตามสถานะ"
								class="h-9 w-full justify-between gap-1 rounded-lg border-input bg-white px-2.5 text-sm font-normal shadow-2xs hover:bg-slate-50"
							>
								<span class="truncate"
									>{statuses.length > 0 ? `เลือก ${statuses.length} สถานะ` : 'ทุกสถานะ'}</span
								>
								<ChevronDown class="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
							</Button>
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Content align="start" class="min-w-[200px]">
						{#each statusOptions as status (status)}
							<DropdownMenu.CheckboxItem
								checked={statuses.includes(status)}
								closeOnSelect={false}
								onCheckedChange={(checked) => toggleStatus(status, checked)}
							>
								{TICKET_STATUS_LABELS[status]}
							</DropdownMenu.CheckboxItem>
						{/each}
					</DropdownMenu.Content>
				</DropdownMenu.Root>
			</div>
		{/if}

		{#if onCreatedFromChange || onCreatedToChange}
			<div class="col-span-2 flex min-w-0 flex-col gap-1.5 sm:col-span-3 lg:col-span-1">
				<span class="text-xs font-semibold text-slate-600">วันที่สร้าง</span>
				<div class="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5">
					{#if onCreatedFromChange}
						<label for="created-from-filter" class="sr-only">ตั้งแต่วันที่</label>
						<DatePicker
							id="created-from-filter"
							class="!h-9 border-input bg-white shadow-2xs"
							bind:value={() => createdFrom, (v) => onCreatedFromChange?.(v)}
						/>
					{/if}
					{#if onCreatedFromChange && onCreatedToChange}
						<span class="text-slate-400" aria-hidden="true">–</span>
					{/if}
					{#if onCreatedToChange}
						<label for="created-to-filter" class="sr-only">ถึงวันที่</label>
						<DatePicker
							id="created-to-filter"
							class="!h-9 border-input bg-white shadow-2xs"
							bind:value={() => createdTo, (v) => onCreatedToChange?.(v)}
						/>
					{/if}
				</div>
			</div>
		{/if}
	</div>
</div>
