<script lang="ts">
	import Bike from '@lucide/svelte/icons/bike';
	import Car from '@lucide/svelte/icons/car';
	import Package from '@lucide/svelte/icons/package';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { Textarea } from '$lib/components/ui/textarea/index.js';
	import * as Select from '$lib/components/ui/select/index.js';
	import { langState } from '$lib/states/i18n.svelte';
	import { getTranslation } from '$lib/utils/i18n';
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { PUBLIC_BOOKING_FORM_I18N, REGISTRATION_WIZARD_I18N } from '$lib/constants/i18n';
	import type { UnifiedHouseholdInput } from '../../domain/unified-registration';
	import UnifiedRegistrationSection from './unified-registration-section.svelte';

	/** Zod input vehicles allow omitted `license_plate` (defaulted on parse). */
	type FormVehicle = NonNullable<UnifiedHouseholdInput['vehicles']>[number];

	let {
		vehicles = $bindable<FormVehicle[]>(),
		assetDescription = $bindable<string>(),
		pending = false,
		variant = 'section',
		onDirty
	}: {
		vehicles: FormVehicle[];
		assetDescription: string;
		pending?: boolean;
		variant?: 'section' | 'wizard';
		onDirty?: () => void;
	} = $props();

	const t = $derived(getTranslation(PUBLIC_BOOKING_FORM_I18N, langState.current));
	const tw = $derived(getTranslation(REGISTRATION_WIZARD_I18N, langState.current));
	const hasEntries = $derived(vehicles.length > 0 || assetDescription.trim() !== '');
	let answer = $state<'no' | 'yes' | null>(
		untrack(() => (vehicles.length > 0 || assetDescription.trim() !== '' ? 'yes' : null))
	);
	const showEntries = $derived(answer === 'yes' || hasEntries);

	function addVehicle(type: FormVehicle['type'] = 'car') {
		if (pending) return;
		vehicles = [...vehicles, { type, license_plate: '' }];
		answer = 'yes';
		onDirty?.();
	}

	function chooseAnswer(value: 'no' | 'yes') {
		if (pending) return;
		if (value === 'no' && hasEntries) {
			toast.info(tw.vehiclesClearFirst);
			return;
		}
		answer = value;
	}

	function setVehicleType(vehicle: FormVehicle, value: string) {
		if (value !== 'car' && value !== 'motorcycle' && value !== 'other') return;
		vehicle.type = value;
		vehicles = [...vehicles];
		onDirty?.();
	}

	function setPlate(vehicle: FormVehicle, value: string) {
		vehicle.license_plate = value;
		vehicles = [...vehicles];
		onDirty?.();
	}

	function vehicleTypeText(type: FormVehicle['type']): string {
		if (type === 'car') return t.vehicleTypeCar;
		if (type === 'motorcycle') return t.vehicleTypeMotorcycle;
		return t.vehicleTypeOther;
	}

	function removeVehicle(index: number) {
		if (pending) return;
		vehicles = vehicles.filter((_, i) => i !== index);
		onDirty?.();
	}
</script>

