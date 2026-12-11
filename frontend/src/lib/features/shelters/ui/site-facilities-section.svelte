<script lang="ts">
	import type { SuperForm } from 'sveltekit-superforms';
	import type { SuperFormData } from 'sveltekit-superforms/client';
	import type { Shelter, AreaType } from '../domain/schema';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Checkbox } from '$lib/components/ui/checkbox/index.js';
	import * as Form from '$lib/components/ui/form/index.js';
	import * as Select from '$lib/components/ui/select/index.js';
	import { toast } from 'svelte-sonner';
	import AreaZoneGuideline from './area-zone-guideline.svelte';

	let {
		form,
		formData,
		disabled = false,
		part = 'all'
	}: {
		form: SuperForm<Shelter>;
		formData: SuperFormData<Shelter>;
		disabled?: boolean;
		part?: 'all' | 'area' | 'wash';
	} = $props();

	const areaTypeOptions: { value: AreaType; label: string }[] = [
		{ value: 'indoor', label: 'อาคารปิด (Indoor)' },
		{ value: 'outdoor', label: 'ลานเปิด (Outdoor)' },
		{ value: 'hybrid', label: 'แบบผสม (Hybrid)' }
	];

	function syncAreaFromZones(areaSum: number) {
		$formData.area_m2 = areaSum;
		toast.success(`ปรับพื้นที่ใช้สอยรวมเป็น ${areaSum} ตร.ม. ตามผลรวมโซนแล้ว`);
	}

	const totalToilets = $derived(
		($formData.facilities?.toilets_male ?? 0) +
			($formData.facilities?.toilets_female ?? 0) +
			($formData.facilities?.toilets_unisex ?? 0) +
			($formData.facilities?.toilets_accessible ?? 0)
	);

	const totalShowers = $derived(
		($formData.facilities?.showers_male ?? 0) +
			($formData.facilities?.showers_female ?? 0) +
			($formData.facilities?.showers_unisex ?? 0)
	);

	function syncTotalShowers() {
		const sum =
			($formData.facilities?.showers_male ?? 0) +
			($formData.facilities?.showers_female ?? 0) +
			($formData.facilities?.showers_unisex ?? 0);
		$formData.facilities.showers = sum > 0 ? sum : null;
	}

	$effect(() => {
		if (
			part !== 'area' &&
			$formData.facilities?.showers &&
			$formData.facilities.showers > 0 &&
			$formData.facilities.showers_male == null &&
			$formData.facilities.showers_female == null &&
			$formData.facilities.showers_unisex == null
		) {
			$formData.facilities.showers_unisex = $formData.facilities.showers;
		}
	});
</script>

