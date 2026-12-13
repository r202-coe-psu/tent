<script lang="ts">
	import type { SuperForm } from 'sveltekit-superforms';
	import type { SuperFormData } from 'sveltekit-superforms/client';
	import {
		SUB_STORAGE_NOTE_MAX,
		type Shelter,
		type SubStorageItem,
		type SubStorageType
	} from '../domain/schema';
	import { SUB_STORAGE_TYPE_LABELS, sortSubStorageTypes } from '../domain/storage-points';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as Form from '$lib/components/ui/form/index.js';
	import * as ToggleGroup from '$lib/components/ui/toggle-group/index.js';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import { Checkbox } from '$lib/components/ui/checkbox/index.js';
	import { DEFAULT_MAP_CENTER } from '$lib/constants/maps';
	import { toast } from 'svelte-sonner';
	import { ulid } from '$lib/db/ulid';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Warehouse from '@lucide/svelte/icons/warehouse';
	import MapPin from '@lucide/svelte/icons/map-pin';
	import LocationMapPicker from './location-map-picker.svelte';

	/** Street-level zoom for the pin dialog (easy fine placement). */
	const PIN_MAP_ZOOM = 18;

	/** Every row repeats the same control, so each one names its own point to a screen reader. */
	function withPointName(label: string, point: SubStorageItem): string {
		const name = point.name.trim();
		return name ? `${label} — ${name}` : label;
	}

	let {
		form,
		formData,
		disabled = false,
		stockedLotCount = () => 0,
		stockReady = true,
		embedded = false
	}: {
		form: SuperForm<Shelter>;
		formData: SuperFormData<Shelter>;
		disabled?: boolean;
		/**
		 * Lots at a point that still hold stock (qty > 0) — a point with any cannot be deleted
		 * (CR-230 FR-6/FR-11). Supplied by the route, which owns the ledger read; a point not yet
		 * saved has no lots, so it counts 0 and stays deletable.
		 */
		stockedLotCount?: (pointId: string) => number;
		/** False until the ledger behind `stockedLotCount` has loaded; delete stays off meanwhile. */
		stockReady?: boolean;
		embedded?: boolean;
	} = $props();

	// CR-199: display order = enum declaration order (matches the
	// table in #647).
	const typeOptions = Object.entries(SUB_STORAGE_TYPE_LABELS) as [SubStorageType, string][];

	function setPoints(points: SubStorageItem[]) {
		$formData.common_areas = { ...$formData.common_areas, sub_storage: points };
	}

	function addPoint() {
		setPoints([
			...($formData.common_areas.sub_storage ?? []),
			{
				id: ulid(),
				name: '',
				types: [],
				area_m2: null,
				accepts_donations: false,
				lat: null,
				lng: null,
				location_note: null
			}
		]);
	}

	// Ledger lots keep the name they were received under (`lot.storage_zone`), so
	// removing a point never loses where existing stock was put away.
	function removePoint(id: string) {
		setPoints(($formData.common_areas.sub_storage ?? []).filter((p) => p.id !== id));
		toast.success('ลบจุดเก็บของสำเร็จ');
	}

	// CR-199: `types` is multi-select (min 1) and kept in enum
	// order whatever the click order. Clearing the last type is refused with a toast;
	// since the group reads `types` back through the getter, the chip simply stays on.
	// Goes through setPoints (not a direct mutation on the looped `point`) so the
	// change reaches the $formData store.
	function setTypes(index: number, next: string[]) {
		if (next.length === 0) {
			toast.info('ต้องเลือกอย่างน้อย 1 ประเภท');
			return;
		}
		const types = sortSubStorageTypes(next as SubStorageType[]);
		const points = $formData.common_areas.sub_storage ?? [];
		setPoints(points.map((p, i) => (i === index ? { ...p, types } : p)));
	}

	// CR-205 FR-DP-5: unticking keeps lat/lng/location_note so ticking back needs no new pin.
	function patchPoint(id: string, patch: Partial<SubStorageItem>) {
		setPoints(
			($formData.common_areas.sub_storage ?? []).map((p) => (p.id === id ? { ...p, ...patch } : p))
		);
	}

	let pinPointId = $state<string | null>(null);
	const pinPoint = $derived(
		($formData.common_areas.sub_storage ?? []).find((p) => p.id === pinPointId) ?? null
	);
	let pinDraftLat = $state<number | null>(null);
	let pinDraftLng = $state<number | null>(null);

	// FR-DP-7: the map starts at the shelter's own coordinates.
	const pinMapCenter = $derived.by((): [number, number] => {
		const lat = $formData.location?.lat;
		const lng = $formData.location?.lng;
		return lat != null && lng != null ? [Number(lng), Number(lat)] : DEFAULT_MAP_CENTER;
	});

	function openPinDialog(point: SubStorageItem) {
		pinDraftLat = point.lat ?? null;
		pinDraftLng = point.lng ?? null;
		pinPointId = point.id;
	}

	function closePinDialog() {
		pinPointId = null;
	}

	function confirmPin() {
		if (pinPointId) patchPoint(pinPointId, { lat: pinDraftLat, lng: pinDraftLng });
		closePinDialog();
	}