{#if variant === 'wizard'}
	<div id="unified-vehicles" class="space-y-4">
		<div>
			<h2 class="text-xl font-bold text-slate-900 sm:text-2xl">{tw.vehiclesTitle}</h2>
			<p class="mt-1 text-base text-slate-600">{tw.vehiclesDesc}</p>
		</div>
		<div class="grid grid-cols-2 gap-3" role="radiogroup" aria-label={tw.vehiclesTitle}>
			{#each [{ value: 'no', label: tw.vehiclesNo }, { value: 'yes', label: tw.vehiclesYes }] as const as option (option.value)}
				{@const selected = option.value === 'yes' ? showEntries : answer === 'no'}
				<button
					type="button"
					role="radio"
					aria-checked={selected}
					disabled={pending}
					onclick={() => chooseAnswer(option.value)}
					class="flex min-h-12 items-center gap-3 rounded-xl border px-4 text-left text-base font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 focus-visible:outline-none {selected
						? 'border-domain-registration-strong bg-domain-registration-subtle text-domain-registration-text'
						: 'border-slate-200/80 bg-white text-slate-700 hover:border-domain-registration-border'}"
				>
					<span
						class="flex size-5 shrink-0 items-center justify-center rounded-full border-2 {selected
							? 'border-domain-registration-strong'
							: 'border-slate-300'}"
						aria-hidden="true"
					>
						{#if selected}
							<span class="size-2.5 rounded-full bg-domain-registration-strong"></span>
						{/if}
					</span>
					{option.label}
				</button>
			{/each}
		</div>
		{#if showEntries}
			{#each vehicles as vehicle, index (index)}
				<div
					class="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200/80 bg-white p-4 shadow-2xs"
					data-testid="wizard-vehicle-row"
				>
					<span
						class="flex size-11 shrink-0 items-center justify-center text-domain-registration"
						aria-hidden="true"
					>
						{#if vehicle.type === 'car'}
							<Car class="size-5" />
						{:else if vehicle.type === 'motorcycle'}
							<Bike class="size-5" />
						{:else}
							<Package class="size-5" />
						{/if}
					</span>
					<div class="min-w-40 flex-1 space-y-1.5">
						<Label id="wizard-vehicle-type-{index}" class="text-sm font-semibold text-slate-700">
							{t.vehicleTypeLabel}
						</Label>
						<Select.Root
							type="single"
							value={vehicle.type}
							onValueChange={(value) => setVehicleType(vehicle, value)}
							disabled={pending}
						>
							<Select.Trigger
								class="!h-12 w-full rounded-lg text-base"
								aria-labelledby="wizard-vehicle-type-{index}"
							>
								{vehicleTypeText(vehicle.type)}
							</Select.Trigger>
							<Select.Content>
								<Select.Item value="car" label={t.vehicleTypeCar} />
								<Select.Item value="motorcycle" label={t.vehicleTypeMotorcycle} />
								<Select.Item value="other" label={t.vehicleTypeOther} />
							</Select.Content>
						</Select.Root>
					</div>
					<div class="min-w-40 flex-1 space-y-1.5">
						<Label for="wizard-vehicle-plate-{index}" class="text-sm font-semibold text-slate-700">
							{t.licensePlateLabel}
						</Label>
						<Input
							id="wizard-vehicle-plate-{index}"
							class="h-12 text-base"
							placeholder={t.licensePlatePlaceholder}
							value={vehicle.license_plate ?? ''}
							disabled={pending}
							oninput={(e) => setPlate(vehicle, (e.currentTarget as HTMLInputElement).value)}
						/>
					</div>
					<Button
						type="button"
						variant="ghost"
						disabled={pending}
						onclick={() => removeVehicle(index)}
						class="min-h-11 text-red-700 hover:bg-red-50 hover:text-red-800"
					>
						<Trash2 class="size-4" aria-hidden="true" />
						{tw.removeVehicle}
					</Button>
				</div>
			{/each}
			<div class="flex flex-wrap gap-2">
				{#each [{ type: 'car', label: tw.addCar }, { type: 'motorcycle', label: tw.addMotorcycle }, { type: 'other', label: tw.addOtherVehicle }] as const as option (option.type)}
					<Button
						type="button"
						variant="outline"
						disabled={pending}
						onclick={() => addVehicle(option.type)}
						class="min-h-11 gap-1.5 rounded-xl text-sm font-semibold"
					>
						<Plus class="size-4" aria-hidden="true" />
						{option.label}
					</Button>
				{/each}
			</div>
			<div class="space-y-1.5">
				<Label for="family-assets" class="text-sm font-semibold text-slate-700">
					{t.assetsLabel}
				</Label>
				<Textarea
					id="family-assets"
					bind:value={assetDescription}
					disabled={pending}
					rows={3}
					placeholder={t.assetsPlaceholder}
					class="min-h-24 text-base"
					oninput={() => onDirty?.()}
				/>
			</div>
		{/if}
	</div>
{:else}
	<UnifiedRegistrationSection
		id="unified-vehicles"
		title={t.sectionVehicles}
		description={t.sectionVehiclesDesc}
		badge={vehicles.length > 0
			? `${vehicles.length}${t.vehicleCountUnit ? ` ${t.vehicleCountUnit}` : ''}`
			: null}
		icon={Package}
		tone="violet"
	>
		{#snippet actions()}
			<Button
				type="button"
				variant="outline"
				size="sm"
				disabled={pending}
				onclick={() => addVehicle()}
				class="h-8 gap-1 text-xs"
			>
				<Plus class="size-3.5" />
				{t.addVehicle}
			</Button>
		{/snippet}

		{#if vehicles.length === 0}
			<p class="text-xs text-muted-foreground">{t.vehicleEmpty}</p>
		{:else}
			<div class="space-y-2">
				{#each vehicles as vehicle, index (index)}
					<div
						class="flex flex-wrap items-end gap-2 rounded-lg border border-border/60 bg-slate-50/50 p-2.5"
					>
						<div class="w-full space-y-1 sm:w-[140px] sm:shrink-0">
							<Label class="text-2xs text-muted-foreground">{t.vehicleTypeLabel}</Label>
							<Select.Root
								type="single"
								value={vehicle.type}
								onValueChange={(val) => {
									if (val === 'car' || val === 'motorcycle' || val === 'other') {
										vehicle.type = val;
										vehicles = [...vehicles];
										onDirty?.();
									}
								}}
								disabled={pending}
							>
								<Select.Trigger class="!h-8 w-full rounded-md text-xs">
									{vehicle.type === 'car'
										? t.vehicleTypeCar
										: vehicle.type === 'motorcycle'
											? t.vehicleTypeMotorcycle
											: t.vehicleTypeOther}
								</Select.Trigger>
								<Select.Content>
									<Select.Item value="car" label={t.vehicleTypeCar} />
									<Select.Item value="motorcycle" label={t.vehicleTypeMotorcycle} />
									<Select.Item value="other" label={t.vehicleTypeOther} />
								</Select.Content>
							</Select.Root>
						</div>
						<div class="min-w-[140px] flex-1 space-y-1">
							<Label class="text-2xs text-muted-foreground">{t.licensePlateLabel}</Label>
							<Input
								class="h-8"
								value={vehicle.license_plate ?? ''}
								disabled={pending}
								oninput={(e) => {
									vehicle.license_plate = (e.currentTarget as HTMLInputElement).value;
									vehicles = [...vehicles];
									onDirty?.();
								}}
							/>
						</div>
						<Button
							type="button"
							variant="ghost"
							size="sm"
							disabled={pending}
							onclick={() => removeVehicle(index)}
							class="h-8 text-xs text-destructive hover:text-destructive"
						>
							<Trash2 class="mr-1 size-3.5" />
							{t.removeBtn}
						</Button>
					</div>
				{/each}
			</div>
		{/if}

		<div class="space-y-1.5 border-t border-border/60 pt-4">
			<Label for="family-assets" class="text-xs font-semibold text-foreground">
				{t.assetsLabel}
			</Label>
			<Textarea
				id="family-assets"
				bind:value={assetDescription}
				disabled={pending}
				rows={2}
				placeholder={t.assetsPlaceholder}
				class="min-h-16 text-sm"
			/>
		</div>
	</UnifiedRegistrationSection>
{/if}
