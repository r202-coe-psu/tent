<script lang="ts">
	import MapPin from '@lucide/svelte/icons/map-pin';
	import type { SuperForm } from 'sveltekit-superforms';
	import type { SuperFormData } from 'sveltekit-superforms/client';
	import {
		DEFAULT_SHELTER_FEATURE_FLAGS,
		UNKNOWN_STATUS_LABEL,
		type Shelter,
		type ProjectLevel
	} from '../domain/schema';
	import {
		applyAllowAssets,
		applyAllowPets,
		applyAllowVehicles,
		patchFeatureFlags
	} from '../domain/feature-flag-policy-sync';
	import { selectableOperationStatuses } from '../domain/shelter-close-flow';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import * as Form from '$lib/components/ui/form/index.js';
	import * as Select from '$lib/components/ui/select/index.js';
	import * as AlertDialog from '$lib/components/ui/alert-dialog/index.js';
	import SearchSelect from '$lib/components/search-select.svelte';
	import {
		useMasterData,
		formatMasterLabel,
		formatMasterLabelByCode
	} from '$lib/features/master-data';
	import { langState } from '$lib/states/i18n.svelte';
	import { useProvinces, useDistricts, useSubdistricts } from '../application/queries';
	import LocationMapPicker from './location-map-picker.svelte';

	let {
		form,
		formData,
		disabled = false,
		canClose = true,
		storedStatus,
		isSystemAdmin = false,
		isEdit = false,
		statusLocked = false,
		part = 'all'
	}: {
		form: SuperForm<Shelter>;
		formData: SuperFormData<Shelter>;
		disabled?: boolean;
		/** CR-219 FR-23: may this user choose "closed" (SA / manager of this shelter)? */
		canClose?: boolean;
		/** Operation status as stored (edit mode); undefined while creating. */
		storedStatus?: string;
		/** CR-252 FR-8: only system_admin may mark a shelter external, and only while creating. */
		isSystemAdmin?: boolean;
		isEdit?: boolean;
		/** CR-243 FR-28: a close job is queued / running — the status cannot be changed. */
		statusLocked?: boolean;
		part?: 'all' | 'general' | 'features' | 'address' | 'personnel';
	} = $props();

	const showGeneral = $derived(part === 'all' || part === 'general');
	const showFeatures = $derived(part === 'all' || part === 'features');
	const showAddress = $derived(part === 'all' || part === 'address');
	const showPersonnel = $derived(part === 'all' || part === 'personnel');

	// CR-252: an external shelter is run in another system — a basic-info-only form, locked at
	// `unknown`. The type is immutable once created (FR-9), so the switch is create-mode only.
	const isExternal = $derived($formData.is_external === true);
	const canSetExternal = $derived(isSystemAdmin && !isEdit);
	// FR-4: the one status change an external shelter allows is the system_admin takedown.
	const canCancelExternal = $derived(isSystemAdmin && isEdit);

	function setExternal(on: boolean) {
		$formData.is_external = on;
		$formData.operation_status = on ? 'unknown' : 'standby';
		if (!on) $formData.external_url = null;
	}

	const operationStatusOptions: { value: Shelter['operation_status']; label: string }[] = [
		{ value: 'standby', label: 'กำลังเตรียมการ (Preparing)' },
		{ value: 'active', label: 'เปิดรับผู้พักพิง (Active)' },
		{ value: 'full_capacity', label: 'เต็มความจุ (Full Capacity)' },
		{ value: 'closed', label: 'ปิดศูนย์ (Closed)' },
		{ value: 'cancelled', label: 'ยกเลิกศูนย์ (Cancelled)' },
		{ value: 'unknown', label: `${UNKNOWN_STATUS_LABEL} (Unknown)` }
	];

	const visibleOperationStatusOptions = $derived(
		isExternal
			? operationStatusOptions.filter(
					(o) => o.value === 'unknown' || (o.value === 'cancelled' && canCancelExternal)
				)
			: selectableOperationStatuses(
					operationStatusOptions.filter((o) => o.value !== 'unknown'),
					{ canClose, currentStatus: storedStatus }
				)
	);
	// FR-23: a closed shelter shows its value read-only to anyone who cannot reopen/close it.
	// FR-4: an external shelter's status is locked unless the system_admin edits it (takedown).
	const operationStatusLocked = $derived(
		statusLocked || (isExternal ? !canCancelExternal : !canClose && storedStatus === 'closed')
	);

	// draft-shelter-cancelled-status: cancelling hides the shelter from every public page and the
	// external API, so the switch to `cancelled` is confirmed first. Other changes apply at once.
	let confirmCancelOpen = $state(false);

	function selectOperationStatus(value: string) {
		if (value === $formData.operation_status) return;
		if (value === 'cancelled') {
			confirmCancelOpen = true;
			return;
		}
		$formData.operation_status = value as Shelter['operation_status'];
	}

	const projectLevelOptions: { value: ProjectLevel; label: string }[] = [
		{ value: 'community', label: 'ระดับชุมชน (จุดพักพิงย่อย/บ้านพี่เลี้ยง)' },
		{ value: 'lao', label: 'ระดับ อปท. (ศูนย์พักพิงหลักของเทศบาล)' },
		{ value: 'provincial', label: 'ระดับเมือง/จังหวัด (ศูนย์บัญชาการขนาดใหญ่/จุดยุทธศาสตร์)' }
	];

	// Master data (live query) — shelter_type (CR-019/CR-011 pattern).
	const shelterTypeQuery = useMasterData(() => 'shelter_type');

	const shelterTypeItems = $derived(
		(shelterTypeQuery.data?.items ?? [])
			.filter((i) => i.status === 'active')
			.map((i) => ({
				value: i.code,
				label: formatMasterLabel(i, langState.current)
			}))
	);

	// CR-198: dropdown offers active kinds only; the trigger resolves against every item so a
	// stored code that was deactivated since still shows its label (FR-8).
	const siteKindQuery = useMasterData(() => 'site_kind');
	const siteKindItems = $derived(siteKindQuery.data?.items ?? []);
	const siteKindOptions = $derived(
		siteKindItems
			.filter((i) => i.status === 'active')
			.map((i) => ({ value: i.code, label: formatMasterLabel(i, langState.current) }))
	);

	// Seed configured default (master_data `is_default`) for shelter_type when untouched.
	// A new shelter starts empty → gets the default; an existing shelter already
	// has values (superForm initialises synchronously) so the once/only-when-empty
	// guard leaves them alone. (CR-049)
	let defaultsSeeded = false;
	$effect(() => {
		const stItems = shelterTypeQuery.data?.items;
		if (isEdit || !stItems || defaultsSeeded) return;
		defaultsSeeded = true;
		if (!$formData.shelter_type) {
			const d = stItems.find((i) => i.is_default && i.status === 'active');
			if (d) $formData.shelter_type = d.code;
		}
	});

	// Same once/only-when-empty seeding for site_kind (CR-198 FR-9).
	let siteKindSeeded = false;
	$effect(() => {
		const items = siteKindQuery.data?.items;
		if (isEdit || !items || siteKindSeeded) return;
		siteKindSeeded = true;
		if (!$formData.site_kind) {
			const d = items.find((i) => i.is_default && i.status === 'active');
			if (d) $formData.site_kind = d.code;
		}
	});

	const selectTriggerClass =
		"flex !h-9 w-full items-start rounded-md border border-input bg-background px-3 !pt-1.5 text-sm font-medium shadow-xs focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 data-placeholder:text-muted-foreground [&_svg]:self-center [&_svg:not([class*='size-'])]:size-4";

	function ensureKeyPersonnel() {
		if (!$formData.key_personnel) {
			$formData.key_personnel = { eoc_liaison: {}, medical_lead: {}, kitchen_lead: {} };
		}
	}

	const personnelRows: { key: 'eoc_liaison' | 'medical_lead' | 'kitchen_lead'; label: string }[] = [
		{ key: 'eoc_liaison', label: 'ผู้ประสานงาน (Coordinator)' },
		{ key: 'medical_lead', label: 'หัวหน้าทีมแพทย์/พยาบาล (Medical Lead)' },
		{ key: 'kitchen_lead', label: 'หัวหน้าโรงครัว (Kitchen Lead)' }
	];

	type AddressFieldKey = 'address_no' | 'village_no';
	const addressFields: { key: AddressFieldKey; label: string; placeholder: string }[] = [
		{ key: 'address_no', label: 'บ้านเลขที่', placeholder: 'เช่น 99/1' },
		{ key: 'village_no', label: 'หมู่ที่', placeholder: 'เช่น 5' }
	];

	// Province → district → subdistrict cascade (each step filters/disables the
	// next). Subdistrict selection also auto-fills postal_code from the dataset.
	const provincesQuery = useProvinces();
	const districtsQuery = useDistricts(() => $formData.province ?? null);
	const subdistrictsQuery = useSubdistricts(
		() => $formData.province ?? null,
		() => $formData.district ?? null
	);

	// SearchSelect options — the raw lists are string[]/{ subdistrict, zipcode }[].
	const provinceItems = $derived((provincesQuery.data ?? []).map((p) => ({ value: p, label: p })));
	const districtItems = $derived((districtsQuery.data ?? []).map((d) => ({ value: d, label: d })));
	const subdistrictItems = $derived(
		(subdistrictsQuery.data ?? []).map((s) => ({ value: s.subdistrict, label: s.subdistrict }))
	);

	function selectProvince(value: string | null) {
		$formData.province = value;
		// Downstream choices no longer apply to the new province.
		$formData.district = null;
		$formData.subdistrict = null;
		$formData.postal_code = null;
	}

	function selectDistrict(value: string | null) {
		$formData.district = value;
		$formData.subdistrict = null;
		$formData.postal_code = null;
	}

	function selectSubdistrict(value: string | null) {
		$formData.subdistrict = value;
		const match = (subdistrictsQuery.data ?? []).find((s) => s.subdistrict === value);
		$formData.postal_code = match ? String(match.zipcode) : null;
	}

	function ensureFeatureFlags() {
		if (!$formData.feature_flags) {
			$formData.feature_flags = { ...DEFAULT_SHELTER_FEATURE_FLAGS };
		}
	}

	function setEnableMedicalScreening(checked: boolean) {
		ensureFeatureFlags();
		$formData.feature_flags = patchFeatureFlags($formData.feature_flags, {
			enable_medical_screening: checked
		});
	}

	function setAcceptsPreRegistration(checked: boolean) {
		ensureFeatureFlags();
		$formData.feature_flags = patchFeatureFlags($formData.feature_flags, {
			accepts_pre_registration: checked
		});
	}

	// CR-251 FR-25: hiding the shelter is confirmed first; turning it back on applies at once.
	let confirmHideOpen = $state(false);

	function setPublicVisible(checked: boolean) {
		if (!checked) {
			confirmHideOpen = true;
			return;
		}
		applyPublicVisible(true);
	}

	function applyPublicVisible(checked: boolean) {
		ensureFeatureFlags();
		$formData.feature_flags = patchFeatureFlags($formData.feature_flags, {
			public_visible: checked
		});
	}

	function setAcceptsReferrals(checked: boolean) {
		ensureFeatureFlags();
		$formData.feature_flags = patchFeatureFlags($formData.feature_flags, {
			accepts_referrals: checked
		});
	}

	function setKioskPhoneCheckIn(checked: boolean) {
		ensureFeatureFlags();
		$formData.feature_flags = patchFeatureFlags($formData.feature_flags, {
			kiosk_phone_check_in_enabled: checked
		});
	}

	function setKioskThaidCheckIn(checked: boolean) {
		ensureFeatureFlags();
		$formData.feature_flags = patchFeatureFlags($formData.feature_flags, {
			kiosk_thaid_check_in_enabled: checked
		});
	}

	function setKioskWalkInRegistration(checked: boolean) {
		ensureFeatureFlags();
		$formData.feature_flags = patchFeatureFlags($formData.feature_flags, {
			kiosk_walk_in_registration_enabled: checked
		});
	}

	/** Registration toggles — also mirror the related policy sections (pets / luggage / parking). */
	function setAllowPets(checked: boolean) {
		const next = applyAllowPets($formData, checked);
		$formData.feature_flags = next.feature_flags;
		$formData.admission_policy = next.admission_policy;
	}

	function setAllowAssets(checked: boolean) {
		const next = applyAllowAssets($formData, checked);
		$formData.feature_flags = next.feature_flags;
		$formData.luggage_policy = next.luggage_policy;
	}

	function setAllowVehicles(checked: boolean) {
		const next = applyAllowVehicles($formData, checked);
		$formData.feature_flags = next.feature_flags;
		$formData.parking_policy = next.parking_policy;
	}