<div class="space-y-6">
	{#if part === 'all' || part === 'area'}
		<div class="space-y-4">
			<div>
				<h3 class="text-sm font-bold text-card-foreground">พื้นที่ใช้สอย (Area)</h3>
				<p class="text-xs text-muted-foreground">ขนาดพื้นที่ใช้สอยและประเภทของพื้นที่อาคาร</p>
			</div>

			<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
				<Form.Field {form} name="area_m2">
					<Form.Control>
						{#snippet children({ props })}
							<Form.Label>พื้นที่ใช้สอยรวม (Total Area)</Form.Label>
							<div class="flex">
								<Input
									{...props}
									type="number"
									step="any"
									value={$formData.area_m2 ?? ''}
									oninput={(e) =>
										($formData.area_m2 =
											e.currentTarget.value === '' ? null : Number(e.currentTarget.value))}
									{disabled}
									placeholder="0"
									class="rounded-r-none"
								/>
								<span
									class="flex items-center rounded-r-md border border-l-0 border-input bg-muted px-3 text-xs text-muted-foreground"
									>ตร.ม.</span
								>
							</div>
						{/snippet}
					</Form.Control>
					<Form.FieldErrors />
				</Form.Field>

				<Form.Field {form} name="area_type">
					<Form.Control>
						{#snippet children({ props })}
							<Form.Label>สถานะพื้นที่อาคาร</Form.Label>
							<Select.Root
								type="single"
								bind:value={
									() => $formData.area_type ?? '',
									(v) => ($formData.area_type = (v || null) as typeof $formData.area_type)
								}
								{disabled}
							>
								<Select.Trigger
									{...props}
									class="flex !h-9 w-full items-start rounded-md border border-input bg-background px-3 !pt-1.5 text-sm font-medium shadow-xs focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 data-placeholder:text-muted-foreground [&_svg]:self-center [&_svg:not([class*='size-'])]:size-4"
								>
									{areaTypeOptions.find((o) => o.value === $formData.area_type)?.label ??
										'— เลือก —'}
								</Select.Trigger>
								<Select.Content>
									{#each areaTypeOptions as opt (opt.value)}
										<Select.Item value={opt.value} label={opt.label} />
									{/each}
								</Select.Content>
							</Select.Root>
						{/snippet}
					</Form.Control>
					<Form.FieldErrors />
				</Form.Field>
			</div>
		</div>

		<div class="grid grid-cols-1 gap-4 lg:grid-cols-1">
			<AreaZoneGuideline
				shelterArea={$formData.area_m2}
				zones={$formData.zones}
				commonAreas={$formData.common_areas}
				{disabled}
				onSyncFromZones={syncAreaFromZones}
			/>
		</div>
	{/if}

	{#if part === 'all' || part === 'wash'}
		<!-- 3b. WASH Facilities -->
		<div class="space-y-4">
			<div>
				<h3 class="text-sm font-bold text-card-foreground">
					ข้อมูลห้องน้ำและสุขอนามัย (WASH Facilities)
				</h3>
				<p class="text-xs text-muted-foreground">
					กำหนดจำนวนห้องน้ำ ห้องอาบน้ำ และสิ่งอำนวยความสะดวกด้านสุขอนามัย
				</p>
			</div>

			<!-- Group 1: ห้องน้ำ / ส้วม (Toilets) -->
			<div class="space-y-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 shadow-2xs">
				<div
					class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/60 pb-2.5"
				>
					<div class="flex items-center gap-2">
						<span class="text-base">🚽</span>
						<span class="text-sm font-semibold text-slate-800">ห้องส้วม / ห้องน้ำ</span>
					</div>
					<div
						class="inline-flex items-center gap-1.5 rounded-full border border-blue-200/70 bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700"
					>
						<span>รวมห้องน้ำทั้งหมด:</span>
						<span class="font-bold tabular-nums">{totalToilets}</span>
						<span>ห้อง</span>
					</div>
				</div>

				<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4">
					<Form.Field {form} name="facilities.toilets_male">
						<Form.Control>
							{#snippet children({ props })}
								<Form.Label class="text-xs font-medium text-slate-700">🚹 ห้องน้ำชาย</Form.Label>
								<div class="flex">
									<Input
										{...props}
										type="number"
										min="0"
										value={$formData.facilities.toilets_male ?? ''}
										oninput={(e) =>
											($formData.facilities.toilets_male =
												e.currentTarget.value === '' ? null : Number(e.currentTarget.value))}
										{disabled}
										placeholder="0"
										class="rounded-r-none bg-white pr-2 text-right"
									/>
									<span
										class="flex items-center rounded-r-md border border-l-0 border-input bg-muted px-3 text-xs text-muted-foreground"
										>ห้อง</span
									>
								</div>
							{/snippet}
						</Form.Control>
						<Form.FieldErrors />
					</Form.Field>

					<Form.Field {form} name="facilities.toilets_female">
						<Form.Control>
							{#snippet children({ props })}
								<Form.Label class="text-xs font-medium text-slate-700">🚺 ห้องน้ำหญิง</Form.Label>
								<div class="flex">
									<Input
										{...props}
										type="number"
										min="0"
										value={$formData.facilities.toilets_female ?? ''}
										oninput={(e) =>
											($formData.facilities.toilets_female =
												e.currentTarget.value === '' ? null : Number(e.currentTarget.value))}
										{disabled}
										placeholder="0"
										class="rounded-r-none bg-white pr-2 text-right"
									/>
									<span
										class="flex items-center rounded-r-md border border-l-0 border-input bg-muted px-3 text-xs text-muted-foreground"
										>ห้อง</span
									>
								</div>
							{/snippet}
						</Form.Control>
						<Form.FieldErrors />
					</Form.Field>

					<Form.Field {form} name="facilities.toilets_unisex">
						<Form.Control>
							{#snippet children({ props })}
								<Form.Label class="text-xs font-medium text-slate-700"
									>🚻 ห้องน้ำรวม (Unisex)</Form.Label
								>
								<div class="flex">
									<Input
										{...props}
										type="number"
										min="0"
										value={$formData.facilities.toilets_unisex ?? ''}
										oninput={(e) =>
											($formData.facilities.toilets_unisex =
												e.currentTarget.value === '' ? null : Number(e.currentTarget.value))}
										{disabled}
										placeholder="0"
										class="rounded-r-none bg-white pr-2 text-right"
									/>
									<span
										class="flex items-center rounded-r-md border border-l-0 border-input bg-muted px-3 text-xs text-muted-foreground"
										>ห้อง</span
									>
								</div>
							{/snippet}
						</Form.Control>
						<Form.FieldErrors />
					</Form.Field>

					<Form.Field {form} name="facilities.toilets_accessible">
						<Form.Control>
							{#snippet children({ props })}
								<Form.Label class="text-xs font-medium text-slate-700">♿ ห้องน้ำคนพิการ</Form.Label
								>
								<div class="flex">
									<Input
										{...props}
										type="number"
										min="0"
										value={$formData.facilities.toilets_accessible ?? ''}
										oninput={(e) =>
											($formData.facilities.toilets_accessible =
												e.currentTarget.value === '' ? null : Number(e.currentTarget.value))}
										{disabled}
										placeholder="0"
										class="rounded-r-none bg-white pr-2 text-right"
									/>
									<span
										class="flex items-center rounded-r-md border border-l-0 border-input bg-muted px-3 text-xs text-muted-foreground"
										>ห้อง</span
									>
								</div>
							{/snippet}
						</Form.Control>
						<Form.FieldErrors />
					</Form.Field>
				</div>
			</div>

			<!-- Group 2: ห้องอาบน้ำ (Showers) -->
			<div class="space-y-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 shadow-2xs">
				<div
					class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/60 pb-2.5"
				>
					<div class="flex items-center gap-2">
						<span class="text-base">🚿</span>
						<span class="text-sm font-semibold text-slate-800">ห้องอาบน้ำ</span>
					</div>
					<div
						class="inline-flex items-center gap-1.5 rounded-full border border-teal-200/70 bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-700"
					>
						<span>รวมห้องอาบน้ำทั้งหมด:</span>
						<span class="font-bold tabular-nums">{totalShowers}</span>
						<span>ห้อง</span>
					</div>
				</div>

				<div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
					<Form.Field {form} name="facilities.showers_male">
						<Form.Control>
							{#snippet children({ props })}
								<Form.Label class="text-xs font-medium text-slate-700">🚹 ห้องอาบน้ำชาย</Form.Label>
								<div class="flex">
									<Input
										{...props}
										type="number"
										min="0"
										value={$formData.facilities.showers_male ?? ''}
										oninput={(e) => {
											$formData.facilities.showers_male =
												e.currentTarget.value === '' ? null : Number(e.currentTarget.value);
											syncTotalShowers();
										}}
										{disabled}
										placeholder="0"
										class="rounded-r-none bg-white pr-2 text-right"
									/>
									<span
										class="flex items-center rounded-r-md border border-l-0 border-input bg-muted px-3 text-xs text-muted-foreground"
										>ห้อง</span
									>
								</div>
							{/snippet}
						</Form.Control>
						<Form.FieldErrors />
					</Form.Field>

					<Form.Field {form} name="facilities.showers_female">
						<Form.Control>
							{#snippet children({ props })}
								<Form.Label class="text-xs font-medium text-slate-700">🚺 ห้องอาบน้ำหญิง</Form.Label
								>
								<div class="flex">
									<Input
										{...props}
										type="number"
										min="0"
										value={$formData.facilities.showers_female ?? ''}
										oninput={(e) => {
											$formData.facilities.showers_female =
												e.currentTarget.value === '' ? null : Number(e.currentTarget.value);
											syncTotalShowers();
										}}
										{disabled}
										placeholder="0"
										class="rounded-r-none bg-white pr-2 text-right"
									/>
									<span
										class="flex items-center rounded-r-md border border-l-0 border-input bg-muted px-3 text-xs text-muted-foreground"
										>ห้อง</span
									>
								</div>
							{/snippet}
						</Form.Control>
						<Form.FieldErrors />
					</Form.Field>

					<Form.Field {form} name="facilities.showers_unisex">
						<Form.Control>
							{#snippet children({ props })}
								<Form.Label class="text-xs font-medium text-slate-700"
									>🚿 ห้องอาบน้ำรวม (Unisex)</Form.Label
								>
								<div class="flex">
									<Input
										{...props}
										type="number"
										min="0"
										value={$formData.facilities.showers_unisex ?? ''}
										oninput={(e) => {
											$formData.facilities.showers_unisex =
												e.currentTarget.value === '' ? null : Number(e.currentTarget.value);
											syncTotalShowers();
										}}
										{disabled}
										placeholder="0"
										class="rounded-r-none bg-white pr-2 text-right"
									/>
									<span
										class="flex items-center rounded-r-md border border-l-0 border-input bg-muted px-3 text-xs text-muted-foreground"
										>ห้อง</span
									>
								</div>
							{/snippet}
						</Form.Control>
						<Form.FieldErrors />
					</Form.Field>
				</div>
			</div>

			<!-- Group 3: รถสุขาเคลื่อนที่ (Mobile Toilets) -->
			<div class="space-y-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 shadow-2xs">
				<div class="flex items-center gap-2 border-b border-slate-200/60 pb-2.5">
					<span class="text-base">🚛</span>
					<span class="text-sm font-semibold text-slate-800">รถสุขาเคลื่อนที่</span>
				</div>

				<label class="flex cursor-pointer items-center space-x-3 text-sm">
					<Checkbox
						bind:checked={
							() => $formData.facilities.car_toilet_accessible ?? false,
							(v) => {
								$formData.facilities.car_toilet_accessible = v;
								// FR-23-7 — clear supported count when accessibility is turned off.
								if (!v) $formData.facilities.car_toilet_supported = null;
							}
						}
						{disabled}
					/>
					<span class="font-medium text-slate-700">รถสุขาเคลื่อนที่สามารถเข้าถึงพื้นที่ได้</span>
				</label>

				{#if $formData.facilities.car_toilet_accessible}
					<Form.Field {form} name="facilities.car_toilet_supported">
						<Form.Control>
							{#snippet children({ props })}
								<Form.Label class="text-xs font-medium text-slate-700"
									>จำนวนที่ได้รับการสนับสนุนแล้ว</Form.Label
								>
								<div class="flex max-w-xs">
									<Input
										{...props}
										type="number"
										min="0"
										value={$formData.facilities.car_toilet_supported ?? ''}
										oninput={(e) =>
											($formData.facilities.car_toilet_supported =
												e.currentTarget.value === '' ? null : Number(e.currentTarget.value))}
										{disabled}
										placeholder="0"
										class="rounded-r-none bg-white pr-2 text-right"
									/>
									<span
										class="flex items-center rounded-r-md border border-l-0 border-input bg-muted px-3 text-xs text-muted-foreground"
										>คัน</span
									>
								</div>
							{/snippet}
						</Form.Control>
						<Form.FieldErrors />
					</Form.Field>
				{/if}
			</div>
		</div>

		<!-- 3c. Common Areas -->
		<div class="space-y-4">
			<h3 class="text-xs font-bold tracking-wider text-slate-400 uppercase">
				ข้อมูลพื้นที่ส่วนกลาง (Common Areas)
			</h3>

			<div class="grid grid-cols-1 gap-3 md:grid-cols-2">
				<label
					class="flex cursor-pointer items-center space-x-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-sm font-medium text-slate-800 shadow-2xs transition-colors hover:border-slate-300"
				>
					<Checkbox
						bind:checked={
							() => $formData.common_areas.central_kitchen ?? false,
							(v) => ($formData.common_areas.central_kitchen = v)
						}
						{disabled}
					/>
					<span>👨‍🍳 ลานประกอบอาหาร (ครัวกลาง)</span>
				</label>
				<label
					class="flex cursor-pointer items-center space-x-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-sm font-medium text-slate-800 shadow-2xs transition-colors hover:border-slate-300"
				>
					<Checkbox
						bind:checked={
							() => $formData.common_areas.helipad ?? false,
							(v) => ($formData.common_areas.helipad = v)
						}
						{disabled}
					/>
					<span>🚁 พื้นที่จอดเฮลิคอปเตอร์ (Helipad)</span>
				</label>
				<label
					class="flex cursor-pointer items-center space-x-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-sm font-medium text-slate-800 shadow-2xs transition-colors hover:border-slate-300"
				>
					<Checkbox
						bind:checked={
							() => $formData.common_areas.isolation_room ?? false,
							(v) => ($formData.common_areas.isolation_room = v)
						}
						{disabled}
					/>
					<span>🔴 ห้องแยกกักโรค (Isolation Room)</span>
				</label>
				<label
					class="flex cursor-pointer items-center space-x-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-sm font-medium text-slate-800 shadow-2xs transition-colors hover:border-slate-300"
				>
					<Checkbox
						bind:checked={
							() => $formData.common_areas.women_child_friendly_space ?? false,
							(v) => ($formData.common_areas.women_child_friendly_space = v)
						}
						{disabled}
					/>
					<span>🧸 พื้นที่สำหรับเด็ก/สตรี (Women &amp; Child Friendly Space)</span>
				</label>
			</div>

			<div class="grid grid-cols-1 gap-3 md:grid-cols-2">
				<Form.Field {form} name="common_areas.parking_capacity">
					<Form.Control>
						{#snippet children({ props })}
							<Form.Label>🚗 พื้นที่จอดรถ (คัน)</Form.Label>
							<Input
								{...props}
								type="number"
								min="0"
								value={$formData.common_areas.parking_capacity ?? ''}
								oninput={(e) =>
									($formData.common_areas.parking_capacity =
										e.currentTarget.value === '' ? null : Number(e.currentTarget.value))}
								{disabled}
								placeholder="0"
							/>
						{/snippet}
					</Form.Control>
					<Form.FieldErrors />
				</Form.Field>

				<Form.Field {form} name="common_areas.logistics_area_m2">
					<Form.Control>
						{#snippet children({ props })}
							<Form.Label>📦 พื้นที่จัดการโลจิสติกส์รวม (Drop-off &amp; Sorting)</Form.Label>
							<div class="flex">
								<Input
									{...props}
									type="number"
									min="0"
									step="any"
									value={$formData.common_areas.logistics_area_m2 ?? ''}
									oninput={(e) =>
										($formData.common_areas.logistics_area_m2 =
											e.currentTarget.value === '' ? null : Number(e.currentTarget.value))}
									{disabled}
									placeholder="0"
									class="rounded-r-none"
								/>
								<span
									class="flex items-center rounded-r-md border border-l-0 border-input bg-muted px-3 text-xs text-muted-foreground"
									>ตร.ม.</span
								>
							</div>
						{/snippet}
					</Form.Control>
					<Form.FieldErrors />
				</Form.Field>
			</div>
		</div>
	{/if}
</div>
