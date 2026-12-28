<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import * as Table from '$lib/components/ui/table/index.js';
	import PaginationControls from '$lib/components/pagination-controls.svelte';
	import LoadingScreen from '$lib/components/loading-screen.svelte';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Checkbox } from '$lib/components/ui/checkbox/index.js';
	import * as Select from '$lib/components/ui/select/index.js';
	import { toast } from 'svelte-sonner';
	import Plus from '@lucide/svelte/icons/plus';
	import Search from '@lucide/svelte/icons/search';
	import FolderOpen from '@lucide/svelte/icons/folder-open';
	import Upload from '@lucide/svelte/icons/upload';
	import Pencil from '@lucide/svelte/icons/pencil';
	import {
		useHouseholdsPaginated,
		useEvacuees,
		useCancelPreRegistration,
		listMatchingHouseholdIds,
		listCancellableHouseholdIds,
		canCancelHouseholdPreRegistration,
		householdStatusSchema,
		groupPetsBySpecies,
		petSpeciesLabel,
		type HouseholdStatus
	} from '$lib/features/people';
	import { authStore } from '$lib/stores/auth.svelte';
	import { canCancelHold } from '$lib/auth/roles';
	import { getShelterCode } from '$lib/db/shelter';

	const PAGE_SIZE = 10;
	let currentPage = $state(1);
	let search = $state('');
	let selectedStatus = $state('');
	let selectedIds = $state<string[]>([]);
	let isSelectingAllMatching = $state(false);
	let isBulkCancelling = $state(false);

	const canCancel = $derived(canCancelHold(authStore.user?.roles ?? []));

	const statusConfig = {
		pre_registered: {
			label: 'ลงทะเบียนล่วงหน้า',
			colorClass:
				'bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
		},
		reserved: {
			label: 'จอง',
			colorClass:
				'bg-fuchsia-100 dark:bg-fuchsia-950 text-fuchsia-700 dark:text-fuchsia-300 border-fuchsia-200 dark:border-fuchsia-800'
		},
		arriving: {
			label: 'รายงานตัวแล้ว · รอจัดโซน',
			colorClass:
				'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
		},
		checked_in: {
			label: 'อยู่ในศูนย์',
			colorClass:
				'bg-green-100 dark:bg-green-950 text-green-700 dark:text-green-300 border-green-200 dark:border-green-800'
		},
		checked_out: {
			label: 'ออกจากศูนย์แล้ว',
			colorClass:
				'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
		},
		cancelled: {
			label: 'ยกเลิกการจอง',
			colorClass:
				'bg-slate-100 dark:bg-slate-950 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-800'
		},
		merged: {
			label: 'รวมแล้ว',
			colorClass:
				'bg-violet-100 dark:bg-violet-950 text-violet-700 dark:text-violet-300 border-violet-200 dark:border-violet-800'
		}
	} satisfies Record<HouseholdStatus, { label: string; colorClass: string }>;

	const statusOptions = householdStatusSchema.options.map((value) => ({
		value,
		label: statusConfig[value].label
	}));

	const allEvacueesQuery = useEvacuees();
	const cancelHousehold = useCancelPreRegistration();

	/** Free-text zone/community — search matches stored strings directly (CR-137). */
	const searchLabels = { municipalityZone: {}, community: {} };

	const filters = $derived({
		status: (selectedStatus || undefined) as HouseholdStatus | undefined
	});

	const householdsQuery = useHouseholdsPaginated(
		() => currentPage,
		() => PAGE_SIZE,
		() => search,
		() => searchLabels,
		() => filters
	);

	const items = $derived(householdsQuery.data?.items ?? []);
	const total = $derived(householdsQuery.data?.total ?? 0);

	const pageIds = $derived(items.map((h) => h._id));
	const allPageSelected = $derived(
		pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id))
	);
	const somePageSelected = $derived(
		pageIds.some((id) => selectedIds.includes(id)) && !allPageSelected
	);
	const selectedEligibleCount = $derived(
		items.filter((h) => selectedIds.includes(h._id) && canCancelHouseholdPreRegistration(h)).length
	);
	// Selection survives paging, so rows picked on another page are not in `items` and their status
	// is unknown here. Keep the button when any such row is selected and settle the real set on click.
	const hasUnseenSelection = $derived(selectedIds.some((id) => !pageIds.includes(id)));
	const canBulkCancel = $derived(selectedEligibleCount > 0 || hasUnseenSelection);

	function clearSelection() {
		selectedIds = [];
	}

	function resetPageOnFilter() {
		currentPage = 1;
		clearSelection();
	}

	function toggleId(id: string, checked: boolean | 'indeterminate') {
		if (checked === true) {
			if (!selectedIds.includes(id)) selectedIds = [...selectedIds, id];
			return;
		}
		selectedIds = selectedIds.filter((x) => x !== id);
	}

	function toggleSelectPage(checked: boolean | 'indeterminate') {
		if (checked === true) {
			const next = [...selectedIds];
			for (const id of pageIds) {
				if (!next.includes(id)) next.push(id);
			}
			selectedIds = next;
			return;
		}
		selectedIds = selectedIds.filter((id) => !pageIds.includes(id));
	}

	async function selectAllMatching() {
		isSelectingAllMatching = true;
		try {
			selectedIds = await listMatchingHouseholdIds(search, searchLabels, filters);
			toast.success(`เลือกแล้ว ${selectedIds.length} ครอบครัวตามตัวกรอง`);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'เลือกทั้งหมดไม่สำเร็จ');
		} finally {
			isSelectingAllMatching = false;
		}
	}

	async function handleBulkCancel() {
		if (!canCancel || selectedIds.length === 0) return;

		isBulkCancelling = true;
		let cancellableIds: string[];
		try {
			cancellableIds = await listCancellableHouseholdIds(selectedIds);
		} catch (err) {
			isBulkCancelling = false;
			toast.error(err instanceof Error ? err.message : 'ตรวจสอบรายการที่ยกเลิกได้ไม่สำเร็จ');
			return;
		}

		if (cancellableIds.length === 0) {
			isBulkCancelling = false;
			toast.info('ไม่มีครอบครัวที่ยกเลิกได้ในสิ่งที่เลือก');
			return;
		}

		const skipped = selectedIds.length - cancellableIds.length;
		const skippedNote =
			skipped > 0 ? `\n(ข้าม ${skipped} ครอบครัวที่ไม่ใช่สถานะลงทะเบียนล่วงหน้า)` : '';
		if (
			!window.confirm(
				`ยืนยันยกเลิกการลงทะเบียนล่วงหน้าของ ${cancellableIds.length} ครอบครัวหรือไม่?${skippedNote}`
			)
		) {
			isBulkCancelling = false;
			return;
		}

		const ctx = { shelterCode: getShelterCode(), createdBy: authStore.user?.name ?? 'staff' };
		let ok = 0;
		let failed = 0;
		for (const id of cancellableIds) {
			try {
				await cancelHousehold.mutateAsync({ householdId: id, ctx });
				ok += 1;
			} catch {
				failed += 1;
			}
		}
		isBulkCancelling = false;
		clearSelection();
		if (ok > 0) toast.success(`ยกเลิกการลงทะเบียนล่วงหน้าสำเร็จ ${ok} ครอบครัว`);
		if (failed > 0) toast.error(`ยกเลิกไม่สำเร็จ ${failed} ครอบครัว`);
	}
