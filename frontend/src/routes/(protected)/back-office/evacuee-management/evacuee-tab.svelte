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
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { toast } from 'svelte-sonner';
	import Users from '@lucide/svelte/icons/users';
	import Search from '@lucide/svelte/icons/search';
	import LogIn from '@lucide/svelte/icons/log-in';
	import Eye from '@lucide/svelte/icons/eye';
	import * as Tooltip from '$lib/components/ui/tooltip/index.js';
	import UserX from '@lucide/svelte/icons/user-x';
	import {
		useEvacueesPaginated,
		useCheckInEvacuee,
		useCancelEvacueePreRegistration,
		listMatchingEvacueeIds,
		listCancellableEvacueeIds,
		canCheckInEvacuee,
		canCancelEvacueePreRegistration,
		migrateVulnerableGroupCode,
		stayStatusSchema,
		zoneLabel,
		StayStatusBadge,
		STATUS_LABELS,
		EVACUEE_SORTS,
		EVACUEE_SORT_LABELS,
		DEFAULT_EVACUEE_SORT,
		isEvacueeSort,
		type Evacuee,
		type EvacueeSort,
		type StayStatus
	} from '$lib/features/people';
	import { authStore } from '$lib/stores/auth.svelte';
	import { canCancelHold } from '$lib/auth/roles';
	import { getShelterCode } from '$lib/db/shelter';
	import { shelterStore } from '$lib/stores/shelter.svelte';
	import { useShelter } from '$lib/features/shelters';
	import {
		useMasterData,
		formatMasterLabel,
		formatMasterLabelByCode,
		CR112_VULNERABLE_GROUP_ACTIVE
	} from '$lib/features/master-data';

	const PAGE_SIZE = 10;
	let currentPage = $state(1);
	let search = $state('');
	let selectedType = $state('');
	let selectedZone = $state('');
	let selectedStatus = $state('');
	let selectedSort = $state<EvacueeSort>(DEFAULT_EVACUEE_SORT);
	let selectedIds = $state<string[]>([]);
	let isSelectingAllMatching = $state(false);
	let isBulkCancelling = $state(false);
	let zoneDialogOpen = $state(false);
	let zoneDialogEvacuee = $state.raw<Evacuee | null>(null);
	let pickedZone = $state('');

	const shelterQuery = useShelter(() => shelterStore.selectedShelterCode ?? getShelterCode());
	const vulnerableGroupQuery = useMasterData(() => 'vulnerable_group');
	const canCancel = $derived(canCancelHold(authStore.user?.roles ?? []));

	const statusOptions = stayStatusSchema.options.map((value) => ({
		value,
		label: STATUS_LABELS[value] ?? value
	}));

	const sortOptions = EVACUEE_SORTS.map((value) => ({ value, label: EVACUEE_SORT_LABELS[value] }));

	const masterVulnerableItems = $derived(vulnerableGroupQuery.data?.items ?? []);

	function vulnerableGroupLabel(code: string): string {
		const migrated = migrateVulnerableGroupCode(code);
		const fromMaster =
			masterVulnerableItems.find((item) => item.code === migrated) ??
			masterVulnerableItems.find((item) => item.code === code);
		if (fromMaster) return formatMasterLabel(fromMaster, 'th');
		const fallback = CR112_VULNERABLE_GROUP_ACTIVE.find((item) => item.code === migrated);
		if (fallback) return formatMasterLabel(fallback, 'th');
		// Hide unresolved legacy ULID codes (`item_*`); keep free-text / semantic unknowns.
		return formatMasterLabelByCode(migrated, masterVulnerableItems, 'th');
	}

	function vulnerableGroupChips(evacuee: Evacuee): { code: string; label: string }[] {
		return (evacuee.vulnerable_groups ?? [])
			.map((code) => ({ code, label: vulnerableGroupLabel(code) }))
			.filter((chip) => chip.label.length > 0);
	}

	const vulnerableTypeOptions = $derived.by(() => {
		const supported = shelterQuery.data?.admission_policy?.supported_vulnerable_groups ?? [];
		return supported.map((code) => {
			const value = migrateVulnerableGroupCode(code);
			return { value, label: vulnerableGroupLabel(value) || value };
		});
	});

	const zoneOptions = $derived(
		(shelterQuery.data?.zones ?? []).map((zone) => ({ value: zone.code, label: zone.name }))
	);

	const filters = $derived({
		specialNeed: selectedType || undefined,
		zone: selectedZone || undefined,
		status: (selectedStatus || undefined) as StayStatus | undefined
	});

	const query = useEvacueesPaginated(
		() => currentPage,
		() => PAGE_SIZE,
		() => search,
		() => filters,
		() => selectedSort
	);

	const checkIn = useCheckInEvacuee();
	const cancelEvacuee = useCancelEvacueePreRegistration();

	const items = $derived(query.data?.items ?? []);
	const total = $derived(query.data?.total ?? 0);

	const pageIds = $derived(items.map((e) => e._id));
	const allPageSelected = $derived(
		pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id))
	);
	const somePageSelected = $derived(
		pageIds.some((id) => selectedIds.includes(id)) && !allPageSelected
	);
	const selectedEligibleCount = $derived(
		items.filter((e) => selectedIds.includes(e._id) && canCancelEvacueePreRegistration(e)).length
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

	// Sorting reorders the same set, so the selection stays; only the page resets.
	function handleSortChange(value: string) {
		selectedSort = isEvacueeSort(value) ? value : DEFAULT_EVACUEE_SORT;
		currentPage = 1;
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
			selectedIds = await listMatchingEvacueeIds(search, filters);
			toast.success(`เลือกแล้ว ${selectedIds.length} รายการตามตัวกรอง`);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'เลือกทั้งหมดไม่สำเร็จ');
		} finally {
			isSelectingAllMatching = false;
		}
	}

	async function submitCheckIn(evacuee: Evacuee, zone: string) {
		const ctx = { shelterCode: getShelterCode(), createdBy: authStore.user?.name ?? 'staff' };
		try {
			await checkIn.mutateAsync({ evacuee, ctx, zone });
			toast.success(`เช็คอิน ${evacuee.first_name} ${evacuee.last_name} แล้ว`);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'เช็คอินไม่สำเร็จ');
		}
	}

	function handleCheckIn(evacuee: Evacuee) {
		const zone = evacuee.current_stay.zone?.trim() ?? '';
		if (zone) {
			void submitCheckIn(evacuee, zone);
			return;
		}
		zoneDialogEvacuee = evacuee;
		pickedZone = '';
		zoneDialogOpen = true;
	}

	async function confirmZoneAndCheckIn() {
		const evacuee = zoneDialogEvacuee;
		const zone = pickedZone.trim();
		if (!evacuee || !zone) return;
		zoneDialogOpen = false;
		await submitCheckIn(evacuee, zone);
	}

	async function handleBulkCancel() {
		if (!canCancel || selectedIds.length === 0) return;

		isBulkCancelling = true;
		let cancellableIds: string[];
		try {
			cancellableIds = await listCancellableEvacueeIds(selectedIds);
		} catch (err) {
			isBulkCancelling = false;
			toast.error(err instanceof Error ? err.message : 'ตรวจสอบรายการที่ยกเลิกได้ไม่สำเร็จ');
			return;
		}

		if (cancellableIds.length === 0) {
			isBulkCancelling = false;
			toast.info('ไม่มีรายการที่ยกเลิกได้ในสิ่งที่เลือก');
			return;
		}

		const skipped = selectedIds.length - cancellableIds.length;
		const skippedNote =
			skipped > 0 ? `\n(ข้าม ${skipped} รายการที่ไม่ใช่สถานะลงทะเบียนล่วงหน้า)` : '';
		if (
			!window.confirm(
				`ยืนยันยกเลิกการลงทะเบียนล่วงหน้าของ ${cancellableIds.length} รายการหรือไม่?${skippedNote}`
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
				await cancelEvacuee.mutateAsync({ evacueeId: id, ctx });
				ok += 1;
			} catch {
				failed += 1;
			}
		}
		isBulkCancelling = false;
		clearSelection();
		if (ok > 0) toast.success(`ยกเลิกการลงทะเบียนล่วงหน้าสำเร็จ ${ok} รายการ`);
		if (failed > 0) toast.error(`ยกเลิกไม่สำเร็จ ${failed} รายการ`);
	}

	$effect(() => {
		if (shelterQuery.isLoading || vulnerableGroupQuery.isLoading) return;
		if (selectedType && !vulnerableTypeOptions.some((option) => option.value === selectedType)) {
			selectedType = '';
			resetPageOnFilter();
		}
		if (selectedZone && !zoneOptions.some((option) => option.value === selectedZone)) {
			selectedZone = '';
			resetPageOnFilter();
		}
	});
