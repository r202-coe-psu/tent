<script lang="ts">
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import Megaphone from '@lucide/svelte/icons/megaphone';
	import Plus from '@lucide/svelte/icons/plus';
	import PlusCircle from '@lucide/svelte/icons/plus-circle';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import * as Form from '$lib/components/ui/form/index.js';
	import { Textarea } from '$lib/components/ui/textarea/index.js';
	import * as Select from '$lib/components/ui/select/index.js';
	import { SearchSelect } from '$lib/components/ui/search-select/index.js';
	import { toast } from 'svelte-sonner';
	import { defaults, superForm } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';
	import { useSupplyItems } from '$lib/features/supply';
	import {
		canonicalizeUnitCode,
		canWriteShelterCatalog,
		formatUnit,
		mergeCatalogGenerations,
		mergedCatalogIdFor,
		QuickCreateItemSheet,
		useItemMasters,
		useUnitsOfMeasure
	} from '$lib/features/catalog';
	import { authStore } from '$lib/stores/auth.svelte';
	import { langState } from '$lib/states/i18n.svelte';
	import { getShelterCode, resolveShelterCode } from '$lib/db/shelter';
	import { persistQty } from '$lib/utils/qty';
	import {
		needPointToSave,
		resolveNeedPointField,
		useDonationPoints
	} from '$lib/features/operations';
	import NeedDropOffPointField from './need-drop-off-point-field.svelte';
	import { createCampaignFormSchema, type CreateCampaignFormValues } from './campaign-form.schema';

	interface Props {
		onclose: () => void;
		onsubmit: (input: {
			itemId: string;
			name: string;
			target: string;
			location: string;
			category?: string;
			unit?: string;
			urgency?: 'critical' | 'important' | 'normal';
			imageUrl?: string;
			description?: string;
			dropOffPointId: string | null;
		}) => void;
	}

	let { onclose, onsubmit }: Props = $props();

	// Field rules live in `campaign-form.schema.ts`. The three that read runtime data (catalog
	// row, UOM master, drop-off points) go through getters, read when validation runs.
	const schema = createCampaignFormSchema({
		lookupItem: (itemId) => {
			const item = catalogItems.find((c) => c._id === itemId);
			if (!item) return undefined;
			const unit = item.unit?.trim() ?? '';
			return { unit, unitCode: canonicalizeUnitCode(unit, unitsOfMeasure) };
		},
		pointReady: (chosen) =>
			donationPoints.isLoaded && needPointToSave(pointField, chosen || null) !== undefined
	});

	const initialValues: CreateCampaignFormValues = {
		itemId: '',
		target: '',
		urgency: 'critical',
		dropOffPointId: '',
		description: ''
	};

	const FIELD_IDS = {
		itemId: 'campaign-item-title',
		target: 'campaign-target-qty',
		dropOffPointId: 'campaign-drop-off-point',
		description: 'campaign-description'
	} as const;

	const form = superForm(defaults(initialValues, zod4Client(schema)), {
		SPA: true,
		dataType: 'json',
		validators: zod4Client(schema),
		// The parent decides what happens after a save; a failed save must keep what was typed.
		resetForm: false,
		applyAction: false,
		// Focus is moved below, to the same element ids the e2e specs know.
		autoFocusOnError: false,
		scrollToError: 'off',
		warnings: { duplicateId: false },
		onUpdate: ({ form: validated }) => {
			if (!validated.valid) {
				const firstInvalid = (Object.keys(FIELD_IDS) as (keyof typeof FIELD_IDS)[]).find(
					(k) => validated.errors[k]?.length
				);
				if (firstInvalid) document.getElementById(FIELD_IDS[firstInvalid])?.focus();
				toast.error('กรุณาแก้ไขข้อมูลที่ไม่ถูกต้องในแบบฟอร์ม');
				return;
			}
			if (!selectedItem || pointToSave === undefined) return;

			onsubmit({
				itemId: validated.data.itemId,
				name: selectedItem.name,
				target: persistQty(validated.data.target),
				location: 'คลังช่วยเหลือภัยพิบัติ EOC',
				category: category.trim() || 'ของใช้ทั่วไป',
				unit: finalUnit,
				urgency: validated.data.urgency,
				description: validated.data.description.trim(),
				dropOffPointId: pointToSave
			});
		}
	});

	const { form: formData, enhance } = form;

	/**
	 * The item is PICKED from the catalog, never guessed from what staff typed.
	 *
	 * This box used to be free text run through `mapNeedItemHeuristic`, which matched
	 * bare substrings: "มาม่าน้ำข้น" contains "น้ำ", so a noodle campaign bound itself to
	 * `item:water` and merged into the drinking-water card on the donor board (the
	 * public projection is keyed `{shelter}:{item_id}` and names the card from the
	 * catalog — schema.md §2.4). Staff had no way to see the wrong binding before
	 * saving. Picking the catalog row makes the binding the thing being chosen.
	 */
	// `null` = "still following the catalog's value". Set the moment staff pick for
	// themselves, so changing the item cannot undo their choice.
	let categoryChoice = $state<string | null>(null);

	// Same gate and same sheet as the scan station's "เพิ่มสินค้าใหม่".
	// `null` = no shelter resolved: hide the way in rather than write to the 'SH001' guess.
	const createShelterCode = $derived(resolveShelterCode());
	const canCreateItem = $derived(
		canWriteShelterCatalog(authStore.user?.roles ?? [], createShelterCode) &&
			createShelterCode !== null
	);
	let createOpen = $state(false);

	// `SearchSelect` does not expose its search text, so the sheet opens with an empty name.
	function openCreateItem() {
		createOpen = true;
	}

	/**
	 * Select an item from the sheet. A master named like a legacy row is merged out of
	 * `catalogItems`, so the row the picker shows for that name is selected instead.
	 */
	function selectFromSheet(item: { _id: string; name: string }): string {
		$formData.itemId = mergedCatalogIdFor(catalogItems, item);
		return $formData.itemId;
	}

	function pickCreatedItem(item: { _id: string; name: string }) {
		if (selectFromSheet(item) !== item._id) {
			toast.info(`มี “${item.name}” ในแคตตาล็อกอยู่แล้ว — เลือกรายการเดิมให้แทน`);
		}
	}

	function pickExistingItem(item: { _id: string; name: string }) {
		selectFromSheet(item);
	}

	const CATEGORY_OPTIONS = [
		{ value: 'อาหารและเครื่องดื่ม', label: 'อาหารและเครื่องดื่ม (Food & Beverage)' },
		{ value: 'ยารักษาโรคและเวชภัณฑ์', label: 'ยารักษาโรคและเวชภัณฑ์ (Medical Supplies)' },
		{ value: 'ของใช้ทั่วไปและสุขอนามัย', label: 'ของใช้ทั่วไปและสุขอนามัย (General & Hygiene)' },
		{ value: 'เครื่องนุ่งห่มและที่นอน', label: 'เครื่องนุ่งห่มและที่นอน (Clothing & Bedding)' },
		{ value: 'แม่และเด็ก', label: 'แม่และเด็ก (Mother & Child)' },
		{ value: 'อุปกรณ์และเครื่องมือช่าง', label: 'อุปกรณ์และเครื่องมือช่าง (Tools & Equipment)' },
		{ value: 'อื่นๆ', label: 'อื่นๆ (Other)' }
	];

	const URGENCY_OPTIONS = [
		{ value: 'critical', label: 'วิกฤต (Critical)' },
		{ value: 'important', label: 'สำคัญ (Important)' },
		{ value: 'normal', label: 'ปกติ (Normal)' }
	] as const;

	// Staff, not donors, decide where this need's goods go (see need-drop-off-point.ts).
	const donationPoints = useDonationPoints(() => getShelterCode());
	const pointField = $derived(resolveNeedPointField(donationPoints.points));
	// Staff's explicit pick only ('' = none yet); until then the field follows `pointField`.
	const chosenPoint = $derived($formData.dropOffPointId || pointField.value);
	const pointToSave = $derived(needPointToSave(pointField, chosenPoint));
	// Until the shelter doc is read the point list is empty, and saving then would
	// store `null` for a shelter that does have points.
	const canSave = $derived(donationPoints.isLoaded && pointToSave !== undefined);

	// Same two sources the scan station and the hint below read, so all three agree on
	// what "the catalog" is.
	const supplyItemsQuery = useSupplyItems();
	const itemMastersQuery = useItemMasters(() => getShelterCode());
	// UOM master data (CR-125). `base_unit` is a canonical code (`piece`, `kg`); this
	// turns it back into the Thai wording for display only — what gets SAVED stays the
	// code, so the ledger and the campaign keep comparing like with like.
	const unitsOfMeasureQuery = useUnitsOfMeasure();
	const unitsOfMeasure = $derived(unitsOfMeasureQuery.data ?? []);

	// Both generations of the catalog, de-duplicated by name (schema.md §4.2) — the
	// seed carries `item:rice` AND `item_master:rice`, and the picker listed both.
	const catalogItems = $derived(
		mergeCatalogGenerations(supplyItemsQuery.data ?? [], itemMastersQuery.data ?? [])
	);
	const catalogLoading = $derived(supplyItemsQuery.isPending || itemMastersQuery.isPending);
	const catalogOptions = $derived(
		catalogItems.map((c) => ({
			value: c._id,
			label: c.unit
				? `${c.name} (${formatUnit(c.unit, unitsOfMeasure, langState.current)})`
				: c.name
		}))
	);
	const selectedItem = $derived(catalogItems.find((c) => c._id === $formData.itemId));

	/**
	 * Catalog rows carry a code (`food`, `hygiene`, …); this form's dropdown is the
	 * Thai back-office wording. Unmapped codes fall through to the plain default —
	 * the category lives in `notes` and is back-office-only, so a miss is cosmetic.
	 */
	const CATALOG_CATEGORY_TO_FORM: Record<string, string> = {
		food: 'อาหารและเครื่องดื่ม',
		water: 'อาหารและเครื่องดื่ม',
		medicine: 'ยารักษาโรคและเวชภัณฑ์',
		medical: 'ยารักษาโรคและเวชภัณฑ์',
		hygiene: 'ของใช้ทั่วไปและสุขอนามัย',
		general: 'ของใช้ทั่วไปและสุขอนามัย',
		clothing: 'เครื่องนุ่งห่มและที่นอน',
		bedding: 'เครื่องนุ่งห่มและที่นอน',
		baby: 'แม่และเด็ก',
		tools: 'อุปกรณ์และเครื่องมือช่าง'
	};

	const category = $derived(
		categoryChoice ??
			CATALOG_CATEGORY_TO_FORM[selectedItem?.category ?? ''] ??
			'อาหารและเครื่องดื่ม'
	);
	/**
	 * The unit is the CATALOG's, never one staff picked for this campaign.
	 *
	 * `qty_target` below is compared against `stock_ledger.qty` to decide when the need
	 * closes (`deriveNeedAvailability`, and its Python twin `compute_needs`), and §2.1
	 * pins every ledger row to `item_master.base_unit`. A campaign carrying its own unit
	 * put the two sides of that subtraction in different units: a 500 "ถุง" target against
	 * a 540 kg shelf read as −40 and shut intake before a single donation arrived. The
	 * donor board never showed the typed unit either — the projection names the card from
	 * the catalog (`needs.py`) — so the two screens disagreed on top of the arithmetic.
	 *
	 * Same call CR-030 made for the kitchen requisition: `base_unit` is the single source
	 * of truth and the code conforms to it. Receiving in bulk units stays a catalog
	 * concern (`item_master.conversions[]`), not something a campaign redefines.
	 */
	const catalogUnit = $derived(selectedItem?.unit?.trim() ?? '');
	// Catalog rows written before CR-125 can still carry a label (`กิโลกรัม`, `KG`)
	// instead of a code; `campaignInputSchema` only accepts the code, so resolve it
	// through the UOM master here rather than failing the save with a regex error.
	const finalUnit = $derived(canonicalizeUnitCode(catalogUnit, unitsOfMeasure) ?? '');
	const categoryLabel = $derived(
		CATEGORY_OPTIONS.find((o) => o.value === category)?.label ?? category
	);
	const urgencyLabel = $derived(
		URGENCY_OPTIONS.find((o) => o.value === $formData.urgency)?.label ?? $formData.urgency
	);
