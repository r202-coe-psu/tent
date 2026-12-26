<script lang="ts">
	import MapPinX from '@lucide/svelte/icons/map-pin-x';
	import LocateFixed from '@lucide/svelte/icons/locate-fixed';
	import Loader2 from '@lucide/svelte/icons/loader-2';
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import * as Select from '$lib/components/ui/select/index.js';
	import SearchSelect from '$lib/components/search-select.svelte';
	import { useMasterData } from '$lib/features/master-data';
	import { useDistricts, useProvinces, useSubdistricts } from '$lib/features/shelters';
	import {
		buildHousingTypeSelectItems,
		housingTypeLabelForCode,
		setHousingTypeFromSelect
	} from '../../domain/housing-type-ui';
	import { resolveCurrentThaiLocation } from '$lib/utils/nominatim';
	import { langState } from '$lib/states/i18n.svelte';
	import { getTranslation } from '$lib/utils/i18n';
	import { PUBLIC_BOOKING_FORM_I18N } from '$lib/constants/i18n';
	import { STAFF_FORM_FIELDS_I18N } from '../_constants/staff-form-fields.i18n';

	let {
		housing_type = $bindable('owned_house'),
		residence_landmark = $bindable(''),
		address_no = $bindable(''),
		village_no = $bindable(''),
		subdistrict = $bindable(''),
		district = $bindable(''),
		province = $bindable(''),
		postal_code = $bindable(''),
		dorm_name = $bindable<string | null | undefined>(null),
		dorm_building = $bindable<string | null | undefined>(null),
		dorm_floor = $bindable<string | null | undefined>(null),
		dorm_room = $bindable<string | null | undefined>(null),
		/**
		 * CR-148: split dorm residences into dorm / building / floor / room. Only enable where
		 * the caller persists `dorm_*` — otherwise the legacy「เลขห้อง」field stays.
		 */
		dormFields = false,
		disabled = false,
		required = false,
		loadMasterHousingTypes = true,
		showHousing = true,
		errors
	}: {
		housing_type?: string | null;
		residence_landmark?: string;
		address_no?: string;
		village_no?: string;
		subdistrict?: string;
		district?: string;
		province?: string;
		postal_code?: string;
		dorm_name?: string | null;
		dorm_building?: string | null;
		dorm_floor?: string | null;
		dorm_room?: string | null;
		dormFields?: boolean;
		disabled?: boolean;
		required?: boolean;
		/**
		 * When false (e.g. public channel without back-office API), skip master fetch.
		 * Option *values* are always CR-112 codes from defaults either way.
		 */
		loadMasterHousingTypes?: boolean;
		/** Turn off where the caller does not save the housing type and landmark. */
		showHousing?: boolean;
		errors?: {
			housing_type?: string;
			residence_landmark?: string;
			address_no?: string;
			village_no?: string;
			subdistrict?: string;
			district?: string;
			province?: string;
			postal_code?: string;
			dorm_name?: string;
			dorm_room?: string;
		};
	} = $props();

	const t = $derived(getTranslation(PUBLIC_BOOKING_FORM_I18N, langState.current));
	const tf = $derived(getTranslation(STAFF_FORM_FIELDS_I18N, langState.current));

	function safeQuery<T>(fn: () => T, fallback: T): T {
		try {
			return fn();
		} catch {
			return fallback;
		}
	}

	const fallbackQueryResult = { data: undefined, isLoading: false, isError: false };

	// Channel (public vs staff) is fixed for the component lifetime — untrack avoids
	// state_referenced_locally when gating whether to subscribe to master-data.
	const shouldLoadMasterHousingTypes = untrack(() => loadMasterHousingTypes);

	const housingTypeQuery = shouldLoadMasterHousingTypes
		? safeQuery(
				() => useMasterData(() => 'housing_type'),
				fallbackQueryResult as unknown as ReturnType<typeof useMasterData>
			)
		: (fallbackQueryResult as unknown as ReturnType<typeof useMasterData>);
	const provincesQuery = safeQuery(
		() => useProvinces(),
		fallbackQueryResult as unknown as ReturnType<typeof useProvinces>
	);
	const districtsQuery = safeQuery(
		() => useDistricts(() => province || null),
		fallbackQueryResult as unknown as ReturnType<typeof useDistricts>
	);
	const subdistrictsQuery = safeQuery(
		() =>
			useSubdistricts(
				() => province || null,
				() => district || null
			),
		fallbackQueryResult as unknown as ReturnType<typeof useSubdistricts>
	);

	function housingLabelForCode(code: string, fallback: string): string {
		switch (code) {
			case 'owned_house':
				return t.housingOwned;
			case 'rented_house':
				return t.housingRented;
			case 'condo':
				return t.housingCondo;
			case 'apartment_dorm':
				return t.housingApartment;
			case 'homeless':
				return t.housingHomeless;
			default:
				return fallback;
		}
	}

	const DEFAULT_HOUSING_TYPES = $derived([
		{ value: 'owned_house', label: t.housingOwned },
		{ value: 'rented_house', label: t.housingRented },
		{ value: 'condo', label: t.housingCondo },
		{ value: 'apartment_dorm', label: t.housingApartment },
		{ value: 'homeless', label: t.housingHomeless }
	]);

	/** CR-112 codes as values; master only overlays labels for matching codes (+ orphan). */
	const housingTypeItems = $derived(
		buildHousingTypeSelectItems({
			defaultItems: DEFAULT_HOUSING_TYPES,
			masterItems: shouldLoadMasterHousingTypes ? (housingTypeQuery.data?.items ?? []) : [],
			currentValue: housing_type,
			labelForCode: housingLabelForCode
		})
	);

	const housingTypeTriggerLabel = $derived(
		housing_type
			? housingTypeLabelForCode(
					housing_type,
					housingTypeItems,
					housingLabelForCode(housing_type, housing_type)
				)
			: t.housingTypePlaceholder
	);
	const provinceItems = $derived(
		(provincesQuery.data ?? []).map((value) => ({ value, label: value }))
	);
	const districtItems = $derived(
		(districtsQuery.data ?? []).map((value) => ({ value, label: value }))
	);
	const subdistrictItems = $derived(
		(subdistrictsQuery.data ?? []).map((entry) => ({
			value: entry.subdistrict,
			label: entry.subdistrict
		}))
	);

	const isHomeless = $derived(housing_type === 'homeless');
	const isApartmentDorm = $derived(housing_type === 'apartment_dorm');
	const isCondo = $derived(housing_type === 'condo');
	const showDorm = $derived(dormFields && isApartmentDorm);

	function dormInput(setter: (value: string) => void) {
		return (e: Event) => setter((e.currentTarget as HTMLInputElement).value);
	}

	const addressNoLabel = $derived(
		isApartmentDorm ? t.addressNoApartmentLabel : isCondo ? t.addressNoCondoLabel : t.addressNoLabel
	);
	const addressNoPlaceholder = $derived(
		isApartmentDorm
			? t.addressNoApartmentPlaceholder
			: isCondo
				? t.addressNoCondoPlaceholder
				: t.addressNoPlaceholder
	);
	const landmarkLabel = $derived(
		showDorm
			? t.landmarkLabelDefault
			: isApartmentDorm
				? t.landmarkLabelApartment
				: isCondo
					? t.landmarkLabelCondo
					: t.landmarkLabelDefault
	);
	const landmarkPlaceholder = $derived(
		isHomeless
			? t.landmarkPlaceholderHomeless
			: showDorm
				? t.landmarkPlaceholderDefault
				: isApartmentDorm
					? t.landmarkPlaceholderApartment
					: isCondo
						? t.landmarkPlaceholderCondo
						: t.landmarkPlaceholderDefault
	);

	const addressRequired = $derived(required && !isHomeless);

	/** The "address incomplete" message is one error for house no. + province + district + subdistrict. */
	const AREA_ERROR_ID = 'address-area-error';
	const areaError = $derived(errors?.address_no ?? '');
	const showAddressNoInput = $derived(!isHomeless && !showDorm);
	const provinceInvalid = $derived(!!errors?.province || (!!areaError && !province));
	const districtInvalid = $derived(!!errors?.district || (!!areaError && !district));
	const subdistrictInvalid = $derived(!!errors?.subdistrict || (!!areaError && !subdistrict));

	/** `aria-describedby` for a field: its own message, or the shared area message while it is empty. */
	function areaDescribedBy(
		own: string | undefined,
		id: string,
		empty: boolean
	): string | undefined {
		if (own) return id;
		return areaError && empty ? AREA_ERROR_ID : undefined;
	}
	const hasLocation = $derived(Boolean(province || district || subdistrict || postal_code));

	let isLocating = $state(false);

	// The housing label can be long; let it wrap so the full text is readable without a hover tooltip.
	const housingTriggerWrapClass =
		'!h-auto min-h-11 whitespace-normal !pb-2.5 sm:!h-auto sm:min-h-9 sm:!pb-1.5';
	const selectTriggerClass =
		"flex !h-11 w-full items-start rounded-md border border-input bg-white px-3 !pt-2.5 text-sm font-medium shadow-xs focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 data-placeholder:text-muted-foreground sm:!h-9 sm:!pt-1.5 dark:bg-input/30 [&_svg]:self-center [&_svg:not([class*='size-'])]:size-4";

	const touchInputClass = 'min-h-11 h-11 sm:h-9 sm:min-h-9';

	// Hide + clear house number when homeless (#249 Q5) — field must not linger in form state.
	$effect(() => {
		if (housing_type === 'homeless' && address_no) {
			address_no = '';
		}
	});

	$effect(() => {
		const sd = subdistrict;
		if (!sd) return;
		const data = subdistrictsQuery.data;
		if (!data) return;
		for (const entry of data) {
			if (entry.subdistrict === sd) {
				postal_code = `${entry.zipcode}`;
				return;
			}
		}
	});

	function selectProvince(value: string) {
		province = value;
		district = '';
		subdistrict = '';
		postal_code = '';
	}

	function selectDistrict(value: string) {
		district = value;
		subdistrict = '';
		postal_code = '';
	}

	function selectSubdistrict(value: string) {
		subdistrict = value;
		const match = (subdistrictsQuery.data ?? []).find((entry) => entry.subdistrict === subdistrict);
		postal_code = match ? `${match.zipcode}` : '';
	}

	function clearLocation() {
		if (disabled) return;
		province = '';
		district = '';
		subdistrict = '';
		postal_code = '';
	}

	async function handleGetCurrentLocation() {
		if (disabled || isLocating) return;
		isLocating = true;
		try {
			const loc = await resolveCurrentThaiLocation();
			if (!loc.province) {
				toast.error(t.locateNoProvince);
				return;
			}

			province = loc.province;
			district = loc.district ?? '';
			subdistrict = loc.subdistrict ?? '';
			if (loc.postal_code) {
				postal_code = loc.postal_code;
			}
			if (loc.road && !village_no) {
				village_no = loc.road;
			}

			const parts = [
				loc.subdistrict ? `${tf.subdistrictPrefix}${loc.subdistrict}` : '',
				loc.district ? `${tf.districtPrefix}${loc.district}` : '',
				loc.province ? `${tf.provincePrefix}${loc.province}` : ''
			]
				.filter(Boolean)
				.join(' ');

			toast.success(t.locateSuccess, {
				description: parts || loc.display_name
			});
		} catch (err: unknown) {
			const reason =
				err && typeof err === 'object' && 'reason' in err
					? (err as { reason?: string }).reason
					: undefined;
			const message = err instanceof Error ? err.message : undefined;
			const msg = reason === 'denied' ? t.locateDenied : message || t.locateFail;
			toast.error(msg);
		} finally {
			isLocating = false;
		}
	}