</script>

<div class="flex flex-col gap-6 p-4 sm:p-6">
	<!-- Header -->
	<div class="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
		<div class="space-y-1">
			<h2 class="text-lg font-bold tracking-tight text-foreground">ทะเบียนครอบครัว</h2>
			<p class="text-sm text-muted-foreground">
				จำนวนทั้งหมด
				<span class="ml-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-bold text-primary"
					>{total} ครอบครัว</span
				>
			</p>
		</div>
		<div class="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
			<Button
				variant="outline"
				size="sm"
				class="min-h-11 w-full sm:w-auto"
				onclick={() => goto(resolve('/back-office/households/import'))}
			>
				<Upload class="h-3.5 w-3.5" />
				นำเข้าจาก Excel
			</Button>
			<Button
				variant="outline"
				size="sm"
				class="min-h-11 w-full sm:w-auto"
				onclick={() => goto(resolve('/back-office/households/pre-register'))}
			>
				<Plus class="h-3.5 w-3.5" />
				ลงทะเบียนล่วงหน้า
			</Button>
			<Button
				size="sm"
				class="min-h-11 w-full sm:w-auto"
				onclick={() => goto(resolve('/back-office/households/new'))}
			>
				<Plus class="h-3.5 w-3.5" />
				จัดกลุ่มผู้เข้าพักเป็นครอบครัว
			</Button>
		</div>
	</div>

	<!-- Filters -->
	<div class="grid w-full grid-cols-1 gap-3 md:grid-cols-2">
		<div class="w-full min-w-0 space-y-2">
			<label for="household-search" class="text-xs font-semibold text-foreground">ค้นหา</label>
			<div class="relative">
				<Search class="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
				<Input
					id="household-search"
					type="text"
					placeholder="ค้นหาชื่อครอบครัว, เขต หรือ หัวหน้า..."
					bind:value={search}
					oninput={resetPageOnFilter}
					class="h-11 rounded-xl bg-background pl-9 shadow-xs"
				/>
			</div>
		</div>
		<div class="w-full min-w-0 space-y-2">
			<label for="household-status-filter" class="text-xs font-semibold text-foreground"
				>สถานะ</label
			>
			<Select.Root type="single" bind:value={selectedStatus} onValueChange={resetPageOnFilter}>
				<Select.Trigger
					id="household-status-filter"
					class="h-11 w-full min-w-0 rounded-xl bg-background px-3 shadow-xs data-[size=default]:h-11"
					aria-label="สถานะครอบครัว"
				>
					<span class="truncate">
						{statusOptions.find((option) => option.value === selectedStatus)?.label ?? 'ทุกสถานะ'}
					</span>
				</Select.Trigger>
				<Select.Content>
					<Select.Item value="" label="ทุกสถานะ" />
					{#each statusOptions as option (option.value)}
						<Select.Item value={option.value} label={option.label} />
					{/each}
				</Select.Content>
			</Select.Root>
		</div>
	</div>

	{#if selectedIds.length > 0}
		<div
			class="sticky top-[var(--bo-evacuee-selection-top,var(--bo-sticky-top))] z-10 flex flex-col gap-3 rounded-xl border border-border bg-card/95 px-4 py-3 shadow-sm backdrop-blur supports-backdrop-filter:bg-card/80 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between"
		>
			<p class="text-sm font-medium text-foreground">
				เลือกแล้ว <span class="text-primary tabular-nums">{selectedIds.length}</span> ครอบครัว
				{#if canCancel && selectedEligibleCount > 0}
					<span class="text-muted-foreground">
						· ยกเลิกได้บนหน้านี้ {selectedEligibleCount} ครอบครัว</span
					>
				{/if}
			</p>
			<div class="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap">
				<Button
					variant="outline"
					size="sm"
					class="min-h-11 w-full sm:w-auto"
					onclick={selectAllMatching}
					disabled={isSelectingAllMatching || total === 0}
				>
					{isSelectingAllMatching ? 'กำลังเลือก...' : 'เลือกทั้งหมดตามตัวกรอง'}
				</Button>
				<Button variant="ghost" size="sm" class="min-h-11 w-full sm:w-auto" onclick={clearSelection}
					>ล้างการเลือก</Button
				>
				{#if canCancel && canBulkCancel}
					<Button
						variant="destructive"
						size="sm"
						class="min-h-11 w-full sm:w-auto"
						onclick={handleBulkCancel}
						disabled={isBulkCancelling || selectedIds.length === 0}
					>
						{isBulkCancelling ? 'กำลังยกเลิก...' : 'ยกเลิกการลงทะเบียนล่วงหน้า'}
					</Button>
				{/if}
			</div>
		</div>
	{/if}

	<!-- List -->
	{#if householdsQuery.isLoading}
		<LoadingScreen />
	{:else if householdsQuery.isError}
		<div
			class="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
		>
			เกิดข้อผิดพลาด: {householdsQuery.error?.message}
		</div>
	{:else if items.length === 0}
		<div
			class="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border py-20"
		>
			<FolderOpen class="h-10 w-10 text-muted-foreground/30" />
			<p class="text-sm text-muted-foreground">ไม่พบข้อมูลครอบครัวในระบบ</p>
		</div>
	{:else}
		<!-- Mobile card list (< md) -->
		<div class="space-y-3 md:hidden">
			<div
				class="flex items-center gap-3 rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-2xs"
			>
				<Checkbox
					checked={allPageSelected}
					indeterminate={somePageSelected}
					onCheckedChange={toggleSelectPage}
					aria-label="เลือกทั้งหน้า"
				/>
				<span class="text-sm font-semibold text-slate-700">เลือกทั้งหน้า</span>
			</div>

			{#each items as h (h._id)}
				{@const head = allEvacueesQuery.data?.find((e) => e._id === h.head_evacuee_id)}
				{@const headName = head ? `${head.first_name} ${head.last_name}` : '—'}
				{@const members = allEvacueesQuery.data?.filter((e) => e.household_id === h._id) ?? []}
				{@const config = statusConfig[h.status]}
				<article
					class="rounded-xl border border-slate-200/80 bg-white p-4 shadow-2xs transition-colors"
				>
					<div class="flex items-start gap-3">
						<Checkbox
							class="mt-1"
							checked={selectedIds.includes(h._id)}
							onCheckedChange={(checked) => toggleId(h._id, checked)}
							aria-label={`เลือก ${h.label}`}
						/>
						<div class="min-w-0 flex-1 space-y-3">
							<div class="flex items-start justify-between gap-2">
								<div class="min-w-0">
									<h3 class="text-base font-bold text-slate-900">{h.label}</h3>
									<p class="mt-1 text-sm text-slate-500">
										หัวหน้า <span class="font-semibold text-slate-700">{headName}</span>
									</p>
								</div>
								<span
									class="inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-xs font-medium {config.colorClass}"
								>
									{config.label}
								</span>
							</div>

							<div class="space-y-1.5">
								<p class="text-xs font-semibold text-slate-500">สมาชิก</p>
								<div class="flex flex-wrap gap-1.5">
									{#if members.length > 0}
										{#each members as m (m._id)}
											<span
												class="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-700"
												>{m.first_name} {m.last_name}</span
											>
										{/each}
									{:else}
										<span class="text-sm text-slate-500 italic">ไม่มีสมาชิก</span>
									{/if}
								</div>
							</div>

							<div class="flex flex-wrap gap-1.5">
								{#if h.municipality_zone || h.community}
									{#if h.municipality_zone}
										<span
											class="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-xs font-medium text-sky-900"
											>{h.municipality_zone}</span
										>
									{/if}
									{#if h.community}
										<span
											class="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-900"
											>{h.community}</span
										>
									{/if}
								{:else}
									<span class="text-sm text-slate-500 italic">ไม่ระบุเขต/ชุมชน</span>
								{/if}
							</div>

							{#if h.pets && h.pets.length > 0}
								<div class="flex flex-wrap gap-1.5">
									{#each groupPetsBySpecies(h.pets) as p (`${h._id}-pet-${p.species}`)}
										<span
											class="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-semibold text-slate-700"
											>{petSpeciesLabel(p.species)} {p.count}</span
										>
									{/each}
								</div>
							{/if}

							<Button
								variant="outline"
								size="sm"
								class="min-h-11 w-full"
								onclick={() => goto(resolve(`/back-office/households/edit/${h._id}`))}
							>
								<Pencil class="h-3.5 w-3.5" />
								แก้ไข
							</Button>
						</div>
					</div>
				</article>
			{/each}
		</div>

		<!-- Desktop table (md+) -->
		<div class="hidden overflow-x-auto rounded-xl border border-border shadow-sm md:block">
			<Table.Root>
				<Table.Header>
					<Table.Row class="bg-muted/40 hover:bg-muted/40">
						<Table.Head class="w-12">
							<Checkbox
								checked={allPageSelected}
								indeterminate={somePageSelected}
								onCheckedChange={toggleSelectPage}
								aria-label="เลือกทั้งหน้า"
							/>
						</Table.Head>
						<Table.Head class="font-semibold text-foreground">ชื่อครอบครัว</Table.Head>
						<Table.Head class="font-semibold text-foreground">ผู้ติดต่อหลัก</Table.Head>
						<Table.Head class="font-semibold text-foreground">สมาชิก</Table.Head>
						<Table.Head class="font-semibold text-foreground">เขต / ชุมชน</Table.Head>
						<Table.Head class="font-semibold text-foreground">สัตว์เลี้ยง</Table.Head>
						<Table.Head class="font-semibold text-foreground">สถานะ</Table.Head>
						<Table.Head class="text-center font-semibold text-foreground">จัดการ</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each items as h (h._id)}
						{@const head = allEvacueesQuery.data?.find((e) => e._id === h.head_evacuee_id)}
						{@const headName = head ? `${head.first_name} ${head.last_name}` : '—'}
						{@const members = allEvacueesQuery.data?.filter((e) => e.household_id === h._id) ?? []}
						<Table.Row class="transition-colors hover:bg-muted/20">
							<Table.Cell>
								<Checkbox
									checked={selectedIds.includes(h._id)}
									onCheckedChange={(checked) => toggleId(h._id, checked)}
									aria-label={`เลือก ${h.label}`}
								/>
							</Table.Cell>
							<Table.Cell class="font-semibold text-foreground">{h.label}</Table.Cell>
							<Table.Cell class="font-medium text-foreground">{headName}</Table.Cell>
							<Table.Cell>
								<div class="flex flex-wrap gap-1">
									{#if members.length > 0}
										{#each members as m (m._id)}
											<span
												class="rounded-full bg-muted px-2 py-0.5 text-2xs font-medium text-foreground"
												>{m.first_name} {m.last_name}</span
											>
										{/each}
									{:else}
										<span class="text-2xs text-muted-foreground italic">ไม่มีสมาชิก</span>
									{/if}
								</div>
							</Table.Cell>
							<Table.Cell>
								<div class="flex flex-wrap gap-1">
									{#if h.municipality_zone || h.community}
										{#if h.municipality_zone}
											<span
												class="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-2xs font-medium text-blue-700"
												>{h.municipality_zone}</span
											>
										{/if}
										{#if h.community}
											<span
												class="rounded-full border border-green-200 bg-green-50 px-2 py-0.5 text-2xs font-medium text-green-700"
												>{h.community}</span
											>
										{/if}
									{:else}
										<span class="text-2xs text-muted-foreground italic">ไม่ระบุ</span>
									{/if}
								</div>
							</Table.Cell>
							<Table.Cell>
								<div class="flex flex-wrap gap-1">
									{#if h.pets && h.pets.length > 0}
										{#each groupPetsBySpecies(h.pets) as p (`${h._id}-pet-${p.species}`)}
											<span
												class="rounded-full bg-secondary px-2 py-0.5 text-2xs font-semibold text-secondary-foreground"
												>{petSpeciesLabel(p.species)} {p.count}</span
											>
										{/each}
									{:else}
										<span class="text-2xs text-muted-foreground">ไม่มี</span>
									{/if}
								</div>
							</Table.Cell>
							<Table.Cell>
								{@const config = statusConfig[h.status]}
								<span
									class="inline-flex items-center rounded-full border px-2 py-0.5 text-2xs font-medium {config.colorClass}"
								>
									{config.label}
								</span>
							</Table.Cell>
							<Table.Cell class="text-center">
								<Button
									variant="outline"
									size="sm"
									onclick={() => goto(resolve(`/back-office/households/edit/${h._id}`))}
								>
									<Pencil class="h-3.5 w-3.5" />
									แก้ไข
								</Button>
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</div>

		<PaginationControls bind:page={currentPage} count={total} perPage={PAGE_SIZE} />
	{/if}
</div>
