<script lang="ts">
	import * as Dialog from '$lib/components/ui/dialog';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Users from '@lucide/svelte/icons/users';
	import { toast } from 'svelte-sonner';
	import { authStore } from '$lib/stores/auth.svelte';
	import { getShelterCode } from '$lib/db/shelter';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import {
		useCreateMealPlanCalc,
		useUpdateMealPlanCalc,
		useOccupancyHeadcount,
		calculateMealIngredients,
		calculateMealIngredientsFromRecipe,
		calculateMealIngredientsFromCustom,
		resolveItemMasterStock,
		DEFAULT_RICE_G_PER_PERSON_MEAL,
		RECIPE_LABELS,
		MEAL_PERIOD_LABELS,
		type MealPeriod,
		type MealPlan,
		type MealPlanHeadcount,
		type CustomIngredientInput
	} from '$lib/features/kitchen';
	import { useActiveSopProfile } from '$lib/features/sop-ratios';
	import {
		useRecipes,
		useItemMasters,
		formatUnit,
		useUnitsOfMeasure,
		useUnitDimensionResolver,
		qtyInputStep,
		wholeQtyError
	} from '$lib/features/catalog';
	import { langState } from '$lib/states/i18n.svelte';
	import { useSupplyItems } from '$lib/features/supply';
	import { useStockBalance } from '$lib/features/operations';
	import { COUNT_ERROR, isCount } from '../domain/count-input';
	import { shortfallQty } from '../domain/meal-calc';
	import { CountInputGuard } from './count-input-guard.svelte';
	import CountFieldError from './count-field-error.svelte';

	// Edit draft if plan present; create if absent.
	let {
		open = $bindable(false),
		plan = null,
		defaultMode = 'sop'
	}: {
		open: boolean;
		plan?: MealPlan | null;
		defaultMode?: 'sop' | 'recipe' | 'custom';
	} = $props();
	const isEdit = $derived(plan !== null);

	let date = $state(new Date().toISOString().slice(0, 10));
	let meal = $state<MealPeriod>('lunch');
	let sourceMode = $state<'sop' | 'recipe' | 'custom'>('sop');
	let recipeId = $state<string | null>(null);
	let customLabel = $state('');
	// Custom ingredient rows with unit and quantity per person.
	let customRows = $state<{ itemId: string | null; unit: string; qtyPerPerson: number }[]>([
		{ itemId: null, unit: '', qtyPerPerson: 0 }
	]);
	let total = $state(0);
	let halal = $state(0);
	let softFood = $state(0);
	let infant = $state(0);
	let overrideReason = $state('');

	const sopProfile = useActiveSopProfile();
	const occupancy = useOccupancyHeadcount();
	const createCalc = useCreateMealPlanCalc();
	const updateCalc = useUpdateMealPlanCalc();
	const recipes = useRecipes(() => getShelterCode());
	const itemMasters = useItemMasters(() => getShelterCode());
	const unitsQuery = useUnitsOfMeasure();
	const units = $derived(unitsQuery.data ?? []);
	const unitLabel = (code: string) => formatUnit(code, units, langState.current);
	const unitDimension = useUnitDimensionResolver();
	const rowQtyError = (row: { unit: string; qtyPerPerson: number }) =>
		wholeQtyError(row.qtyPerPerson, unitDimension.resolve(row.unit));
	const supplyItems = useSupplyItems();
	const stockBalance = useStockBalance();
	// Filter supply items in "food" category.
	const foodSupplyItems = $derived((supplyItems.data ?? []).filter((i) => i.category === 'food'));

	// Filter active recipes with positive portions.
	const validRecipes = $derived(
		(recipes.data ?? []).filter(
			(r) => r.label && Number(r.standard_portions) > 0 && (!r.deactivated || r._id === recipeId)
		)
	);

	// Resolve stock item mappings for recipe preview.
	const itemInfo = $derived(resolveItemMasterStock(itemMasters.data ?? [], supplyItems.data ?? []));

	// Resolves display name for an item master or supply item id.
	function itemLabel(id: string): string {
		return (
			itemMasters.data?.find((im) => im._id === id)?.name ??
			supplyItems.data?.find((si) => si._id === id)?.name ??
			id
		);
	}

	function supplyItemLabel(itemId: string): string {
		return supplyItems.data?.find((i) => i._id === itemId)?.name ?? itemId;
	}

	function onHand(itemId: string): string {
		return stockBalance.data?.get(itemId) ?? '0';
	}

	function addCustomRow() {
		customRows = [...customRows, { itemId: null, unit: '', qtyPerPerson: 0 }];
	}

	function removeCustomRow(index: number) {
		customRows = customRows.filter((_, i) => i !== index);
	}

	// Set row unit based on picked supply item.
	function onCustomItemPick(row: { itemId: string | null; unit: string }) {
		const item = foodSupplyItems.find((i) => i._id === row.itemId);
		row.unit = item?.unit ?? '';
	}

	// Filter valid custom ingredient rows with item and positive quantity.
	const customIngredients = $derived.by((): CustomIngredientInput[] => {
		return customRows.flatMap((row) => {
			if (!row.itemId || row.qtyPerPerson <= 0) return [];
			return [{ item_id: row.itemId, unit: row.unit, qty_per_person: row.qtyPerPerson }];
		});
	});

	// Auto-fill headcount from live occupancy snapshot.
	let applied = $state(false);
	let appliedMode = $state(false);
	let editedPlanId = $state<string | null>(null);

	function fillFromOccupancy(h: MealPlanHeadcount) {
		total = h.total;
		halal = h.halal;
		softFood = h.soft_food;
		infant = h.infant;
	}

	// Determines recipe source mode of a plan.
	function planSourceMode(p: MealPlan): 'sop' | 'recipe' | 'custom' {
		if (p.recipes.some((r) => r.recipe_id.startsWith('item_master:'))) return 'recipe';
		if (p.recipes.some((r) => r.unit != null)) return 'custom';
		return 'sop';
	}

	const isLockedEdit = $derived(isEdit && sourceMode === 'recipe');
	const customQtyValid = $derived(
		!(sourceMode === 'custom' || isLockedEdit) ||
			!customRows.some((row) => row.itemId && rowQtyError(row))
	);

	$effect(() => {
		if (!open) {
			applied = false;
			appliedMode = false;
			editedPlanId = null;
			return;
		}
		if (plan) {
			if (editedPlanId !== plan._id) {
				date = plan.date;
				meal = plan.meal;
				sourceMode = planSourceMode(plan);
				recipeId = null;
				customLabel = plan.label ?? '';
				customRows =
					sourceMode === 'custom' || sourceMode === 'recipe'
						? plan.recipes.map((r) => ({
								itemId: r.recipe_id,
								unit: r.unit ?? '',
								qtyPerPerson: r.planned_qty / plan.headcount.total
							}))
						: [{ itemId: null, unit: '', qtyPerPerson: 0 }];
				fillFromOccupancy(plan.headcount);
				overrideReason = plan.override_reason ?? '';
				editedPlanId = plan._id;
			}
			return;
		}
		if (!appliedMode) {
			sourceMode = defaultMode;
			recipeId = null;
			customLabel = '';
			customRows = [{ itemId: null, unit: '', qtyPerPerson: 0 }];
			appliedMode = true;
		}
		if (!applied && occupancy.data) {
			fillFromOccupancy(occupancy.data);
			overrideReason = '';
			applied = true;
		}
	});

	const headcount = $derived<MealPlanHeadcount>({
		total,
		halal,
		soft_food: softFood,
		infant
	});

	const guard = new CountInputGuard();
	const totalError = $derived(isCount(total, 1) ? null : 'ต้องมากกว่า 0');
	const subCountErrors = $derived({
		halal: isCount(halal, 0) ? null : COUNT_ERROR,
		softFood: isCount(softFood, 0) ? null : COUNT_ERROR,
		infant: isCount(infant, 0) ? null : COUNT_ERROR
	});
	// An empty per-person box counts as 0 and the row is skipped; a negative or unparsable value is
	// an error. Unlike the headcounts, a per-person amount may be a decimal.
	const QTY_ERROR = 'ต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป';
	const isQtyValid = (qty: number | null, i: number) =>
		!guard.unparsed[`mp-qty-${i}`] && Number.isFinite(qty ?? 0) && (qty ?? 0) >= 0;
	const numbersValid = $derived(
		totalError === null &&
			Object.values(subCountErrors).every((e) => e === null) &&
			customRows.every((row, i) => isQtyValid(row.qtyPerPerson, i))
	);

	// Validate sub-counts do not exceed total.
	const subCountsValid = $derived(halal <= total && softFood <= total && infant <= total);

	// Overridden when headcount differs from occupancy snapshot.
	const isOverridden = $derived.by(() => {
		const o = occupancy.data;
		if (!o) return false;
		return (
			total !== o.total || halal !== o.halal || softFood !== o.soft_food || infant !== o.infant
		);
	});

	const overrideReasonValid = $derived(!isOverridden || overrideReason.trim().length > 0);

	function resetToOccupancy() {
		if (occupancy.data) {
			fillFromOccupancy(occupancy.data);
			overrideReason = '';
		}
	}

	const selectedRecipe = $derived(validRecipes.find((r) => r._id === recipeId) ?? null);

	const preview = $derived.by(() => {
		if (!sopProfile.data || total <= 0) return null;
		try {
			if (sourceMode === 'recipe' && !isLockedEdit) {
				if (!selectedRecipe) return null;
				return calculateMealIngredientsFromRecipe(
					selectedRecipe,
					headcount,
					itemInfo,
					sopProfile.data._id,
					sopProfile.data.version,
					new Date().toISOString()
				);
			}
			if (sourceMode === 'custom' || isLockedEdit) {
				if (!customIngredients.length) return null;
				return calculateMealIngredientsFromCustom(
					customIngredients,
					headcount,
					sopProfile.data._id,
					sopProfile.data.version,
					new Date().toISOString()
				);
			}
			return calculateMealIngredients(
				headcount,
				DEFAULT_RICE_G_PER_PERSON_MEAL,
				sopProfile.data._id,
				sopProfile.data.version,
				new Date().toISOString()
			);
		} catch {
			return null;
		}
	});

	async function handleSubmit(e: SubmitEvent) {
		e.preventDefault();
		const ctx = { shelterCode: getShelterCode(), createdBy: authStore.user?.name ?? 'staff' };
		const label =
			sourceMode === 'custom' || isLockedEdit
				? customLabel.trim() || undefined
				: sourceMode === 'recipe'
					? (selectedRecipe?.label ?? undefined)
					: undefined;
		try {
			if (plan) {
				await updateCalc.mutateAsync({
					plan,
					label,
					headcount,
					override_reason: isOverridden ? overrideReason.trim() : null,
					recipeId: sourceMode === 'recipe' && !isLockedEdit ? (recipeId ?? undefined) : undefined,
					custom: sourceMode === 'custom' || isLockedEdit ? customIngredients : undefined
				});
				toast.success(`แก้ไขแผน ${MEAL_PERIOD_LABELS[meal]} วันที่ ${date} แล้ว`);
			} else {
				await createCalc.mutateAsync({
					date,
					meal,
					label,
					headcount,
					override_reason: isOverridden ? overrideReason.trim() : null,
					recipeId: sourceMode === 'recipe' ? (recipeId ?? undefined) : undefined,
					custom: sourceMode === 'custom' ? customIngredients : undefined,
					ctx
				});
				toast.success(`สร้างแผน ${MEAL_PERIOD_LABELS[meal]} วันที่ ${date} แล้ว`);
			}
			open = false;
			overrideReason = '';
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'เกิดข้อผิดพลาด');
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="max-h-[90dvh] overflow-y-auto p-4 sm:max-w-2xl sm:p-6">
		<Dialog.Header>
			<Dialog.Title>
				{#if sourceMode === 'recipe'}
					{isEdit ? 'แก้ไขแผนจากสูตรมาตรฐาน (BOM)' : 'สร้างแผนจากสูตรมาตรฐาน (BOM)'}
				{:else if sourceMode === 'custom'}
					{isEdit ? 'แก้ไขแผนแบบกำหนดสูตรเอง' : 'สร้างแผนแบบกำหนดสูตรเอง'}
				{:else}
					{isEdit ? 'แก้ไขแผนอาหาร (SOP)' : 'สร้างแผนอาหาร (SOP)'}
				{/if}
			</Dialog.Title>
			<Dialog.Description>
				คำนวณรายการวัตถุดิบอัตโนมัติจากยอดผู้พักพิงจริง ×
				{#if sourceMode === 'recipe'}
					สูตรมาตรฐาน (BOM)
				{:else if sourceMode === 'custom'}
					วัตถุดิบที่กำหนดเอง
				{:else}
					SOP ratio
				{/if}
			</Dialog.Description>
		</Dialog.Header>

		<form onsubmit={handleSubmit} class="space-y-4">
			<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
				<div class="space-y-1.5">
					<Label for="mp-date">วันที่</Label>
					<Input
						id="mp-date"
						type="date"
						class="h-11 rounded-lg shadow-2xs sm:h-10"
						bind:value={date}
						required
						disabled={isEdit}
					/>
				</div>
				<div class="space-y-1.5">
					<Label for="mp-meal">มื้ออาหาร</Label>
					<select
						id="mp-meal"
						bind:value={meal}
						disabled={isEdit}
						class="flex h-11 w-full rounded-lg border border-input bg-white px-3 py-1 text-sm shadow-2xs focus:ring-1 focus:ring-ring focus:outline-none disabled:opacity-50 sm:h-10"
					>
						{#each Object.entries(MEAL_PERIOD_LABELS) as [value, label] (value)}
							<option {value}>{label}</option>
						{/each}
					</select>
				</div>
			</div>

			{#if sourceMode === 'custom' || isLockedEdit}
				<div class="space-y-2">
					<div class="space-y-1.5">
						<Label for="mp-custom-label">ชื่อเมนู (ไม่บังคับ)</Label>
						<Input
							class="rounded-lg shadow-2xs"
							id="mp-custom-label"
							placeholder="เช่น ข้าวไก่กรอบ"
							bind:value={customLabel}
						/>
					</div>
					<Label>วัตถุดิบ (เฉพาะหมวดหมู่อาหาร)</Label>
					{#if supplyItems.isPending}
						<p class="text-xs text-muted-foreground">กำลังโหลดรายการสินค้า...</p>
					{:else if !foodSupplyItems.length}
						<p class="text-xs text-destructive">
							ยังไม่มีรายการสินค้าหมวดหมู่ "อาหาร" ในคลัง — เพิ่มที่หน้า "รายการสินค้า" ก่อน
						</p>
					{:else}
						<div class="space-y-2">
							{#each customRows as row, i (i)}
								{@const currentUnresolved =
									row.itemId && !foodSupplyItems.some((item) => item._id === row.itemId)}
								{@const rowDim = unitDimension.resolve(row.unit)}
								{@const qtyMessage = !isQtyValid(row.qtyPerPerson, i)
									? QTY_ERROR
									: ((row.itemId ? rowQtyError(row) : undefined) ?? null)}
								<div class="flex flex-col gap-2 sm:flex-row sm:items-center">
									<select
										bind:value={row.itemId}
										onchange={() => onCustomItemPick(row)}
										class="flex h-11 min-w-0 flex-1 rounded-lg border border-input bg-white px-3 py-1 text-sm shadow-2xs focus:ring-1 focus:ring-ring focus:outline-none sm:h-10"
									>
										<option value={null} disabled>เลือกวัตถุดิบ...</option>
										{#if currentUnresolved}
											<option value={row.itemId}>
												{itemLabel(row.itemId ?? '')} — ยังไม่เชื่อมกับคลัง (เลือกใหม่เพื่อแก้)
											</option>
										{/if}
										{#each foodSupplyItems as item (item._id)}
											<option value={item._id}>{item.name} ({unitLabel(item.unit)})</option>
										{/each}
									</select>
									<div class="flex items-center gap-2">
										<Input
											id="mp-qty-{i}"
											type="number"
											min="0"
											step={qtyInputStep(rowDim)}
											class="h-11 w-full rounded-lg shadow-2xs sm:h-10 sm:w-28"
											placeholder="ต่อคน"
											aria-label="ปริมาณต่อคน"
											aria-invalid={!!qtyMessage}
											aria-describedby={qtyMessage ? `mp-qty-${i}-error` : undefined}
											{@attach guard.attach(`mp-qty-${i}`)}
											bind:value={row.qtyPerPerson}
										/>
										<Button
											type="button"
											size="sm"
											variant="outline"
											class="min-h-11 min-w-11 text-destructive hover:text-destructive sm:min-h-9 sm:min-w-9"
											onclick={() => removeCustomRow(i)}
											disabled={customRows.length <= 1}
										>
											<Trash2 class="h-3.5 w-3.5" />
											<span class="sr-only">ลบวัตถุดิบ</span>
										</Button>
									</div>
								</div>
								<CountFieldError {guard} id={`mp-qty-${i}`} message={qtyMessage} />
								{#if row.itemId && !currentUnresolved}
									<p class="pl-0.5 text-xs text-muted-foreground">
										ยอดคลังสแตนบาย ณ ศูนย์: <span class="font-medium text-foreground"
											>{onHand(row.itemId)}</span
										>
										{unitLabel(row.unit)}
									</p>
								{/if}
							{/each}
							<Button type="button" size="sm" variant="outline" onclick={addCustomRow}>
								<Plus class="mr-1 h-3.5 w-3.5" />
								เพิ่มวัตถุดิบ
							</Button>
						</div>
					{/if}
				</div>
			{/if}

			{#if sourceMode === 'recipe' && !isLockedEdit}
				<div class="space-y-1.5">
					<Label for="mp-recipe">สูตรมาตรฐาน (จากฐานสูตร BOM)</Label>
					{#if recipes.isPending}
						<p class="text-xs text-muted-foreground">กำลังโหลดสูตร...</p>
					{:else if !validRecipes.length}
						<p class="text-xs text-destructive">
							ยังไม่มีสูตรในฐานสูตร BOM — สร้างที่หน้า "ฐานสูตร BOM" ก่อน
						</p>
					{:else}
						<select
							id="mp-recipe"
							bind:value={recipeId}
							class="flex h-10 w-full rounded-lg border border-input bg-white px-3 py-1 text-sm shadow-2xs focus:ring-1 focus:ring-ring focus:outline-none"
						>
							<option value={null} disabled>เลือกสูตร...</option>
							{#each validRecipes as r (r._id)}
								<option value={r._id}>{r.label} ({r.standard_portions} ที่)</option>
							{/each}
						</select>
					{/if}
				</div>
			{/if}

			<!-- Live occupancy source (T-06) -->
			<div
				class="flex items-center justify-between gap-3 rounded-md border bg-muted/40 px-3 py-2 text-xs"
			>
				<span class="flex items-center gap-1.5 text-muted-foreground">
					<Users class="h-3.5 w-3.5" />
					{#if occupancy.isPending}
						กำลังอ่านยอดผู้พักพิง...
					{:else}
						ยอดผู้พักพิงล่าสุด (กำลังพักพิง): <span class="font-semibold text-foreground"
							>{occupancy.data?.total ?? 0}</span
						> คน
					{/if}
				</span>
				<Button
					variant="ghost"
					size="sm"
					class="text-primary hover:bg-primary/10"
					onclick={resetToOccupancy}
					disabled={!occupancy.data}
				>
					<RefreshCw class="h-3 w-3" />
					ใช้ยอดล่าสุด
				</Button>
			</div>

			<div class="space-y-1.5">
				<Label for="mp-total">จำนวนผู้พักพิงทั้งหมด (คน)</Label>
				<Input
					class="rounded-lg shadow-2xs"
					id="mp-total"
					type="number"
					min="1"
					bind:value={total}
					required
					aria-invalid={totalError !== null}
					aria-describedby={totalError ? 'mp-total-error' : undefined}
					{@attach guard.attach('mp-total')}
				/>
				<CountFieldError {guard} id="mp-total" message={totalError} />
			</div>

			<div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
				<div class="space-y-1.5">
					<Label for="mp-halal" class="text-xs">ฮาลาล</Label>
					<Input
						id="mp-halal"
						type="number"
						min="0"
						class="h-11 rounded-lg shadow-2xs sm:h-10"
						bind:value={halal}
						aria-invalid={subCountErrors.halal !== null}
						aria-describedby={subCountErrors.halal ? 'mp-halal-error' : undefined}
						{@attach guard.attach('mp-halal')}
					/>
					<CountFieldError {guard} id="mp-halal" message={subCountErrors.halal} />
				</div>
				<div class="space-y-1.5">
					<Label for="mp-soft" class="text-xs">อาหารอ่อน</Label>
					<Input
						id="mp-soft"
						type="number"
						min="0"
						class="h-11 rounded-lg shadow-2xs sm:h-10"
						bind:value={softFood}
						aria-invalid={subCountErrors.softFood !== null}
						aria-describedby={subCountErrors.softFood ? 'mp-soft-error' : undefined}
						{@attach guard.attach('mp-soft')}
					/>
					<CountFieldError {guard} id="mp-soft" message={subCountErrors.softFood} />
				</div>
				<div class="space-y-1.5">
					<Label for="mp-infant" class="text-xs">ทารก</Label>
					<Input
						id="mp-infant"
						type="number"
						min="0"
						class="h-11 rounded-lg shadow-2xs sm:h-10"
						bind:value={infant}
						aria-invalid={subCountErrors.infant !== null}
						aria-describedby={subCountErrors.infant ? 'mp-infant-error' : undefined}
						{@attach guard.attach('mp-infant')}
					/>
					<CountFieldError {guard} id="mp-infant" message={subCountErrors.infant} />
				</div>
			</div>

			{#if !subCountsValid}
				<p class="text-xs text-destructive">
					ยอดฮาลาล / อาหารอ่อน / ทารก แต่ละช่องต้องไม่เกินจำนวนทั้งหมด
				</p>
			{/if}

			<!-- Manual override reason — required when headcount deviates from occupancy -->
			{#if isOverridden}
				<div class="space-y-1.5">
					<Label for="mp-override" class="text-xs text-amber-700">
						เหตุผลที่แก้ยอดต่างจาก occupancy (บังคับ)
					</Label>
					<textarea
						id="mp-override"
						bind:value={overrideReason}
						rows="2"
						placeholder="เช่น มีอาสาสมัคร/ผู้มาช่วยงานเพิ่ม 20 คน"
						class="flex w-full rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-sm shadow-2xs focus:ring-1 focus:ring-ring focus:outline-none"
					></textarea>
				</div>
			{/if}

			{#if sopProfile.isPending}
				<p class="text-xs text-muted-foreground">กำลังโหลด SOP profile...</p>
			{:else if !sopProfile.data}
				<p class="text-xs text-destructive">
					ไม่มี SOP profile ในระบบ — ติดต่อผู้ดูแลระบบเพื่อสร้างค่ามาตรฐานส่วนกลางก่อน
				</p>
			{:else if preview}
				<div class="space-y-1 rounded-md border bg-muted/50 p-3">
					<p class="text-xs font-medium text-muted-foreground">ผลการคำนวณ</p>
					<p class="text-xs text-muted-foreground">
						{#if sourceMode === 'recipe' && !isLockedEdit}
							สูตร: {selectedRecipe?.label} · มาตรฐาน {selectedRecipe?.standard_portions} ที่
						{:else if sourceMode === 'custom' || isLockedEdit}
							{customLabel.trim() || 'เมนูกำหนดเอง'} · วัตถุดิบจากคลังสินค้าจริง
						{:else}
							SOP: {sopProfile.data.name} v{sopProfile.data.version}
							· ข้าว {DEFAULT_RICE_G_PER_PERSON_MEAL} ก./คน/มื้อ (ค่าครัว)
						{/if}
					</p>
					{#each preview.recipes as recipe (recipe.recipe_id)}
						{@const meta =
							sourceMode === 'recipe'
								? { label: itemLabel(recipe.recipe_id), unit: recipe.unit ?? '' }
								: sourceMode === 'custom'
									? { label: supplyItemLabel(recipe.recipe_id), unit: recipe.unit ?? '' }
									: (RECIPE_LABELS[recipe.recipe_id] ?? { label: recipe.recipe_id, unit: '' })}
						{@const resolved = !recipe.recipe_id.startsWith('item_master:')}
						{@const shortfall =
							sourceMode === 'custom' || (sourceMode === 'recipe' && resolved)
								? shortfallQty(recipe.planned_qty, onHand(recipe.recipe_id))
								: 0}
						<p class="text-sm font-semibold">
							{meta.label}
							{recipe.planned_qty.toLocaleString()}
							{unitLabel(meta.unit)}
						</p>
						{#if shortfall > 0}
							<p class="text-xs text-amber-600">
								⚠ ต้องการมากกว่ายอดคลัง — มี {onHand(recipe.recipe_id)}
								{unitLabel(meta.unit)} (ขาด {shortfall.toLocaleString()}
								{unitLabel(meta.unit)}) — ยังสร้างแผนได้ แต่ตอนเบิกจริงจะได้แค่บางส่วน
							</p>
						{/if}
					{/each}
					{#if sourceMode === 'recipe' && preview.recipes.some( (r) => r.recipe_id.startsWith('item_master:') )}
						<p class="text-xs text-amber-600">
							⚠ สูตรนี้มีวัตถุดิบที่ยังไม่เชื่อมกับรายการในคลัง (ชื่อในสูตรกับชื่อในคลังไม่ตรงกัน) —
							แผนนี้จะเบิกวัตถุดิบไม่ได้จนกว่าจะแก้ชื่อให้ตรงกัน
						</p>
					{/if}
				</div>
			{/if}

			<Dialog.Footer class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
				<Button
					type="button"
					variant="outline"
					class="min-h-11 w-full sm:w-auto"
					onclick={() => (open = false)}
				>
					ยกเลิก
				</Button>
				<Button
					type="submit"
					class="min-h-11 w-full sm:w-auto"
					disabled={createCalc.isPending ||
						updateCalc.isPending ||
						!numbersValid ||
						!sopProfile.data ||
						!subCountsValid ||
						!overrideReasonValid ||
						!customQtyValid ||
						(sourceMode === 'recipe' && !isLockedEdit && !recipeId) ||
						((sourceMode === 'custom' || isLockedEdit) && customIngredients.length === 0)}
				>
					{#if isEdit}
						{updateCalc.isPending ? 'กำลังบันทึก...' : 'บันทึกการแก้ไข'}
					{:else}
						{createCalc.isPending ? 'กำลังบันทึก...' : 'สร้างแผน'}
					{/if}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