</script>

<div class="flex flex-col gap-6 p-4 sm:p-6">
	<!-- Header -->
	<div class="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
		<div class="space-y-1">
			<h2 class="text-lg font-bold tracking-tight text-foreground">ทะเบียนผู้พักพิง</h2>
			<p class="text-sm text-muted-foreground">
				จำนวนทั้งหมด
				<span class="ml-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-bold text-primary"
					>{total} คน</span
				>
			</p>
		</div>
		<Button
			class="min-h-11 w-full sm:w-auto"
			size="sm"
			onclick={() => goto(resolve('/onsite/people'))}
		>
			<Users class="h-3.5 w-3.5" />
			เริ่มลงทะเบียน
		</Button>
	</div>

	<!-- Filters -->
	<div class="grid w-full grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-5">
		<div class="w-full min-w-0 space-y-2">
			<label for="evacuee-search" class="text-xs font-semibold text-foreground">ค้นหา</label>
			<div class="relative">
				<Search
					class="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground"
				/>
				<Input
					id="evacuee-search"
					type="search"
					placeholder="ค้นหาชื่อ รหัสประจำตัว หรือเบอร์โทรศัพท์..."
					bind:value={search}
					oninput={resetPageOnFilter}
					class="h-11 rounded-xl bg-background pl-9 shadow-xs"
				/>
			</div>
		</div>

		<div class="w-full min-w-0 space-y-2">
			<label for="evacuee-type-filter" class="text-xs font-semibold text-foreground"
				>ประเภทผู้เข้าพัก</label
			>
			<Select.Root
				type="single"
				bind:value={selectedType}
				onValueChange={resetPageOnFilter}
				disabled={shelterQuery.isLoading || vulnerableGroupQuery.isLoading}
			>
				<Select.Trigger
					id="evacuee-type-filter"
					class="h-11 w-full min-w-0 rounded-xl bg-background px-3 shadow-xs data-[size=default]:h-11"
					aria-label="ประเภทผู้เข้าพัก"
				>
					<span class="truncate">
						{vulnerableTypeOptions.find((option) => option.value === selectedType)?.label ??
							'ทุกประเภท'}
					</span>
				</Select.Trigger>
				<Select.Content>
					<Select.Item value="" label="ทุกประเภท" />
					{#if vulnerableTypeOptions.length === 0}
						<Select.Item
							value="__no_supported_type"
							label="ไม่มีกลุ่มเปราะบางที่เปิดใช้"
							disabled
						/>
					{:else}
						{#each vulnerableTypeOptions as option (option.value)}
							<Select.Item value={option.value} label={option.label} />
						{/each}
					{/if}
				</Select.Content>
			</Select.Root>
		</div>

		<div class="w-full min-w-0 space-y-2">
			<label for="evacuee-zone-filter" class="text-xs font-semibold text-foreground"
				>โซนที่จัดสรร</label
			>
			<Select.Root
				type="single"
				bind:value={selectedZone}
				onValueChange={resetPageOnFilter}
				disabled={shelterQuery.isLoading}
			>
				<Select.Trigger
					id="evacuee-zone-filter"
					class="h-11 w-full min-w-0 rounded-xl bg-background px-3 shadow-xs data-[size=default]:h-11"
					aria-label="โซนที่จัดสรร"
				>
					<span class="truncate">
						{zoneOptions.find((option) => option.value === selectedZone)?.label ?? 'ทุกโซน'}
					</span>
				</Select.Trigger>
				<Select.Content>
					<Select.Item value="" label="ทุกโซน" />
					{#if zoneOptions.length === 0}
						<Select.Item value="__no_zone" label="ศูนย์นี้ยังไม่มีโซน" disabled />
					{:else}
						{#each zoneOptions as option (option.value)}
							<Select.Item value={option.value} label={option.label} />
						{/each}
					{/if}
				</Select.Content>
			</Select.Root>
		</div>

		<div class="w-full min-w-0 space-y-2">
			<label for="evacuee-status-filter" class="text-xs font-semibold text-foreground">สถานะ</label>
			<Select.Root type="single" bind:value={selectedStatus} onValueChange={resetPageOnFilter}>
				<Select.Trigger
					id="evacuee-status-filter"
					class="h-11 w-full min-w-0 rounded-xl bg-background px-3 shadow-xs data-[size=default]:h-11"
					aria-label="สถานะการพักพิง"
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

		<div class="w-full min-w-0 space-y-2">
			<label
				id="evacuee-sort-label"
				for="evacuee-sort"
				class="text-xs font-semibold text-foreground">เรียง</label
			>
			<Select.Root type="single" value={selectedSort} onValueChange={handleSortChange}>
				<Select.Trigger
					id="evacuee-sort"
					class="h-11 w-full min-w-0 rounded-xl bg-background px-3 shadow-xs data-[size=default]:h-11"
					aria-labelledby="evacuee-sort-label"
				>
					<span class="truncate">{EVACUEE_SORT_LABELS[selectedSort]}</span>
				</Select.Trigger>
				<Select.Content>
					{#each sortOptions as option (option.value)}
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
				เลือกแล้ว <span class="text-primary tabular-nums">{selectedIds.length}</span> คน
				{#if canCancel && selectedEligibleCount > 0}
					<span class="text-muted-foreground">
						· ยกเลิกได้บนหน้านี้ {selectedEligibleCount} คน</span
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
	{#if query.isLoading}
		<LoadingScreen />
	{:else if query.isError}
		<div
			class="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
		>
			เกิดข้อผิดพลาด: {query.error?.message}
		</div>
	{:else if items.length === 0}
		<div
			class="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border py-20"
		>
			<UserX class="h-10 w-10 text-muted-foreground/30" />
			<p class="text-sm text-muted-foreground">ไม่พบผู้เข้าพักในระบบ</p>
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

			{#each items as e (e._id)}
				<article
					class="rounded-xl border border-slate-200/80 bg-white p-4 shadow-2xs transition-colors"
				>
					<div class="flex items-start gap-3">
						<Checkbox
							class="mt-1"
							checked={selectedIds.includes(e._id)}
							onCheckedChange={(checked) => toggleId(e._id, checked)}
							aria-label={`เลือก ${e.first_name} ${e.last_name}`}
						/>
						<div class="min-w-0 flex-1 space-y-3">
							<div class="flex items-start justify-between gap-2">
								<div class="min-w-0">
									<h3 class="text-base font-bold text-slate-900">
										{e.first_name}
										{e.last_name}
										{#if e.nickname}
											<span class="ml-1 text-sm font-normal text-slate-500">({e.nickname})</span>
										{/if}
									</h3>
									<p class="mt-1 text-sm text-slate-500">
										โซน
										<span class="font-semibold text-primary tabular-nums">
											{zoneLabel(e.current_stay.zone, shelterQuery.data?.zones ?? [])}
										</span>
									</p>
								</div>
								<StayStatusBadge status={e.current_stay.status} size="sm" />
							</div>

							<div class="flex flex-wrap gap-1.5">
								{#each vulnerableGroupChips(e) as chip (chip.code)}
									<span
										class="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-900"
										>{chip.label}</span
									>
								{:else}
									<span
										class="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs text-slate-500"
										>ทั่วไป</span
									>
								{/each}
							</div>

							<div class="flex flex-col gap-2">
								{#if canCheckInEvacuee(e)}
									<Button
										variant="outline"
										size="sm"
										class="min-h-11 w-full"
										onclick={() => handleCheckIn(e)}
										disabled={checkIn.isPending}
									>
										<LogIn class="h-3.5 w-3.5" />
										เช็คอิน
									</Button>
								{/if}
								<Button
									variant="outline"
									size="sm"
									class="min-h-11 w-full"
									onclick={() =>
										goto(resolve(`/back-office/evacuee-management/edit/evacuee/${e._id}`))}
								>
									<Eye class="h-3.5 w-3.5" />
									ดู
								</Button>
							</div>
						</div>
					</div>
				</article>
			{/each}
		</div>

		<!-- Desktop table (md+) -->
		<div class="hidden overflow-x-auto rounded-xl border border-border shadow-sm md:block">
			<Tooltip.Provider>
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
							<Table.Head class="font-semibold text-foreground">ชื่อ-นามสกุล</Table.Head>
							<Table.Head class="font-semibold text-foreground">ประเภทผู้เข้าพัก</Table.Head>
							<Table.Head class="font-semibold text-foreground">ZONE จัดสรร</Table.Head>
							<Table.Head class="text-center font-semibold text-foreground">สถานะ</Table.Head>
							<Table.Head class="font-semibold text-foreground">จัดการ</Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each items as e (e._id)}
							<Table.Row class="transition-colors hover:bg-muted/20">
								<Table.Cell>
									<Checkbox
										checked={selectedIds.includes(e._id)}
										onCheckedChange={(checked) => toggleId(e._id, checked)}
										aria-label={`เลือก ${e.first_name} ${e.last_name}`}
									/>
								</Table.Cell>
								<Table.Cell class="font-semibold text-foreground">
									{e.first_name}
									{e.last_name}
									{#if e.nickname}
										<span class="ml-1 text-xs font-normal text-muted-foreground"
											>({e.nickname})</span
										>
									{/if}
								</Table.Cell>
								<Table.Cell>
									<div class="flex flex-wrap gap-1">
										{#each vulnerableGroupChips(e) as chip (chip.code)}
											<span
												class="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-2xs font-medium text-amber-700"
												>{chip.label}</span
											>
										{:else}
											<span
												class="rounded-full bg-muted px-2.5 py-0.5 text-2xs text-muted-foreground"
												>ทั่วไป</span
											>
										{/each}
									</div>
								</Table.Cell>
								<Table.Cell>
									<span
										class="rounded-md bg-primary/10 px-2 py-1 text-xs font-semibold text-primary"
									>
										{zoneLabel(e.current_stay.zone, shelterQuery.data?.zones ?? [])}
									</span>
								</Table.Cell>
								<Table.Cell class="text-center">
									<StayStatusBadge status={e.current_stay.status} size="sm" />
								</Table.Cell>
								<Table.Cell class="text-center">
									<div class="flex items-center justify-start gap-1.5">
										<Tooltip.Root>
											<Tooltip.Trigger>
												{#snippet child({ props })}
													<Button
														{...props}
														size="icon"
														variant="outline"
														aria-label="ดู"
														class="size-8 shrink-0 rounded-full border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100 hover:text-sky-800"
														onclick={() =>
															goto(
																resolve(`/back-office/evacuee-management/edit/evacuee/${e._id}`)
															)}
													>
														<Eye class="size-4" aria-hidden="true" />
													</Button>
												{/snippet}
											</Tooltip.Trigger>
											<Tooltip.Content>ดูข้อมูลผู้พักพิง</Tooltip.Content>
										</Tooltip.Root>
										{#if canCheckInEvacuee(e)}
											<Button
												variant="outline"
												size="sm"
												onclick={() => handleCheckIn(e)}
												disabled={checkIn.isPending}
											>
												<LogIn class="h-3.5 w-3.5" />
												เช็คอิน
											</Button>
										{/if}
									</div>
								</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			</Tooltip.Provider>
		</div>

		<PaginationControls bind:page={currentPage} count={total} perPage={PAGE_SIZE} />
	{/if}
</div>

<Dialog.Root bind:open={zoneDialogOpen}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>ระบุโซนสำหรับเช็คอิน</Dialog.Title>
			<Dialog.Description>
				{#if zoneDialogEvacuee}
					{zoneDialogEvacuee.first_name} {zoneDialogEvacuee.last_name} ยังไม่ได้ระบุโซน
				{/if}
			</Dialog.Description>
		</Dialog.Header>
		{#if zoneOptions.length > 0}
			<Select.Root type="single" bind:value={pickedZone}>
				<Select.Trigger class="h-11 w-full" aria-label="เลือกโซน">
					{zoneOptions.find((option) => option.value === pickedZone)?.label ?? 'เลือกโซน'}
				</Select.Trigger>
				<Select.Content>
					{#each zoneOptions as option (option.value)}
						<Select.Item value={option.value} label={option.label} />
					{/each}
				</Select.Content>
			</Select.Root>
		{:else}
			<div class="space-y-1.5">
				<Label for="evacuee-check-in-zone">รหัสโซน</Label>
				<Input id="evacuee-check-in-zone" bind:value={pickedZone} placeholder="เช่น A1" />
			</div>
		{/if}
		<Dialog.Footer>
			<Button type="button" variant="outline" onclick={() => (zoneDialogOpen = false)}>
				ยกเลิก
			</Button>
			<Button type="button" disabled={!pickedZone.trim()} onclick={confirmZoneAndCheckIn}>
				ยืนยันเช็คอิน
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