</script>

<section
	id="storage-points"
	class={embedded
		? 'space-y-6'
		: 'shelter-form-scroll-mt mb-6 space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs transition-shadow hover:shadow-sm sm:p-8'}
>
	{#if !embedded}
		<div class="flex items-center gap-3 border-b border-slate-100 pb-4">
			<div
				class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-domain-facility-subtle text-domain-facility-strong"
			>
				<Warehouse class="h-5 w-5" />
			</div>
			<div>
				<div class="flex items-center gap-2">
					<span class="text-xs font-bold tracking-wider text-[#0284C7] uppercase">ส่วนที่ 4</span>
				</div>
				<h2 class="text-base font-bold text-[#0A2647] sm:text-lg">จุดเก็บของ</h2>
			</div>
		</div>
	{/if}

	<div class="flex items-center justify-between gap-3">
		<div>
			<h3 class="text-sm font-bold text-card-foreground">รายการจุดเก็บของ / คลังย่อย</h3>
			<p class="text-xs text-muted-foreground">
				ใช้เป็นตัวเลือก "สถานที่จัดเก็บ" ตอนรับเข้าและปรับปรุงสต็อกของศูนย์นี้
			</p>
		</div>
		<Button
			type="button"
			variant="outline"
			size="sm"
			onclick={addPoint}
			{disabled}
			class="shrink-0 rounded-full border-domain-facility-border bg-domain-facility-subtle text-domain-facility-strong shadow-2xs hover:bg-domain-facility-border/40 hover:text-domain-facility-text"
		>
			<Plus class="mr-1 h-4 w-4" /> เพิ่มจุดเก็บของ
		</Button>
	</div>

	<div class="space-y-2">
		{#each $formData.common_areas.sub_storage ?? [] as point, i (point.id)}
			{@const stocked = stockedLotCount(point.id)}
			<div class="flex flex-col gap-3 rounded-lg border border-shelter-border p-3">
				<div class="flex flex-col gap-3 sm:flex-row sm:items-start">
					<Form.Field {form} name={`common_areas.sub_storage[${i}].name`} class="min-w-0 flex-1">
						<Form.Control>
							{#snippet children({ props })}
								<Form.Label>ชื่อจุดเก็บของ</Form.Label>
								<Input
									{...props}
									bind:value={point.name}
									placeholder="เช่น สนามปิงปอง, ห้องเรียน 3"
									class="bg-white"
									{disabled}
								/>
							{/snippet}
						</Form.Control>
						<Form.FieldErrors />
					</Form.Field>

					<Form.Field {form} name={`common_areas.sub_storage[${i}].area_m2`} class="sm:w-32">
						<Form.Control>
							{#snippet children({ props })}
								<Form.Label>พื้นที่ (ตร.ม.)</Form.Label>
								<Input
									{...props}
									type="number"
									min="0"
									step="any"
									value={point.area_m2 ?? ''}
									oninput={(e) =>
										(point.area_m2 =
											e.currentTarget.value === '' ? null : Number(e.currentTarget.value))}
									placeholder="—"
									class="bg-white tabular-nums"
									{disabled}
								/>
							{/snippet}
						</Form.Control>
						<Form.FieldErrors />
					</Form.Field>

					<div class="flex shrink-0 flex-col items-end gap-1 sm:pt-6">
						<Button
							type="button"
							variant="ghost"
							size="icon"
							class="text-destructive hover:bg-destructive/10 hover:text-destructive"
							onclick={() => removePoint(point.id)}
							disabled={disabled || !stockReady || stocked > 0}
							title={stocked > 0 ? `ยังมีของ ${stocked} ล็อต` : 'ลบจุดเก็บของ'}
						>
							<Trash2 class="h-4 w-4" />
							<span class="sr-only">{withPointName('ลบจุดเก็บของ', point)}</span>
						</Button>
						{#if stocked > 0}
							<p class="text-xs font-semibold text-amber-800">
								ยังมีของ {stocked} ล็อต — ต้องย้ายของออกก่อนจึงจะลบได้
							</p>
						{/if}
					</div>
				</div>

				<Form.Fieldset {form} name={`common_areas.sub_storage[${i}].types`}>
					<Form.Legend>ประเภทของที่เก็บได้ (เลือกได้หลายประเภท)</Form.Legend>
					<ToggleGroup.Root
						type="multiple"
						bind:value={() => point.types ?? [], (next) => setTypes(i, next)}
						spacing={2}
						{disabled}
						class="w-full flex-wrap"
					>
						{#each typeOptions as [value, label] (value)}
							<ToggleGroup.Item
								{value}
								class="h-auto min-h-11 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 aria-pressed:border-domain-facility-strong aria-pressed:bg-domain-facility-strong aria-pressed:text-white aria-pressed:hover:bg-domain-facility-text data-[state=on]:border-domain-facility-strong data-[state=on]:bg-domain-facility-strong data-[state=on]:text-white data-[state=on]:hover:bg-domain-facility-text"
							>
								{label}
							</ToggleGroup.Item>
						{/each}
					</ToggleGroup.Root>
					<Form.FieldErrors />
				</Form.Fieldset>

				<div class="space-y-3 border-t border-slate-100 pt-3">
					<label
						class="flex cursor-pointer items-center gap-3 text-sm font-semibold text-slate-900"
					>
						<Checkbox
							checked={point.accepts_donations}
							onCheckedChange={(v) => patchPoint(point.id, { accepts_donations: v === true })}
							{disabled}
							aria-label={withPointName('ใช้เป็นจุดรับบริจาค', point)}
						/>
						ใช้เป็นจุดรับบริจาค
					</label>

					{#if point.accepts_donations}
						<div class="flex flex-wrap items-center gap-3">
							<Button
								type="button"
								variant="outline"
								size="sm"
								onclick={() => openPinDialog(point)}
								{disabled}
								aria-label={withPointName('ปักหมุดตำแหน่ง', point)}
							>
								<MapPin class="mr-1 h-4 w-4" />
								ปักหมุดตำแหน่ง
							</Button>
							<span class="text-xs text-muted-foreground">
								{#if point.lat != null && point.lng != null}
									พิกัดปัจจุบัน: {point.lat}, {point.lng}
								{:else}
									ยังไม่ได้ปักหมุด
								{/if}
							</span>
						</div>
						<Form.Field {form} name={`common_areas.sub_storage[${i}].lat`}>
							<Form.FieldErrors />
						</Form.Field>
						<Form.Field {form} name={`common_areas.sub_storage[${i}].lng`}>
							<Form.FieldErrors />
						</Form.Field>

						<Form.Field {form} name={`common_areas.sub_storage[${i}].location_note`}>
							<Form.Control>
								{#snippet children({ props })}
									<Form.Label>คำอธิบายตำแหน่งสำหรับผู้มาส่ง</Form.Label>
									<!-- A binding, not a delegated `oninput`: that one runs after superforms' own form
									listener, so the change loses its "input" tag and a valid form gets the trimmed
									parse written back on every key — a typed space vanished at once (#1054). -->
									<Input
										{...props}
										bind:value={
											() => point.location_note ?? '',
											(note) => patchPoint(point.id, { location_note: note })
										}
										placeholder="เช่น ประตู 2 ข้างโรงยิม"
										maxlength={SUB_STORAGE_NOTE_MAX}
										class="bg-white"
										{disabled}
									/>
								{/snippet}
							</Form.Control>
							<Form.Description>
								ข้อความนี้แสดงต่อสาธารณะ ทั้งหน้าบริจาคและระบบของหน่วยงานภายนอก
							</Form.Description>
							<Form.FieldErrors />
						</Form.Field>
					{/if}
				</div>
			</div>
		{:else}
			<p class="py-4 text-center text-sm text-muted-foreground">
				ยังไม่มีจุดเก็บของ — ตอนรับเข้าสต็อกจะเลือกได้เฉพาะ "ไม่ระบุ (คลังหลัก)"
			</p>
		{/each}
	</div>
</section>

<Dialog.Root
	open={pinPointId !== null}
	onOpenChange={(open) => {
		if (!open) closePinDialog();
	}}
>
	<Dialog.Content class="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
		<Dialog.Header>
			<Dialog.Title>ปักหมุดจุดรับบริจาค</Dialog.Title>
			<Dialog.Description>
				{pinPoint?.name?.trim() ? pinPoint.name : 'เลือกตำแหน่งบนแผนที่ หรือกรอกพิกัด'}
			</Dialog.Description>
		</Dialog.Header>

		{#if pinPoint}
			{#key pinPoint.id}
				<LocationMapPicker
					lat={pinDraftLat}
					lng={pinDraftLng}
					center={pinMapCenter}
					zoom={PIN_MAP_ZOOM}
					{disabled}
					onchange={(lat, lng) => {
						pinDraftLat = lat;
						pinDraftLng = lng;
					}}
				/>
			{/key}
		{/if}

		<Dialog.Footer class="gap-2">
			<Button type="button" variant="outline" onclick={closePinDialog}>ยกเลิก</Button>
			<Button type="button" onclick={confirmPin}>ยืนยันปักหมุด</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