</script>

<div class="overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
	<!-- Top Dark Navy Banner -->
	<div class="bg-[#002D5B] p-6 text-white md:p-8 dark:bg-slate-900">
		<Button
			variant="link"
			size="sm"
			type="button"
			onclick={onclose}
			class="mb-3 h-auto gap-1.5 p-0 text-xs font-medium text-blue-200 no-underline hover:text-white hover:no-underline"
		>
			<ArrowLeft class="h-3.5 w-3.5" />
			กลับไปจัดการความต้องการ
		</Button>
		<div class="flex items-center gap-2.5">
			<div class="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-white">
				<Megaphone class="h-5 w-5" />
			</div>
			<h2 class="text-base font-bold text-white md:text-lg">สร้างประกาศขอรับบริจาค</h2>
		</div>
		<p class="mt-1 text-xs text-blue-100/80">
			กำหนดรายการสิ่งของและจำนวนที่ต้องการ เพื่อประกาศให้ประชาชนทราบผ่านหน้าเว็บไซต์
		</p>
	</div>

	<!-- Form Body -->
	<form method="post" use:enhance novalidate class="space-y-6 p-6 md:p-8">
		<div class="space-y-4">
			<h3 class="flex items-center gap-2 text-xs font-bold text-foreground md:text-sm">
				<PlusCircle class="h-4 w-4 text-muted-foreground" />
				รายละเอียดสิ่งของ
			</h3>

			<!-- Item — picked from the catalog, not typed -->
			<Form.Field {form} name="itemId" class="space-y-0">
				<Form.Control id="campaign-item-title">
					{#snippet children({ props })}
						<Form.Label class="mb-1.5 text-xs font-bold text-foreground">
							รายการสิ่งของ (Item) <span class="text-destructive">*</span>
						</Form.Label>
						<SearchSelect
							items={catalogOptions}
							bind:value={$formData.itemId}
							loading={catalogLoading}
							placeholder="พิมพ์เพื่อค้นหารายการในแคตตาล็อก..."
							emptyText={canCreateItem
								? 'ไม่พบรายการนี้ในแคตตาล็อก — กด “เพิ่มสินค้าใหม่” ด้านล่าง'
								: 'ไม่พบรายการนี้ในแคตตาล็อก — สร้างในหน้าจัดการข้อมูลหลักก่อน'}
							class="h-10 rounded-xl text-xs"
							controlProps={props}
						/>
					{/snippet}
				</Form.Control>
				<Form.FieldErrors id="campaign-item-title-error" class="text-xs" errorClasses="mt-1.5" />
				{#if canCreateItem}
					<p class="mt-1.5 text-3xs text-muted-foreground">
						ประกาศผูกกับรหัสในแคตตาล็อกโดยตรง — ไม่ได้เดาจากชื่อที่พิมพ์อีกต่อไป ไม่พบรายการ? กด
						“เพิ่มสินค้าใหม่” ได้เลย
					</p>
					<Button
						type="button"
						variant="ghost"
						class="mt-1 min-h-11 gap-1 px-2 text-sm font-semibold text-sky-800"
						onclick={openCreateItem}
					>
						<Plus class="size-4" aria-hidden="true" />
						เพิ่มสินค้าใหม่
					</Button>
				{:else}
					<p class="mt-1.5 text-3xs text-muted-foreground">
						ประกาศผูกกับรหัสในแคตตาล็อกโดยตรง — ไม่ได้เดาจากชื่อที่พิมพ์อีกต่อไป
						ถ้ายังไม่มีรายการนี้ ให้สร้างในหน้าจัดการข้อมูลหลักก่อน
					</p>
				{/if}
			</Form.Field>

			<!-- Category -->
			<div>
				<Label for="campaign-item-category" class="mb-1.5 text-xs font-bold text-foreground">
					หมวดหมู่สิ่งของ (Category)
				</Label>
				<Select.Root type="single" value={category} onValueChange={(v) => (categoryChoice = v)}>
					<Select.Trigger
						id="campaign-item-category"
						class="h-10 w-full rounded-xl text-xs data-[size=default]:h-10"
					>
						{categoryLabel}
					</Select.Trigger>
					<Select.Content>
						{#each CATEGORY_OPTIONS as option (option.value)}
							<Select.Item value={option.value} label={option.label} />
						{/each}
					</Select.Content>
				</Select.Root>
			</div>

			<!-- Target Qty and Unit (2 columns) -->
			<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
				<Form.Field {form} name="target" class="space-y-0">
					<Form.Control id="campaign-target-qty">
						{#snippet children({ props })}
							<Form.Label class="mb-1.5 text-xs font-bold text-foreground">
								จำนวนเป้าหมาย (Target Quantity) <span class="text-destructive">*</span>
							</Form.Label>
							<Input
								{...props}
								type="text"
								inputmode="decimal"
								placeholder="เช่น 100, 500"
								bind:value={$formData.target}
								class="h-10 rounded-xl text-xs"
							/>
						{/snippet}
					</Form.Control>
					<Form.FieldErrors id="campaign-target-qty-error" class="text-xs" errorClasses="mt-1.5" />
				</Form.Field>

				<div>
					<span class="mb-1.5 block text-xs font-bold text-foreground">
						หน่วยนับ (Unit of Measure)
					</span>
					<div
						class="flex h-10 items-center rounded-xl border border-border/60 bg-muted/40 px-3 text-xs font-medium text-muted-foreground"
						title="หน่วยฐานจากแคตตาล็อก — แก้ที่นี่ไม่ได้ เพราะยอดคงคลังนับด้วยหน่วยนี้"
					>
						{formatUnit(catalogUnit, unitsOfMeasure, langState.current) ||
							($formData.itemId ? 'แคตตาล็อกไม่ได้ระบุหน่วย' : 'เลือกรายการพัสดุก่อน')}
					</div>
					<p class="mt-1.5 text-3xs text-muted-foreground">
						มาจากหน่วยฐานของรายการในแคตตาล็อก — ต้องแก้ที่แคตตาล็อกถ้าไม่ถูกต้อง
					</p>
				</div>
			</div>

			<!--
				Urgency only. The "ภาพประกอบสิ่งของ (Image URL)" field that sat beside it is
				HIDDEN, not finished: `buildCampaignNotes` still encodes an `imageUrl` into
				`campaign.notes` and `parseCampaignNotes` still reads it back, but NOTHING
				renders it — not the back-office board, not the donor board — so staff were
				filling in a URL that went nowhere. Restore this field together with the
				surface that displays it (and put the grid back to `md:grid-cols-2`).
			-->
			<div>
				<Label for="campaign-urgency" class="mb-1.5 text-xs font-bold text-foreground">
					ความเร่งด่วน (Urgency Level)
				</Label>
				<Select.Root type="single" bind:value={$formData.urgency}>
					<Select.Trigger
						id="campaign-urgency"
						class="h-10 w-full rounded-xl text-xs data-[size=default]:h-10"
					>
						{urgencyLabel}
					</Select.Trigger>
					<Select.Content>
						{#each URGENCY_OPTIONS as option (option.value)}
							<Select.Item value={option.value} label={option.label} />
						{/each}
					</Select.Content>
				</Select.Root>
			</div>

			<NeedDropOffPointField
				id="campaign-drop-off-point"
				field={pointField}
				points={donationPoints.points}
				value={chosenPoint}
				onchange={(id) => ($formData.dropOffPointId = id)}
			/>
			<Form.Field {form} name="dropOffPointId" class="space-y-0">
				<Form.FieldErrors
					id="campaign-drop-off-point-error"
					class="text-xs"
					errorClasses="mt-1.5"
				/>
			</Form.Field>

			<!-- Reason / Details -->
			<Form.Field {form} name="description" class="space-y-0">
				<Form.Control id="campaign-description">
					{#snippet children({ props })}
						<Form.Label class="mb-1.5 text-xs font-bold text-foreground">
							เหตุผลหรือรายละเอียดเพิ่มเติม (Reason / Details) <span class="text-destructive"
								>*</span
							>
						</Form.Label>
						<Textarea
							{...props}
							rows={3}
							placeholder="ระบุวัตถุประสงค์ในการประกาศขอรับ เช่น สำหรับใช้ทำอาหารแจกจ่ายประจำวัน หรือ สำหรับผู้เข้าพักที่บ้านเรือนพังเสียหาย..."
							bind:value={$formData.description}
							class="rounded-xl text-xs"
						/>
					{/snippet}
				</Form.Control>
				<Form.FieldErrors id="campaign-description-error" class="text-xs" errorClasses="mt-1.5" />
			</Form.Field>
		</div>

		<!-- Footer Action Buttons — stacked full width on mobile so the long submit label fits -->
		<div
			class="flex flex-col-reverse gap-3 border-t border-border/60 pt-6 sm:flex-row sm:items-center sm:justify-end"
		>
			<Button
				variant="ghost"
				type="button"
				onclick={onclose}
				class="h-10 w-full rounded-xl px-5 text-xs font-bold text-muted-foreground hover:bg-muted hover:text-foreground sm:w-auto"
			>
				ยกเลิก
			</Button>

			<Button
				type="submit"
				disabled={!canSave}
				class="flex h-auto min-h-10 w-full items-center gap-2 rounded-xl bg-[#002D5B] px-6 py-2 text-xs font-bold whitespace-normal text-white shadow-sm hover:bg-[#001f3f] sm:w-auto dark:bg-blue-600 dark:hover:bg-blue-700"
			>
				<Megaphone class="h-4 w-4" />
				ประกาศขอรับบริจาคผ่านหน้าเว็บสาธารณะ
			</Button>
		</div>
	</form>
</div>

{#if canCreateItem && createShelterCode}
	<QuickCreateItemSheet
		bind:open={createOpen}
		shelterCode={createShelterCode}
		onCreated={pickCreatedItem}
		onUseExisting={pickExistingItem}
	/>
{/if}