</script>

<svelte:element
	this={part === 'all' ? 'section' : 'div'}
	id={part === 'all' ? 'basic-info' : `basic-info-${part}`}
	class={part === 'all'
		? 'shelter-form-scroll-mt mb-6 space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs transition-shadow hover:shadow-sm sm:p-8'
		: 'space-y-6'}
>
	{#if part === 'all'}
		<div class="flex items-center gap-3 border-b border-slate-100 pb-4">
			<div
				class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0A2647]/5 text-[#0A2647]"
			>
				<MapPin class="h-5 w-5" />
			</div>
			<div>
				<div class="flex items-center gap-2">
					<span class="text-xs font-bold tracking-wider text-[#0284C7] uppercase">ส่วนที่ 1</span>
				</div>
				<h2 class="text-base font-bold text-[#0A2647] sm:text-lg">ข้อมูลพื้นฐานและที่ตั้ง</h2>
			</div>
		</div>
	{/if}

	{#if showGeneral}
		<h3 class="text-xs font-bold tracking-wider text-slate-400 uppercase">ข้อมูลหลัก</h3>

		<Form.Field {form} name="name">
			<Form.Control>
				{#snippet children({ props })}
					<Form.Label>ชื่อศูนย์พักพิง<span class="text-destructive">*</span></Form.Label>
					<Input
						{...props}
						bind:value={$formData.name}
						{disabled}
						placeholder="เช่น โรงเรียนบ้านค่าย (ศูนย์พักพิงชั่วคราว)"
					/>
				{/snippet}
			</Form.Control>
			<Form.FieldErrors />
		</Form.Field>

		<Form.Field {form} name="name_short">
			<Form.Control>
				{#snippet children({ props })}
					<Form.Label>ชื่อย่อ (แสดงบนแผนที่)</Form.Label>
					<Input
						{...props}
						value={$formData.name_short ?? ''}
						oninput={(e) => ($formData.name_short = e.currentTarget.value || null)}
						{disabled}
						placeholder="เช่น รร.บ้านค่าย"
					/>
				{/snippet}
			</Form.Control>
			<Form.Description>
				ใช้แทนชื่อเต็มบนหมุดแผนที่ ไม่เกิน 64 ตัวอักษร (เว้นว่างได้)
			</Form.Description>
			<Form.FieldErrors />
		</Form.Field>

		{#if canSetExternal}
			<div
				class="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 shadow-2xs"
			>
				<div class="space-y-0.5">
					<label for="is-external-switch" class="text-sm font-semibold text-slate-800">
						ศูนย์จากระบบภายนอก (External)
					</label>
					<p class="text-xs text-slate-500">
						ศูนย์ที่บริหารในระบบอื่น — แสดงให้สาธารณะเห็นพร้อมลิงก์ แต่ไม่นับความจุ
						ไม่รับจอง/ลงทะเบียน/บริจาค เลือกได้ตอนสร้างเท่านั้น และเปลี่ยนภายหลังไม่ได้
					</p>
				</div>
				<Switch
					id="is-external-switch"
					checked={isExternal}
					onCheckedChange={setExternal}
					{disabled}
				/>
			</div>
		{:else if isExternal}
			<p
				class="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600"
				data-testid="external-locked-note"
			>
				ศูนย์จากระบบภายนอก (External) — เปลี่ยนชนิดภายหลังไม่ได้
			</p>
		{/if}

		{#if isExternal}
			<Form.Field {form} name="external_url">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>ลิงก์ไปยังระบบต้นทาง (External URL)</Form.Label>
						<Input
							{...props}
							type="url"
							inputmode="url"
							bind:value={() => $formData.external_url ?? '', (v) => ($formData.external_url = v)}
							{disabled}
							placeholder="https://"
						/>
					{/snippet}
				</Form.Control>
				<Form.Description>ต้องขึ้นต้นด้วย https:// (เว้นว่างได้)</Form.Description>
				<Form.FieldErrors />
			</Form.Field>

			<Form.Field {form} name="capacity">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>ความจุสูงสุด (Max Capacity)</Form.Label>
						<div class="flex">
							<Input
								{...props}
								type="number"
								min="1"
								bind:value={$formData.capacity}
								{disabled}
								placeholder="เช่น 150 (เว้นว่างได้)"
								class="rounded-r-none"
							/>
							<span
								class="flex items-center rounded-r-md border border-l-0 border-input bg-muted px-3 text-xs text-muted-foreground"
								>คน</span
							>
						</div>
					{/snippet}
				</Form.Control>
				<Form.Description>ไม่นับ occupancy — ใช้เป็นข้อมูลอ้างอิงเท่านั้น</Form.Description>
				<Form.FieldErrors />
			</Form.Field>
		{/if}

		<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
			<Form.Field {form} name="site_kind">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>ประเภทศูนย์<span class="text-destructive">*</span></Form.Label>
						<Select.Root type="single" bind:value={$formData.site_kind} {disabled}>
							<Select.Trigger {...props} class={selectTriggerClass}>
								{$formData.site_kind
									? formatMasterLabelByCode($formData.site_kind, siteKindItems, langState.current)
									: '— เลือกประเภทศูนย์ —'}
							</Select.Trigger>
							<Select.Content>
								{#each siteKindOptions as opt (opt.value)}
									<Select.Item value={opt.value} label={opt.label} />
								{/each}
							</Select.Content>
						</Select.Root>
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>

			<Form.Field {form} name="operation_status">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>สถานะการปฏิบัติการ (Operating Status)</Form.Label>
						<Select.Root
							type="single"
							bind:value={() => $formData.operation_status, selectOperationStatus}
							disabled={disabled || operationStatusLocked}
						>
							<Select.Trigger {...props} class={selectTriggerClass}>
								{operationStatusOptions.find((o) => o.value === $formData.operation_status)
									?.label ?? '— เลือกสถานะ —'}
							</Select.Trigger>
							<Select.Content>
								{#each visibleOperationStatusOptions as opt (opt.value)}
									<Select.Item value={opt.value} label={opt.label} />
								{/each}
							</Select.Content>
						</Select.Root>
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>

			<AlertDialog.Root bind:open={confirmCancelOpen}>
				<AlertDialog.Content>
					<AlertDialog.Header>
						<AlertDialog.Title>ยืนยันยกเลิกศูนย์นี้?</AlertDialog.Title>
						<AlertDialog.Description>
							ศูนย์ที่ยกเลิกจะไม่แสดงในหน้าสาธารณะทุกหน้าและ API ภายนอก
							และรับจอง/ลงทะเบียนล่วงหน้าไม่ได้ — ใช้กับศูนย์ที่สร้างผิดหรือไม่เคยเปิดใช้งาน
							(ปิดศูนย์ตามปกติให้เลือก「ปิดศูนย์」) เปลี่ยนกลับเป็นสถานะอื่นได้ภายหลัง
						</AlertDialog.Description>
					</AlertDialog.Header>
					<AlertDialog.Footer>
						<AlertDialog.Cancel>ไม่ยกเลิก</AlertDialog.Cancel>
						<AlertDialog.Action
							class="bg-destructive text-white hover:bg-destructive/90"
							onclick={() => {
								$formData.operation_status = 'cancelled';
								confirmCancelOpen = false;
							}}
						>
							ยืนยันยกเลิกศูนย์
						</AlertDialog.Action>
					</AlertDialog.Footer>
				</AlertDialog.Content>
			</AlertDialog.Root>

			<Form.Field {form} name="shelter_type">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>ประเภทอาคาร</Form.Label>
						<Select.Root
							type="single"
							bind:value={
								() => $formData.shelter_type ?? '', (v) => ($formData.shelter_type = v || null)
							}
							{disabled}
						>
							<Select.Trigger {...props} class={selectTriggerClass}>
								{shelterTypeItems.find((o) => o.value === $formData.shelter_type)?.label ??
									'— เลือกประเภท —'}
							</Select.Trigger>
							<Select.Content>
								{#each shelterTypeItems as opt (opt.value)}
									<Select.Item value={opt.value} label={opt.label} />
								{/each}
							</Select.Content>
						</Select.Root>
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>

			{#if !isExternal}
				<Form.Field {form} name="floor_count">
					<Form.Control>
						{#snippet children({ props })}
							<Form.Label>จำนวนชั้น</Form.Label>
							<div class="flex">
								<Input
									{...props}
									type="number"
									min="1"
									step="1"
									value={$formData.floor_count ?? ''}
									oninput={(e) =>
										($formData.floor_count =
											e.currentTarget.value === '' ? null : Number(e.currentTarget.value))}
									{disabled}
									placeholder="เช่น 1 หรือ 2"
									class="rounded-r-none"
								/>
								<span
									class="flex items-center rounded-r-md border border-l-0 border-input bg-muted px-3 text-xs text-muted-foreground"
									>ชั้น</span
								>
							</div>
						{/snippet}
					</Form.Control>
					<Form.FieldErrors />
				</Form.Field>
			{/if}
		</div>

		{#if !isExternal}
			<Form.Field {form} name="project_level">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>ระดับโครงการ (Project Level)</Form.Label>
						<Select.Root
							type="single"
							bind:value={
								() => $formData.project_level ?? '',
								(v) => ($formData.project_level = (v || null) as ProjectLevel | null)
							}
							{disabled}
						>
							<Select.Trigger {...props} class={selectTriggerClass}>
								{projectLevelOptions.find((o) => o.value === $formData.project_level)?.label ??
									'— เลือกระดับ —'}
							</Select.Trigger>
							<Select.Content>
								{#each projectLevelOptions as opt (opt.value)}
									<Select.Item value={opt.value} label={opt.label} />
								{/each}
							</Select.Content>
						</Select.Root>
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>
		{/if}

		<Form.Field {form} name="location.address">
			<Form.Control>
				{#snippet children({ props })}
					<Form.Label>ที่อยู่ตามเขตการปกครอง</Form.Label>
					<Input
						{...props}
						value={$formData.location?.address ?? ''}
						oninput={(e) => {
							if (!$formData.location) $formData.location = {};
							$formData.location.address = e.currentTarget.value;
						}}
						{disabled}
						placeholder="เช่น เทศบาลเมืองคอหงส์"
					/>
				{/snippet}
			</Form.Control>
			<Form.FieldErrors />
		</Form.Field>

		<Form.Field {form} name="location.lat">
			<Form.Control>
				<Form.Label>ตำแหน่งพิกัด (Location Pin)</Form.Label>
				<LocationMapPicker
					lat={$formData.location?.lat ?? null}
					lng={$formData.location?.lng ?? null}
					{disabled}
					onchange={(newLat, newLng) => {
						if (!$formData.location) $formData.location = {};
						$formData.location.lat = newLat;
						$formData.location.lng = newLng;
					}}
				/>
			</Form.Control>
			<Form.FieldErrors />
		</Form.Field>
		<Form.Field {form} name="location.lng">
			<Form.FieldErrors />
		</Form.Field>

		<!-- Center manager (contact) -->
		<h3 class="text-xs font-bold tracking-wider text-slate-400 uppercase">
			ผู้ประสานงานหลัก (Contact)
		</h3>

		<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
			<Form.Field {form} name="contact.name">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>ผู้จัดการศูนย์</Form.Label>
						<Input
							{...props}
							bind:value={
								() => $formData.contact?.name ?? '',
								(value) => {
									if (!$formData.contact) $formData.contact = {};
									$formData.contact.name = value;
								}
							}
							{disabled}
							placeholder="เช่น นาย สมชาย ใจดี"
						/>
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>

			<Form.Field {form} name="contact.phone">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>เบอร์โทร</Form.Label>
						<Input
							{...props}
							type="tel"
							value={$formData.contact?.phone ?? ''}
							oninput={(e) => {
								if (!$formData.contact) $formData.contact = {};
								$formData.contact.phone = e.currentTarget.value;
							}}
							{disabled}
							placeholder="เช่น 074-123456"
						/>
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>
		</div>

		<Form.Field {form} name="operating_org">
			<Form.Control>
				{#snippet children({ props })}
					<Form.Label>หน่วยงานที่ดูแล</Form.Label>
					<Input
						{...props}
						value={$formData.operating_org ?? ''}
						oninput={(e) => ($formData.operating_org = e.currentTarget.value || null)}
						{disabled}
						placeholder="เช่น เทศบาลนครหาดใหญ่"
					/>
				{/snippet}
			</Form.Control>
			<Form.Description>หน่วยงานที่รับผิดชอบดูแลศูนย์นี้ (เว้นว่างได้)</Form.Description>
			<Form.FieldErrors />
		</Form.Field>
	{/if}

	{#if showFeatures && !isExternal}
		<AlertDialog.Root bind:open={confirmHideOpen}>
			<AlertDialog.Content>
				<AlertDialog.Header>
					<AlertDialog.Title>ซ่อนศูนย์จากหน้าสาธารณะ?</AlertDialog.Title>
					<AlertDialog.Description>
						ประชาชนและหน่วยงานภายนอกจะไม่เห็นศูนย์นี้และข้อมูลผู้พักพิงทั้งหมด จนกว่าจะเปิดกลับ
					</AlertDialog.Description>
				</AlertDialog.Header>
				<AlertDialog.Footer>
					<AlertDialog.Cancel>ยกเลิก</AlertDialog.Cancel>
					<AlertDialog.Action
						class="bg-destructive text-white hover:bg-destructive/90"
						onclick={() => {
							applyPublicVisible(false);
							confirmHideOpen = false;
						}}
					>
						ซ่อนศูนย์
					</AlertDialog.Action>
				</AlertDialog.Footer>
			</AlertDialog.Content>
		</AlertDialog.Root>

		<!-- Operational feature flags (CR-016 registration steps + CR-106 Station 2) -->
		<h3 class="text-xs font-bold tracking-wider text-slate-400 uppercase">
			คุณสมบัติการปฏิบัติการ (Feature Flags)
		</h3>

		<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
			<div
				class="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 shadow-2xs transition-colors hover:border-slate-300"
			>
				<div class="min-w-0 flex-1 space-y-1">
					<label for="accepts-pre-registration" class="text-sm font-semibold text-slate-800">
						รับลงทะเบียนเข้าพักล่วงหน้าจากหน้าสาธารณะ
					</label>
					<p class="text-xs text-slate-500">
						เปิด: แสดงปุ่มลงทะเบียนบน /shelters และให้เลือกศูนย์นี้ใน /pre-register · ปิด:
						ศูนย์ยังปรากฏในรายการ แต่จองผ่านหน้าสาธารณะไม่ได้ (ค่าเริ่มต้นปิด)
					</p>
				</div>
				<Switch
					id="accepts-pre-registration"
					checked={$formData.feature_flags?.accepts_pre_registration ?? false}
					onCheckedChange={(v) => setAcceptsPreRegistration(v === true)}
					{disabled}
					aria-label="รับลงทะเบียนเข้าพักล่วงหน้าจากหน้าสาธารณะ"
				/>
			</div>

			<div
				class="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 shadow-2xs transition-colors hover:border-slate-300"
			>
				<div class="min-w-0 flex-1 space-y-1">
					<label for="public-visible" class="text-sm font-semibold text-slate-800">
						แสดงศูนย์นี้บนหน้าสาธารณะ
					</label>
					<p id="public-visible-desc" class="text-xs text-slate-500">
						เปิด: ประชาชนเห็นศูนย์นี้ในหน้าค้นหาศูนย์ · ปิด:
						ประชาชนและหน่วยงานภายนอกจะไม่เห็นศูนย์นี้และจำนวนผู้พักอาศัย (ค่าเริ่มต้นเปิด)
					</p>
				</div>
				<Switch
					id="public-visible"
					bind:checked={
						() => $formData.feature_flags?.public_visible ?? true,
						(v) => setPublicVisible(v === true)
					}
					{disabled}
					aria-describedby="public-visible-desc"
				/>
			</div>

			<div
				class="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 shadow-2xs transition-colors hover:border-slate-300"
			>
				<div class="min-w-0 flex-1 space-y-1">
					<label for="accepts-referrals" class="text-sm font-semibold text-slate-800">
						รับผู้พักพิงที่ส่งต่อมาจากศูนย์อื่น
					</label>
					<p id="accepts-referrals-desc" class="text-xs text-slate-500">
						เปิด: ศูนย์อื่นส่งผู้พักพิงมาที่นี่ได้ · ปิด: ศูนย์อื่นส่งมาไม่ได้
						และใบส่งต่อที่รออยู่จะกดรับไม่ได้ (ยังกดปฏิเสธได้) (ค่าเริ่มต้นเปิด)
					</p>
				</div>
				<Switch
					id="accepts-referrals"
					checked={$formData.feature_flags?.accepts_referrals ?? true}
					onCheckedChange={(v) => setAcceptsReferrals(v === true)}
					{disabled}
					aria-describedby="accepts-referrals-desc"
				/>
			</div>

			<div
				class="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 shadow-2xs transition-colors hover:border-slate-300"
			>
				<div class="min-w-0 flex-1 space-y-1">
					<label for="kiosk-walk-in-registration" class="text-sm font-medium text-card-foreground">
						อนุญาตลงทะเบียนผู้พักพิงใหม่ที่ Kiosk
					</label>
					<p class="text-xs text-muted-foreground">
						เปิด: แสดงปุ่มลงทะเบียนใหม่เมื่อไม่พบข้อมูลในศูนย์นี้ · ปิด: ซ่อนช่องทางนี้
						(ค่าเริ่มต้นปิด)
					</p>
				</div>
				<Switch
					id="kiosk-walk-in-registration"
					checked={$formData.feature_flags?.kiosk_walk_in_registration_enabled ?? false}
					onCheckedChange={(v) => setKioskWalkInRegistration(v === true)}
					{disabled}
					aria-label="อนุญาตลงทะเบียนผู้พักพิงใหม่ที่ Kiosk"
				/>
			</div>

			<div
				class="flex items-center justify-between gap-3 rounded-lg border border-shelter-border bg-background p-4"
			>
				<div class="min-w-0 flex-1 space-y-1">
					<label for="kiosk-phone-check-in" class="text-sm font-medium text-card-foreground">
						เปิดพิมพ์ QR ด้วยเบอร์โทร
					</label>
					<p class="text-xs text-muted-foreground">
						เปิด: ตู้ Kiosk แสดงเมนู «พิมพ์ QR» ให้พิมพ์ QR Code ใหม่ด้วยเบอร์โทร · ปิด: ซ่อนเมนูนี้
						(ค่าเริ่มต้นปิด)
					</p>
				</div>
				<Switch
					id="kiosk-phone-check-in"
					checked={$formData.feature_flags?.kiosk_phone_check_in_enabled ?? false}
					onCheckedChange={(v) => setKioskPhoneCheckIn(v === true)}
					{disabled}
					aria-label="เปิดพิมพ์ QR ด้วยเบอร์โทร"
				/>
			</div>

			<div
				class="flex items-center justify-between gap-3 rounded-lg border border-shelter-border bg-background p-4"
			>
				<div class="min-w-0 flex-1 space-y-1">
					<label for="kiosk-thaid-check-in" class="text-sm font-medium text-card-foreground">
						รายงานตัวด้วย ThaiD ที่ตู้ kiosk
					</label>
					<p class="text-xs text-muted-foreground">
						เปิด: ผู้พักพิงยืนยันตัวตนด้วยแอป ThaiD บนมือถือของตนเอง · ต้องเปิด ThaiD ระดับระบบที่
						/system-management/security ด้วย และมือถือผู้พักพิงต้องมีอินเทอร์เน็ต · ปิด:
						ซ่อนช่องทางนี้ (ค่าเริ่มต้นปิด)
					</p>
				</div>
				<Switch
					id="kiosk-thaid-check-in"
					checked={$formData.feature_flags?.kiosk_thaid_check_in_enabled ?? false}
					onCheckedChange={(v) => setKioskThaidCheckIn(v === true)}
					{disabled}
					aria-label="รายงานตัวด้วย ThaiD ที่ตู้ kiosk"
				/>
			</div>

			<div
				class="flex items-center justify-between gap-3 rounded-lg border border-shelter-border bg-background p-4"
			>
				<label
					for="enable-medical-screening"
					class="min-w-0 flex-1 text-sm font-semibold text-slate-800"
				>
					เปิดจุดคัดกรองสุขภาพ
				</label>
				<Switch
					id="enable-medical-screening"
					checked={$formData.feature_flags?.enable_medical_screening ?? false}
					onCheckedChange={(v) => setEnableMedicalScreening(v === true)}
					{disabled}
					aria-label="เปิดจุดคัดกรองสุขภาพ"
				/>
			</div>

			<div
				class="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 shadow-2xs transition-colors hover:border-slate-300"
			>
				<label for="allow-pets" class="min-w-0 flex-1 text-sm font-semibold text-slate-800">
					บันทึกสัตว์เลี้ยงตอนลงทะเบียน
				</label>
				<Switch
					id="allow-pets"
					checked={$formData.feature_flags?.allow_pets ?? false}
					onCheckedChange={(v) => setAllowPets(v === true)}
					{disabled}
					aria-label="บันทึกสัตว์เลี้ยงตอนลงทะเบียน"
				/>
			</div>

			<div
				class="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 shadow-2xs transition-colors hover:border-slate-300"
			>
				<label for="allow-assets" class="min-w-0 flex-1 text-sm font-semibold text-slate-800">
					บันทึกทรัพย์สิน / สัมภาระตอนลงทะเบียน
				</label>
				<Switch
					id="allow-assets"
					checked={$formData.feature_flags?.allow_assets ?? false}
					onCheckedChange={(v) => setAllowAssets(v === true)}
					{disabled}
					aria-label="บันทึกทรัพย์สินสัมภาระตอนลงทะเบียน"
				/>
			</div>

			<div
				class="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 shadow-2xs transition-colors hover:border-slate-300"
			>
				<label for="allow-vehicles" class="min-w-0 flex-1 text-sm font-semibold text-slate-800">
					บันทึกยานพาหนะตอนลงทะเบียน
				</label>
				<Switch
					id="allow-vehicles"
					checked={$formData.feature_flags?.allow_vehicles ?? false}
					onCheckedChange={(v) => setAllowVehicles(v === true)}
					{disabled}
					aria-label="บันทึกยานพาหนะตอนลงทะเบียน"
				/>
			</div>
		</div>
	{/if}

	{#if showAddress}
		<!-- Structured address (CR-023 FR-23-0b/0c) -->
		<h3 class="text-xs font-bold tracking-wider text-slate-400 uppercase">
			ที่อยู่ทางกายภาพ (Physical Address)
		</h3>

		<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
			<Form.Field {form} name="municipality_zone">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>โซนเทศบาล (Municipality Zone)</Form.Label>
						<Input
							{...props}
							value={$formData.municipality_zone ?? ''}
							oninput={(e) => ($formData.municipality_zone = e.currentTarget.value || null)}
							{disabled}
							placeholder="ระบุเขตเทศบาล..."
						/>
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>

			<Form.Field {form} name="community">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>ชุมชน (Community)</Form.Label>
						<Input
							{...props}
							value={$formData.community ?? ''}
							oninput={(e) => ($formData.community = e.currentTarget.value || null)}
							{disabled}
							placeholder="ระบุชุมชน..."
						/>
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>
		</div>

		<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
			{#each addressFields as field (field.key)}
				<Form.Field {form} name={field.key}>
					<Form.Control>
						{#snippet children({ props })}
							<Form.Label>{field.label}</Form.Label>
							<Input
								{...props}
								value={$formData[field.key] ?? ''}
								oninput={(e) => ($formData[field.key] = e.currentTarget.value || null)}
								{disabled}
								placeholder={field.placeholder}
							/>
						{/snippet}
					</Form.Control>
					<Form.FieldErrors />
				</Form.Field>
			{/each}
		</div>

		<!-- Province → district → subdistrict cascade (largest to smallest; each
	     step is disabled until the previous one is chosen). -->
		<div class="grid grid-cols-1 gap-4 md:grid-cols-3">
			<Form.Field {form} name="province">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>จังหวัด</Form.Label>
						<SearchSelect
							name="province"
							options={provinceItems}
							bind:value={() => $formData.province ?? '', (v) => selectProvince(v || null)}
							placeholder={provincesQuery.isLoading ? 'กำลังโหลด...' : 'เลือกจังหวัด...'}
							searchPlaceholder="ค้นหาจังหวัด..."
							emptyText="ไม่พบจังหวัด"
							disabled={disabled || provincesQuery.isLoading}
							controlProps={props}
							class="h-9 rounded-md"
						/>
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>

			<Form.Field {form} name="district">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>อำเภอ/เขต</Form.Label>
						<SearchSelect
							name="district"
							options={districtItems}
							bind:value={() => $formData.district ?? '', (v) => selectDistrict(v || null)}
							placeholder={!$formData.province
								? 'เลือกจังหวัดก่อน'
								: districtsQuery.isLoading
									? 'กำลังโหลด...'
									: 'เลือกอำเภอ...'}
							searchPlaceholder="ค้นหาอำเภอ..."
							emptyText="ไม่พบอำเภอ"
							disabled={disabled || !$formData.province || districtsQuery.isLoading}
							controlProps={props}
							class="h-9 rounded-md"
						/>
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>

			<Form.Field {form} name="subdistrict">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>ตำบล/แขวง</Form.Label>
						<SearchSelect
							name="subdistrict"
							options={subdistrictItems}
							bind:value={() => $formData.subdistrict ?? '', (v) => selectSubdistrict(v || null)}
							placeholder={!$formData.district
								? 'เลือกอำเภอก่อน'
								: subdistrictsQuery.isLoading
									? 'กำลังโหลด...'
									: 'เลือกตำบล...'}
							searchPlaceholder="ค้นหาตำบล..."
							emptyText="ไม่พบตำบล"
							disabled={disabled || !$formData.district || subdistrictsQuery.isLoading}
							controlProps={props}
							class="h-9 rounded-md"
						/>
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>
		</div>

		<Form.Field {form} name="postal_code">
			<Form.Control>
				{#snippet children({ props })}
					<Form.Label>รหัสไปรษณีย์</Form.Label>
					<Input
						{...props}
						value={$formData.postal_code ?? ''}
						oninput={(e) => ($formData.postal_code = e.currentTarget.value || null)}
						disabled={disabled || !$formData.subdistrict}
						placeholder={!$formData.subdistrict ? 'เลือกตำบลก่อน' : 'เช่น 90110'}
					/>
				{/snippet}
			</Form.Control>
			<Form.FieldErrors />
		</Form.Field>
	{/if}

	{#if showPersonnel}
		{#if !isExternal}
			<!-- Key personnel (CR-023 FR-23-2/3) -->
			<h3 class="text-xs font-bold tracking-wider text-slate-400 uppercase">
				ข้อมูลบุคลากรหลัก (Key Personnel)
			</h3>

			<div class="space-y-3">
				{#each personnelRows as row (row.key)}
					<div class="grid grid-cols-1 items-end gap-3 md:grid-cols-[1fr_1fr]">
						<div class="space-y-1">
							<span class="text-sm font-medium">{row.label}</span>
							<Input
								bind:value={
									() => $formData.key_personnel?.[row.key]?.name ?? '',
									(value) => {
										ensureKeyPersonnel();
										$formData.key_personnel![row.key] = {
											...$formData.key_personnel![row.key],
											name: value || null
										};
									}
								}
								{disabled}
								placeholder="ชื่อ-สกุล"
							/>
						</div>
						<Input
							type="tel"
							value={$formData.key_personnel?.[row.key]?.phone ?? ''}
							oninput={(e) => {
								ensureKeyPersonnel();
								$formData.key_personnel![row.key] = {
									...$formData.key_personnel![row.key],
									phone: e.currentTarget.value || null
								};
							}}
							{disabled}
							placeholder="เบอร์โทร"
						/>
					</div>
				{/each}
			</div>
		{/if}
	{/if}
</svelte:element>
