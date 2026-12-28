<script lang="ts">
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { isThaiMobilePhone, normalizeThaiPhone } from '$lib/db/model';
	import {
		evacueePersonalEditFormSchema,
		type CardType,
		type Evacuee,
		type Gender,
		type Religion
	} from '$lib/features/people';
	import { defaults, superForm } from 'sveltekit-superforms';
	import { zod4 } from 'sveltekit-superforms/adapters';
	import PersonalInfoFields from '../forms/personal-info-fields.svelte';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { EVACUEE_PROFILE_MODALS_I18N } from '../_constants/evacuee-profile-modals.i18n';
	import EvacueeEditModalShell from './evacuee-edit-modal-shell.svelte';

	export type EvacueePersonalEditData = {
		firstName: string;
		lastName: string;
		nickname: string;
		birthYear: number | undefined;
		age: number | undefined;
		gender: Gender | null;
		phone: string | null;
		cardType: CardType;
		cardNumber: string;
		country: string;
		religion: Religion;
		religionOther: string;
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
		onSave: (data: EvacueePersonalEditData) => Promise<void>;
	} = $props();

	const t = $derived(getTranslation(EVACUEE_PROFILE_MODALS_I18N, langState.current).personal);

	const currentYearBE = new Date().getFullYear() + 543;
	const initial = untrack(() => ({
		firstName: evacuee.first_name,
		lastName: evacuee.last_name,
		nickname: evacuee.nickname ?? '',
		birthYear: evacuee.birth_year?.toString() ?? '',
		age:
			evacuee.age?.toString() ??
			(evacuee.birth_year ? String(Math.max(0, currentYearBE - evacuee.birth_year)) : ''),
		gender: evacuee.gender ?? null,
		phone: evacuee.phone ?? '',
		noPhone: !evacuee.phone,
		cardType: evacuee.person_id?.cardType ?? 'national_id',
		cardNumber: evacuee.person_id?.number ?? '',
		originalCardNumber: evacuee.person_id?.number ?? '',
		country: evacuee.country || 'THAILAND',
		religion: evacuee.religion ?? 'unknown',
		religionOther: evacuee.religion_other ?? ''
	}));

	let firstName = $state(initial.firstName);
	let lastName = $state(initial.lastName);
	let nickname = $state(initial.nickname);
	let birthYear = $state(initial.birthYear);
	let age = $state(initial.age);
	let gender = $state<Gender | null>(initial.gender);
	let phone = $state(initial.phone);
	let noPhone = $state(initial.noPhone);
	let personId = $state<{ cardType?: CardType; number?: string }>({
		cardType: initial.cardType,
		number: initial.cardNumber
	});
	let country = $state(initial.country);
	let religion = $state<Religion>(initial.religion);
	let religionOther = $state<string | null | undefined>(initial.religionOther);
	let saving = $state(false);
	let lastOpenedEvacueeId = $state<string | null>(null);

	const form = superForm(defaults(initial, zod4(evacueePersonalEditFormSchema)), {
		SPA: true,
		validators: zod4(evacueePersonalEditFormSchema),
		resetForm: false
	});
	const { form: formData, validateForm, errors } = form;

	// Rehydrate from the latest query result each time this modal opens.
	$effect(() => {
		if (!show) {
			lastOpenedEvacueeId = null;
			return;
		}
		if (lastOpenedEvacueeId === evacuee._id) return;

		const next = {
			firstName: evacuee.first_name,
			lastName: evacuee.last_name,
			nickname: evacuee.nickname ?? '',
			birthYear: evacuee.birth_year?.toString() ?? '',
			age:
				evacuee.age?.toString() ??
				(evacuee.birth_year ? String(Math.max(0, currentYearBE - evacuee.birth_year)) : ''),
			gender: evacuee.gender ?? null,
			phone: evacuee.phone ?? '',
			noPhone: !evacuee.phone,
			cardType: evacuee.person_id?.cardType ?? 'national_id',
			cardNumber: evacuee.person_id?.number ?? '',
			originalCardNumber: evacuee.person_id?.number ?? '',
			country: evacuee.country || 'THAILAND',
			religion: evacuee.religion ?? 'unknown',
			religionOther: evacuee.religion_other ?? ''
		};
		firstName = next.firstName;
		lastName = next.lastName;
		nickname = next.nickname;
		birthYear = next.birthYear;
		age = next.age;
		gender = next.gender;
		phone = next.phone;
		noPhone = next.noPhone;
		personId = {
			cardType: next.cardType,
			number: next.cardNumber
		};
		country = next.country;
		religion = next.religion;
		religionOther = next.religionOther;
		$formData = next;
		lastOpenedEvacueeId = evacuee._id;
	});

	function digits(value: string): string {
		return value.replace(/\D/g, '');
	}

	async function save() {
		if (saving) return;
		const cardType = personId.cardType ?? 'national_id';
		const cardNumber = personId.number ?? '';
		$formData = {
			firstName,
			lastName,
			nickname,
			birthYear: String(birthYear ?? ''),
			age: String(age ?? ''),
			gender,
			phone,
			noPhone,
			cardType,
			cardNumber,
			originalCardNumber: evacuee.person_id?.number ?? '',
			country,
			religion,
			religionOther: religionOther ?? ''
		};
		const validation = await validateForm({ update: true, focusOnError: true });
		if (!validation.valid) {
			toast.error(t.invalidForm);
			return;
		}

		if (!noPhone && !isThaiMobilePhone(phone)) {
			toast.error(t.invalidPhone);
			return;
		}
		if (cardType === 'national_id' && cardNumber && digits(cardNumber).length !== 13) {
			toast.error(t.invalidNationalId);
			return;
		}

		const ageStr = String(age ?? '').trim();
		const birthYearStr = String(birthYear ?? '').trim();
		const parsedAge = ageStr !== '' ? Number.parseInt(ageStr, 10) : undefined;
		const parsedBirthYear = birthYearStr !== '' ? Number.parseInt(birthYearStr, 10) : undefined;
		if (
			parsedAge !== undefined &&
			(!Number.isFinite(parsedAge) || parsedAge < 0 || parsedAge > 150)
		) {
			toast.error(t.invalidAge);
			return;
		}
		// Birth-year range and age ↔ birth-year (±1) are enforced by evacueePersonalEditFormSchema (CR-148)

		saving = true;
		try {
			await onSave({
				firstName: validation.data.firstName,
				lastName: validation.data.lastName,
				nickname: validation.data.nickname,
				birthYear: parsedBirthYear,
				age: parsedAge,
				gender: validation.data.gender,
				phone: validation.data.noPhone ? null : normalizeThaiPhone(validation.data.phone),
				cardType: validation.data.cardType,
				cardNumber:
					validation.data.cardType === 'national_id'
						? digits(validation.data.cardNumber)
						: validation.data.cardNumber,
				country: validation.data.country,
				religion: validation.data.religion,
				religionOther: validation.data.religionOther
			});
		} finally {
			saving = false;
		}
	}
</script>

<EvacueeEditModalShell
	{show}
	title={t.title}
	description={`${evacuee.first_name} ${evacuee.last_name}`}
	tone="sky"
	cancelLabel={t.cancel}
	submitLabel={t.save}
	savingLabel={t.saving}
	titleId="personal-modal-title"
	{saving}
	{onClose}
	onSubmit={save}
>
	<PersonalInfoFields
		variant="profile"
		bind:first_name={firstName}
		bind:last_name={lastName}
		bind:nickname
		bind:person_id={personId}
		bind:birth_year={birthYear}
		bind:age
		bind:gender
		bind:country
		bind:religion
		bind:religion_other={religionOther}
		bind:phone
		bind:no_phone={noPhone}
		disabled={saving}
		errors={{
			firstName: $errors.firstName?.[0],
			lastName: $errors.lastName?.[0],
			nickname: $errors.nickname?.[0],
			gender: $errors.gender?.[0],
			cardNumber: $errors.cardNumber?.[0],
			birthYear: $errors.birthYear?.[0],
			age: $errors.age?.[0],
			country: $errors.country?.[0],
			phone: $errors.phone?.[0],
			religion_other: $errors.religionOther?.[0]
		}}
	/>
</EvacueeEditModalShell>
