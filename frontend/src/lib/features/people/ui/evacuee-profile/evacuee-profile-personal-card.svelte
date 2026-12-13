<script lang="ts">
	import IdCard from '@lucide/svelte/icons/id-card';
	import {
		evacueeAgeYears,
		formatPersonName,
		genderLabel,
		maskNationalId,
		type Evacuee
	} from '$lib/features/people';
	import { getCountryName } from '$lib/utils/country';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { EVACUEE_PROFILE_I18N } from '../_constants/evacuee-profile.i18n';
	import EvacueeProfileCard from './evacuee-profile-card.svelte';
	import { formatCardAddress, formatProfileBirthDate } from './tabs/evacuee-profile-format';

	let {
		evacuee,
		readonly,
		onOpenEdit
	}: { evacuee: Evacuee; readonly: boolean; onOpenEdit: () => void } = $props();

	const t = $derived(getTranslation(EVACUEE_PROFILE_I18N, langState.current).personalCard);

	const ageYears = $derived(evacueeAgeYears(evacuee));
	// Full date of birth when the ID card was scanned, otherwise just the year.
	const birthText = $derived.by(() => {
		const year =
			formatProfileBirthDate(evacuee.card_snapshot?.birth_date, langState.current) ??
			(evacuee.birth_year ? t.beYear(evacuee.birth_year) : null);
		const age = ageYears !== null ? t.ageYears(ageYears) : null;
		if (year && age) return `${year} (${age})`;
		return year ?? age ?? t.unspecified;
	});
	const documentNumber = $derived(
		evacuee.person_id?.cardType === 'anonymous'
			? (evacuee.person_id.number ?? '—')
			: maskNationalId(evacuee.person_id?.number)
	);

	const isNationalId = $derived((evacuee.person_id?.cardType ?? 'national_id') === 'national_id');
	const religionText = $derived.by(() => {
		const label = (evacuee.religion && t.religions[evacuee.religion]) || t.unspecified;
		const other = evacuee.religion === 'other' ? evacuee.religion_other?.trim() : '';
		return other ? `${label} (${other})` : label;
	});
	const cardAddress = $derived(formatCardAddress(evacuee.card_snapshot));

	// Design order (.vlist): the document-type row only appears for non-national-ID documents.
	const rows = $derived([
		{ label: t.fullName, value: formatPersonName(evacuee), tabular: false },
		{ label: t.nickname, value: evacuee.nickname || t.unspecified, tabular: false },
		{ label: t.gender, value: genderLabel(evacuee.gender, langState.current), tabular: false },
		{ label: t.birthDate, value: birthText, tabular: true },
		...(isNationalId
			? []
			: [
					{
						label: t.idDocument,
						value: t.documents[evacuee.person_id?.cardType ?? 'national_id'] ?? t.documents.other,
						tabular: false
					}
				]),
		{
			label: isNationalId ? t.nationalIdNumber : t.documentNumber,
			value: documentNumber,
			tabular: true
		},
		{
			label: t.nationality,
			value: getCountryName(evacuee.country, langState.current),
			tabular: false
		},
		{
			label: t.religion,
			value: religionText,
			tabular: false
		},
		{ label: t.phone, value: evacuee.phone || t.noPhone, tabular: true },
		{ label: t.cardAddress, value: cardAddress ?? t.unspecified, tabular: false }
	]);
</script>

<EvacueeProfileCard
	title={t.title}
	icon={IdCard}
	tab="general"
	editAria={readonly ? undefined : t.editAria}
	{onOpenEdit}
>
	<!-- Design .vlist: label column + value, rows divided by 1px #E2E8F0 -->
	<div class="flex flex-col">
		{#each rows as row, index (row.label)}
			<div
				class="grid grid-cols-[180px_minmax(0,1fr)] items-baseline gap-4 py-2.5 max-[640px]:grid-cols-[120px_minmax(0,1fr)] {index ===
				0
					? 'pt-0'
					: 'border-t border-[#E2E8F0]'}"
			>
				<span class="block text-[13px] font-medium text-[#64748B]">{row.label}</span>
				<span
					class="block min-w-0 text-base font-semibold break-words text-[#0F172A] {row.tabular
						? 'tabular-nums'
						: ''}">{row.value}</span
				>
			</div>
		{/each}
	</div>
</EvacueeProfileCard>
