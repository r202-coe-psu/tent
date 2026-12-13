<script lang="ts">
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { isThaiMobilePhone, normalizeThaiPhone } from '$lib/db/model';
	import { evacueeEmergencyEditFormSchema, type Evacuee } from '$lib/features/people';
	import { defaults, superForm } from 'sveltekit-superforms';
	import { zod4 } from 'sveltekit-superforms/adapters';
	import EmergencyContactFields from '../forms/emergency-contact-fields.svelte';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { EVACUEE_PROFILE_MODALS_I18N } from '../_constants/evacuee-profile-modals.i18n';
	import { EVACUEE_PROFILE_I18N } from '../_constants/evacuee-profile.i18n';
	import EvacueeEditModalShell from './evacuee-edit-modal-shell.svelte';

	export type EvacueeEmergencyEditData = {
		emergencyContact:
			| {
					name: string;
					phone: string;
					relation: string;
			  }
			| undefined;
	};

	let {
		show,
		evacuee,
		onClose,
		onSave
	}: {
		show: boolean;
		evacuee: Evacuee;
		onClose: () => void;
		onSave: (data: EvacueeEmergencyEditData) => Promise<void>;
	} = $props();

	const t = $derived(getTranslation(EVACUEE_PROFILE_MODALS_I18N, langState.current).emergency);
	const shellT = $derived(getTranslation(EVACUEE_PROFILE_I18N, langState.current).editShell);

	const initial = untrack(() => ({
		name: evacuee.emergency_contact?.name ?? '',
		phone: evacuee.emergency_contact?.phone ?? '',
		relation: evacuee.emergency_contact?.relation ?? ''
	}));

	let name = $state(initial.name);
	let phone = $state(initial.phone);
	let relation = $state(initial.relation);
	let saving = $state(false);
	let lastOpenedEvacueeId = $state<string | null>(null);
	const hasContact = $derived(Boolean(name.trim() || phone.trim() || relation.trim()));
	const form = superForm(defaults(initial, zod4(evacueeEmergencyEditFormSchema)), {
		SPA: true,
		validators: zod4(evacueeEmergencyEditFormSchema),
		resetForm: false
	});
	const { form: formData, validateForm, errors } = form;

	$effect(() => {
		if (!show) {
			lastOpenedEvacueeId = null;
			return;
		}
		if (lastOpenedEvacueeId === evacuee._id) return;

		name = evacuee.emergency_contact?.name ?? '';
		phone = evacuee.emergency_contact?.phone ?? '';
		relation = evacuee.emergency_contact?.relation ?? '';
		$formData = { name, phone, relation };
		lastOpenedEvacueeId = evacuee._id;
	});

	async function save() {
		if (saving) return;
		$formData = { name, phone, relation };
		const validation = await validateForm({ update: true, focusOnError: true });
		if (!validation.valid) {
			toast.error(t.invalidForm);
			return;
		}
		const contactProvided = Boolean(
			validation.data.name || validation.data.phone || validation.data.relation
		);
		if (contactProvided && (!name.trim() || !isThaiMobilePhone(phone) || !relation.trim())) {
			toast.error(t.incompleteContact);
			return;
		}

		saving = true;
		try {
			await onSave({
				emergencyContact: contactProvided
					? {
							name: validation.data.name,
							phone: normalizeThaiPhone(validation.data.phone),
							relation: validation.data.relation
						}
					: undefined
			});
		} finally {
			saving = false;
		}
	}
</script>

<EvacueeEditModalShell
	{show}
	title={t.title}
	description={shellT.desc.emergency}
	tone="amber"
	cancelLabel={t.cancel}
	submitLabel={t.save}
	savingLabel={t.saving}
	titleId="emergency-modal-title"
	{saving}
	{onClose}
	onSubmit={save}
>
	<EmergencyContactFields
		bind:name
		bind:phone
		bind:relation
		required={hasContact}
		errors={{
			name: $errors.name?.[0],
			phone: $errors.phone?.[0],
			relation: $errors.relation?.[0]
		}}
	/>
</EvacueeEditModalShell>
