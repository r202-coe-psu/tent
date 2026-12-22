<script lang="ts">
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import {
		evacueeAssetsEditFormSchema,
		type Household,
		type PetGroup,
		type HouseholdVehicle
	} from '$lib/features/people';
	import { defaults, superForm } from 'sveltekit-superforms';
	import { zod4 } from 'sveltekit-superforms/adapters';
	import PetAssetVehicleFields from '../forms/pet-asset-vehicle-fields.svelte';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { EVACUEE_PROFILE_MODALS_I18N } from '../_constants/evacuee-profile-modals.i18n';
	import { EVACUEE_PROFILE_I18N } from '../_constants/evacuee-profile.i18n';
	import type { TabTone } from '$lib/components/folder-tabs';
	import EvacueeEditModalShell from './evacuee-edit-modal-shell.svelte';

	let {
		show,
		household,
		centered = false,
		title,
		tone = 'sky',
		onClose,
		onSave
	}: {
		show: boolean;
		household: Household;
		/** Household page: centred at every width, with its own title and tab colour. */
		centered?: boolean;
		title?: string;
		tone?: TabTone;
		onClose: () => void;
		onSave: (data: {
			vehicles: HouseholdVehicle[];
			valuables: string;
			pets: PetGroup[];
		}) => Promise<void>;
	} = $props();

	const t = $derived(getTranslation(EVACUEE_PROFILE_MODALS_I18N, langState.current).assets);
	const shellT = $derived(getTranslation(EVACUEE_PROFILE_I18N, langState.current).editShell);

	let vehicles = $state<HouseholdVehicle[]>(
		untrack(() =>
			(household.vehicles ?? []).map((v) => ({
				type: v.type,
				license_plate: v.license_plate ?? ''
			}))
		)
	);
	let valuables = $state(untrack(() => household.assets?.description ?? ''));
	let petsList = $state<PetGroup[]>(
		untrack(() => (household.pets ? JSON.parse(JSON.stringify(household.pets)) : []))
	);
	let saving = $state(false);
	/** Centred window only: a toast would cover its header. */
	let formError = $state('');
	let lastOpenedHouseholdId = $state<string | null>(null);

	const form = superForm(
		defaults(
			untrack(() => ({
				vehicles: vehicles.map((v) => ({
					type: v.type,
					license_plate: v.license_plate || null
				})),
				valuables,
				pets: petsList
			})),
			zod4(evacueeAssetsEditFormSchema)
		),
		{
			SPA: true,
			dataType: 'json',
			validators: zod4(evacueeAssetsEditFormSchema),
			resetForm: false
		}
	);
	const { form: formData, validateForm } = form;

	// Rehydrate once per open, so a background refetch of the household never wipes typed edits.
	$effect(() => {
		if (!show) {
			lastOpenedHouseholdId = null;
			return;
		}
		if (lastOpenedHouseholdId === household._id) return;
		lastOpenedHouseholdId = household._id;
		formError = '';
		vehicles = (household.vehicles ?? []).map((v) => ({
			type: v.type,
			license_plate: v.license_plate ?? ''
		}));
		valuables = household.assets?.description ?? '';
		petsList = household.pets ? JSON.parse(JSON.stringify(household.pets)) : [];
	});

	async function save() {
		if (saving) return;
		$formData = {
			vehicles: vehicles.map((v) => ({
				type: v.type,
				license_plate: v.license_plate ? v.license_plate.trim() || null : null
			})),
			valuables,
			pets: petsList
		};
		const validation = await validateForm({ update: true, focusOnError: true });
		if (!validation.valid) {
			if (centered) formError = t.invalidForm;
			else toast.error(t.invalidForm);
			return;
		}
		saving = true;
		formError = '';
		try {
			await onSave(validation.data);
		} catch (error) {
			if (!centered) throw error;
			formError = error instanceof Error ? error.message : String(error);
		} finally {
			saving = false;
		}
	}
</script>

<EvacueeEditModalShell
	{show}
	title={title ?? t.title}
	description={shellT.desc.assets}
	{tone}
	{centered}
	cancelLabel={t.cancel}
	submitLabel={t.save}
	savingLabel={t.saving}
	titleId="assets-modal-title"
	{saving}
	{onClose}
	onSubmit={save}
>
	<PetAssetVehicleFields bind:vehicles bind:valuables bind:pets={petsList} disabled={saving} />
	{#if formError}
		<p
			class="mt-3 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
			role="alert"
		>
			{formError}
		</p>
	{/if}
</EvacueeEditModalShell>