</script>

<div class="space-y-4">
	{#if showHousing}
		<!-- Housing type + landmark -->
		<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
			<div class="min-w-0 space-y-1.5">
				<Label for="housing-type" class="text-xs font-semibold text-foreground">
					{t.housingTypeLabel}
				</Label>
				<Select.Root
					type="single"
					bind:value={
						() => housing_type ?? '',
						(v) => setHousingTypeFromSelect(v, (next) => (housing_type = next))
					}
					{disabled}
				>
					<Select.Trigger
						id="housing-type"
						class="{selectTriggerClass} {housingTriggerWrapClass}"
						aria-invalid={!!errors?.housing_type}
						aria-describedby={errors?.housing_type ? 'housing-type-error' : undefined}
					>
						<span class="min-w-0 text-left leading-normal">{housingTypeTriggerLabel}</span>
					</Select.Trigger>
					<Select.Content>
						{#each housingTypeItems as opt (opt.value)}
							<Select.Item value={opt.value} label={opt.label} />
						{/each}
					</Select.Content>
				</Select.Root>
				{#if errors?.housing_type}
					<p id="housing-type-error" class="text-2xs text-destructive">{errors.housing_type}</p>
				{/if}
			</div>

			<div class="space-y-1.5">
				<Label for="residence-landmark" class="text-xs font-semibold text-foreground">
					{landmarkLabel}
					{#if isHomeless}<span class="font-normal text-muted-foreground"
							>{t.landmarkRequiredIfNoLocation}</span
						>{/if}
				</Label>
				<Input
					id="residence-landmark"
					bind:value={residence_landmark}
					{disabled}
					placeholder={landmarkPlaceholder}
					aria-invalid={!!errors?.residence_landmark}
					aria-describedby={errors?.residence_landmark ? 'residence-landmark-error' : undefined}
					class={touchInputClass}
				/>
				{#if errors?.residence_landmark}
					<p id="residence-landmark-error" class="text-2xs text-destructive">
						{errors.residence_landmark}
					</p>
				{/if}
			</div>
		</div>
	{/if}

	{#if showDorm}
		<!-- CR-148: dorm residence — address_no is composed from these on save -->
		<div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
			<div class="col-span-2 space-y-1.5">
				<Label for="dorm-name" class="text-xs font-semibold text-foreground">
					{t.dormNameLabel} <span class="text-destructive">*</span>
				</Label>
				<Input
					id="dorm-name"
					value={dorm_name ?? ''}
					oninput={dormInput((v) => (dorm_name = v))}
					{disabled}
					placeholder={t.dormNamePlaceholder}
					aria-invalid={!!errors?.dorm_name}
					aria-describedby={errors?.dorm_name ? 'dorm-name-error' : undefined}
					class={touchInputClass}
				/>
				{#if errors?.dorm_name}
					<p id="dorm-name-error" class="text-2xs text-destructive">{errors.dorm_name}</p>
				{/if}
			</div>
			<div class="space-y-1.5">
				<Label for="dorm-building" class="text-xs font-semibold text-foreground">
					{t.dormBuildingLabel}
				</Label>
				<Input
					id="dorm-building"
					value={dorm_building ?? ''}
					oninput={dormInput((v) => (dorm_building = v))}
					{disabled}
					placeholder={t.dormBuildingPlaceholder}
					class={touchInputClass}
				/>
			</div>
			<div class="space-y-1.5">
				<Label for="dorm-floor" class="text-xs font-semibold text-foreground">
					{t.dormFloorLabel}
				</Label>
				<Input
					id="dorm-floor"
					value={dorm_floor ?? ''}
					oninput={dormInput((v) => (dorm_floor = v))}
					{disabled}
					placeholder={t.dormFloorPlaceholder}
					class={touchInputClass}
				/>
			</div>
			<div class="space-y-1.5">
				<Label for="dorm-room" class="text-xs font-semibold text-foreground">
					{t.dormRoomLabel} <span class="text-destructive">*</span>
				</Label>
				<Input
					id="dorm-room"
					value={dorm_room ?? ''}
					oninput={dormInput((v) => (dorm_room = v))}
					{disabled}
					placeholder={t.dormRoomPlaceholder}
					aria-invalid={!!errors?.dorm_room}
					aria-describedby={errors?.dorm_room ? 'dorm-room-error' : undefined}
					class={touchInputClass}
				/>
				{#if errors?.dorm_room}
					<p id="dorm-room-error" class="text-2xs text-destructive">{errors.dorm_room}</p>
				{/if}
			</div>
		</div>
	{/if}

	<!-- Street / house details — hide address_no when homeless (#249 Q5) or dorm (CR-148) -->
	<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
		{#if showAddressNoInput}
			<div class="space-y-1.5">
				<Label for="address-no" class="text-xs font-semibold text-foreground">
					{addressNoLabel}
					{#if addressRequired}<span class="text-destructive">*</span>{/if}
				</Label>
				<Input
					id="address-no"
					bind:value={address_no}
					{disabled}
					placeholder={addressNoPlaceholder}
					aria-invalid={!!areaError}
					aria-describedby={areaError ? AREA_ERROR_ID : undefined}
					class={touchInputClass}
				/>
				{#if areaError}
					<p id={AREA_ERROR_ID} class="text-2xs text-destructive">{areaError}</p>
				{/if}
			</div>
		{/if}

		<div class="space-y-1.5">
			<Label for="village-no" class="text-xs font-semibold text-foreground">
				{t.villageNoLabel}
			</Label>
			<Input
				id="village-no"
				bind:value={village_no}
				{disabled}
				placeholder={t.villageNoPlaceholder}
				aria-invalid={!!errors?.village_no}
				aria-describedby={errors?.village_no ? 'village-no-error' : undefined}
				class={touchInputClass}
			/>
			{#if errors?.village_no}
				<p id="village-no-error" class="text-2xs text-destructive">{errors.village_no}</p>
			{/if}
		</div>
	</div>

	<!-- Administrative area & Postal Code -->
	<div class="space-y-3 border-t border-border/70 pt-3">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<span class="text-xs font-semibold text-foreground"> {t.areaAndPostalHeading} </span>
			<div class="flex items-center gap-2">
				{#if hasLocation && !disabled}
					<button
						type="button"
						onclick={clearLocation}
						class="inline-flex items-center gap-1 text-2xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
					>
						<MapPinX class="size-3" />
						{t.clearArea}
					</button>
				{/if}
				<Button
					type="button"
					variant="outline"
					size="sm"
					disabled={disabled || isLocating}
					onclick={handleGetCurrentLocation}
					class="h-8 gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-primary hover:bg-primary/10"
				>
					{#if isLocating}
						<Loader2 class="size-3.5 animate-spin" />
						<span>{t.locating}</span>
					{:else}
						<LocateFixed class="size-3.5" />
						<span>{t.useCurrentLocation}</span>
					{/if}
				</Button>
			</div>
		</div>

		{#if areaError && !showAddressNoInput}
			<p id={AREA_ERROR_ID} class="text-2xs text-destructive">{areaError}</p>
		{/if}

		<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
			<!-- Province -->
			<div class="space-y-1.5">
				<Label for="province" class="text-xs font-semibold text-foreground">
					{t.provinceLabel}
					{#if (required && !isHomeless) || hasLocation}<span class="text-destructive">*</span>{/if}
				</Label>
				<SearchSelect
					name="province"
					bind:value={() => province, selectProvince}
					options={provinceItems}
					placeholder={t.provincePlaceholder}
					searchPlaceholder={t.provinceSearch}
					emptyText={provincesQuery.isError ? t.provinceLoadFail : t.provinceEmpty}
					loading={provincesQuery.isLoading}
					{disabled}
					class="!h-11 rounded-md text-sm sm:!h-9 {provinceInvalid ? 'border-destructive' : ''}"
					controlProps={{
						id: 'province',
						'aria-invalid': provinceInvalid,
						'aria-describedby': areaDescribedBy(errors?.province, 'province-error', !province)
					}}
				/>
				{#if errors?.province}
					<p id="province-error" class="text-2xs text-destructive">{errors.province}</p>
				{/if}
			</div>

			<!-- District -->
			<div class="space-y-1.5">
				<Label for="district" class="text-xs font-semibold text-foreground">
					{t.districtLabel}
					{#if (required && !isHomeless) || hasLocation}<span class="text-destructive">*</span>{/if}
				</Label>
				<SearchSelect
					name="district"
					bind:value={() => district, selectDistrict}
					options={districtItems}
					placeholder={!province ? t.districtNeedsProvince : t.districtPlaceholder}
					searchPlaceholder={t.districtSearch}
					emptyText={districtsQuery.isError ? t.districtLoadFail : t.districtEmpty}
					loading={districtsQuery.isLoading}
					disabled={disabled || !province}
					class="!h-11 rounded-md text-sm sm:!h-9 {districtInvalid ? 'border-destructive' : ''}"
					controlProps={{
						id: 'district',
						'aria-invalid': districtInvalid,
						'aria-describedby': areaDescribedBy(errors?.district, 'district-error', !district)
					}}
				/>
				{#if errors?.district}
					<p id="district-error" class="text-2xs text-destructive">{errors.district}</p>
				{/if}
			</div>

			<!-- Subdistrict -->
			<div class="space-y-1.5">
				<Label for="subdistrict" class="text-xs font-semibold text-foreground">
					{t.subdistrictLabel}
					{#if (required && !isHomeless) || hasLocation}<span class="text-destructive">*</span>{/if}
				</Label>
				<SearchSelect
					name="subdistrict"
					bind:value={() => subdistrict, selectSubdistrict}
					options={subdistrictItems}
					placeholder={!district ? t.subdistrictNeedsDistrict : t.subdistrictPlaceholder}
					searchPlaceholder={t.subdistrictSearch}
					emptyText={subdistrictsQuery.isError ? t.subdistrictLoadFail : t.subdistrictEmpty}
					loading={subdistrictsQuery.isLoading}
					disabled={disabled || !district}
					class="!h-11 rounded-md text-sm sm:!h-9 {subdistrictInvalid ? 'border-destructive' : ''}"
					controlProps={{
						id: 'subdistrict',
						'aria-invalid': subdistrictInvalid,
						'aria-describedby': areaDescribedBy(
							errors?.subdistrict,
							'subdistrict-error',
							!subdistrict
						)
					}}
				/>
				{#if errors?.subdistrict}
					<p id="subdistrict-error" class="text-2xs text-destructive">{errors.subdistrict}</p>
				{/if}
			</div>

			<!-- Postal code -->
			<div class="space-y-1.5">
				<Label for="postal_code" class="text-xs font-semibold text-foreground">
					{t.postalCodeLabel}
					{#if (required && !isHomeless) || hasLocation}<span class="text-destructive">*</span>{/if}
				</Label>
				<Input
					id="postal_code"
					bind:value={postal_code}
					disabled
					inputmode="numeric"
					autocomplete="postal-code"
					placeholder={!subdistrict ? t.postalNeedsSubdistrict : t.postalFilling}
					class="{touchInputClass} bg-muted/50 text-sm"
				/>
				{#if errors?.postal_code}
					<p class="text-2xs text-destructive">{errors.postal_code}</p>
				{/if}
			</div>
		</div>
	</div>
</div>
