<script lang="ts">
	import { untrack } from 'svelte';
	import type { Evacuee, Screening } from '$lib/features/people';
	import ZoneSelectionFields from '../forms/zone-selection-fields.svelte';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { EVACUEE_PROFILE_MODALS_I18N } from '../_constants/evacuee-profile-modals.i18n';
	import { EVACUEE_PROFILE_I18N } from '../_constants/evacuee-profile.i18n';
	import EvacueeEditModalShell from './evacuee-edit-modal-shell.svelte';

	interface Zone {
		code: string;
		name?: string;
		type?: string;
	}

	let {
		show,
		evacuee,
		screening = null,
		shelterZones,
		onClose,
		onUpdateZone
	}: {
		show: boolean;
		evacuee: Evacuee;
		screening?: Screening | null;
		shelterZones: Zone[];
		onClose: () => void;
		onUpdateZone: (zoneCode: string) => Promise<void>;
	} = $props();

	const t = $derived(getTranslation(EVACUEE_PROFILE_MODALS_I18N, langState.current).zone);
	const shellT = $derived(getTranslation(EVACUEE_PROFILE_I18N, langState.current).editShell);

	let selectedZone = $state(untrack(() => evacuee.current_stay.zone ?? ''));
	let saving = $state(false);

	$effect(() => {
		if (show) {
			selectedZone = untrack(() => evacuee.current_stay.zone ?? '');
			saving = false;
		}
	});

	const confirmDisabled = $derived(
		saving || !selectedZone || selectedZone === (evacuee.current_stay.zone ?? '')
	);

	function handleSelectZone(zoneCode: string) {
		if (saving) return;
		selectedZone = zoneCode;
	}

	async function handleConfirm() {
		if (confirmDisabled) return;
		saving = true;
		try {
			await onUpdateZone(selectedZone);
		} finally {
			saving = false;
		}
	}
</script>

<EvacueeEditModalShell
	{show}
	title={t.title}
	description={shellT.desc.zone}
	tone="sky"
	cancelLabel={t.cancel}
	submitLabel={t.confirm}
	savingLabel={t.saving}
	titleId="zone-modal-title"
	{saving}
	{onClose}
	onSubmit={handleConfirm}
	submitDisabled={confirmDisabled}
>
	<ZoneSelectionFields
		bind:selected_zone={selectedZone}
		shelter_zones={shelterZones}
		{evacuee}
		ewar_symptoms={screening?.symptoms}
		disabled={saving}
		onSelectZone={handleSelectZone}
	/>
</EvacueeEditModalShell>
