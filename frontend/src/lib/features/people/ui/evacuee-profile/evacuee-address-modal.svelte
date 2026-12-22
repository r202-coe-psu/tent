<script lang="ts">
	import { untrack } from 'svelte';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { evacueeAddressEditFormSchema, type Household } from '$lib/features/people';
	import { defaults, superForm } from 'sveltekit-superforms';
	import { zod4 } from 'sveltekit-superforms/adapters';
	import HouseholdAddressFields from '../forms/household-address-fields.svelte';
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
		tone = 'teal',
		onClose,
		onSave
	}: {
		show: boolean;
		household: Household;
		/** Household page: centred at every width, address fields only, its own title and tab colour. */
		centered?: boolean;
		title?: string;
		tone?: TabTone;
		onClose: () => void;
		onSave: (data: {
			addressNo: string;
			villageNo: string;
			subdistrict: string;
			district: string;
			province: string;
			postalCode: string;
			municipalityZone: string;
			community: string;
		}) => Promise<void>;
	} = $props();

	const t = $derived(getTranslation(EVACUEE_PROFILE_MODALS_I18N, langState.current).address);
	const shellT = $derived(getTranslation(EVACUEE_PROFILE_I18N, langState.current).editShell);

	let addressNo = $state(untrack(() => household.address_no ?? ''));
	let villageNo = $state(untrack(() => household.village_no ?? ''));
	let subdistrict = $state(untrack(() => household.subdistrict ?? ''));
	let district = $state(untrack(() => household.district ?? ''));
	let province = $state(untrack(() => household.province ?? ''));
	let postalCode = $state(untrack(() => household.postal_code ?? ''));
	let municipalityZone = $state(untrack(() => household.municipality_zone ?? ''));
	let community = $state(untrack(() => household.community ?? ''));
	let formError = $state('');
	let saving = $state(false);
	let lastOpenedHouseholdId = $state<string | null>(null);

	const form = superForm(
		defaults(
			untrack(() => ({
				addressNo,
				villageNo,
				province,
				district,
				subdistrict,
				postalCode,
				municipalityZone,
				community
			})),
			zod4(evacueeAddressEditFormSchema)
		),
		{
			SPA: true,
			validators: zod4(evacueeAddressEditFormSchema),
			resetForm: false,
			onSubmit: () => {
				$formData = {
					addressNo,
					villageNo,
					province,
					district,
					subdistrict,
					postalCode,
					municipalityZone,
					community
				};
			},
			onUpdate: async ({ form: validated }) => {
				if (!validated.valid || saving) return;
				saving = true;
				formError = '';
				try {
					await onSave({ ...validated.data });
				} catch (error) {
					formError = error instanceof Error ? error.message : t.saveFailed;
				} finally {
					saving = false;
				}
			}
		}
	);
	const { form: formData, errors } = form;

	// Rehydrate when the modal opens or the parent switches to another household, but not on a
	// background refetch of the same household (that would wipe what the user is typing).
	$effect(() => {
		if (!show) {
			lastOpenedHouseholdId = null;
			return;
		}
		if (lastOpenedHouseholdId === household._id) return;
		lastOpenedHouseholdId = household._id;
		addressNo = household.address_no ?? '';
		villageNo = household.village_no ?? '';
		subdistrict = household.subdistrict ?? '';
		district = household.district ?? '';
		province = household.province ?? '';
		postalCode = household.postal_code ?? '';
		municipalityZone = household.municipality_zone ?? '';
		community = household.community ?? '';
		formError = '';
	});
</script>

<form method="POST" use:form.enhance class="contents">
	<EvacueeEditModalShell
		{show}
		title={title ?? t.title}
		description={shellT.desc.address}
		{tone}
		{centered}
		cancelLabel={t.cancel}
		submitLabel={t.save}
		savingLabel={t.saving}
		titleId="address-modal-title"
		{saving}
		{onClose}
		submitType="submit"
	>
		<div class={['grid grid-cols-1 gap-3 sm:grid-cols-2', centered && 'mb-3']}>
			<div class="space-y-1.5">
				<Label for="municipality-zone" class="text-xs font-semibold text-foreground">
					{t.municipalityZone}
				</Label>
				<Input
					id="municipality-zone"
					bind:value={municipalityZone}
					disabled={saving}
					placeholder={t.municipalityZonePlaceholder}
					class="h-9"
				/>
				{#if $errors.municipalityZone?.[0]}
					<p class="text-2xs text-destructive">{$errors.municipalityZone[0]}</p>
				{/if}
			</div>
			<div class="space-y-1.5">
				<Label for="community" class="text-xs font-semibold text-foreground">{t.community}</Label>
				<Input
					id="community"
					bind:value={community}
					disabled={saving}
					placeholder={t.communityPlaceholder}
					class="h-9"
				/>
				{#if $errors.community?.[0]}
					<p class="text-2xs text-destructive">{$errors.community[0]}</p>
				{/if}
			</div>
		</div>

		<HouseholdAddressFields
			showHousing={!centered}
			bind:address_no={addressNo}
			bind:village_no={villageNo}
			bind:province
			bind:district
			bind:subdistrict
			bind:postal_code={postalCode}
			disabled={saving}
			errors={{
				address_no: $errors.addressNo?.[0],
				village_no: $errors.villageNo?.[0],
				province: $errors.province?.[0],
				district: $errors.district?.[0],
				subdistrict: $errors.subdistrict?.[0],
				postal_code: $errors.postalCode?.[0]
			}}
		/>

		{#if formError}
			<p
				class="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
				role="alert"
			>
				{formError}
			</p>
		{/if}
	</EvacueeEditModalShell>
</form>
