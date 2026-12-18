<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import PencilLine from '@lucide/svelte/icons/pencil-line';
	import { langState } from '$lib/states/i18n.svelte';
	import { getTranslation } from '$lib/utils/i18n';
	import { PUBLIC_BOOKING_FORM_I18N, REGISTRATION_WIZARD_I18N } from '$lib/constants/i18n';
	import { evacueeAgeYears, formatPersonName } from '../../domain/people';
	import type { UnifiedMemberWithMeta } from '../../domain/unified-registration';

	let {
		members,
		numberOffset = 0,
		flagged,
		incomplete = new Set<number>(),
		editingIndex = null,
		isJoining = false,
		disabled = false,
		compact = false,
		onedit
	}: {
		members: UnifiedMemberWithMeta[];
		numberOffset?: number;
		flagged: ReadonlySet<number>;
		incomplete?: ReadonlySet<number>;
		editingIndex?: number | null;
		isJoining?: boolean;
		disabled?: boolean;
		compact?: boolean;
		onedit: (index: number) => void;
	} = $props();

	const t = $derived(getTranslation(REGISTRATION_WIZARD_I18N, langState.current));
	const tf = $derived(getTranslation(PUBLIC_BOOKING_FORM_I18N, langState.current));

	const vulnerableLabels = $derived<Record<string, string>>({
		bedridden: tf.vgBedridden,
		dialysis: tf.vgDialysis,
		wheelchair: tf.vgWheelchair,
		psychiatric: tf.vgPsychiatric,
		elderly_dependent: tf.vgElderlyDependent,
		infant: tf.vgInfant,
		young_child: tf.vgYoungChild,
		pregnant: tf.vgPregnant,
		vision_impaired: tf.vgVisionImpaired,
		hearing_impaired: tf.vgHearingImpaired,
		disability_other: tf.vgDisabilityOther,
		chronic_illness: tf.vgChronicIllness
	});

	function rowName(member: UnifiedMemberWithMeta, index: number): string {
		return (
			formatPersonName({ first_name: member.first_name ?? '', last_name: member.last_name }) ||
			t.memberNumber(numberOffset + index + 1)
		);
	}

	function rowSummary(member: UnifiedMemberWithMeta, index: number): string {
		const parts: string[] = [];
		if (index === 0 && !isJoining) parts.push(t.primaryContact);
		if (member.gender === 'male') parts.push(tf.genderMale);
		else if (member.gender === 'female') parts.push(tf.genderFemale);
		const age = evacueeAgeYears({
			age: typeof member.age === 'number' ? member.age : null,
			birth_year: typeof member.birth_year === 'number' ? member.birth_year : null
		});
		if (age !== null) parts.push(t.ageYears(age));
		const firstGroup = member.vulnerable_groups?.[0];
		if (firstGroup) parts.push(vulnerableLabels[firstGroup] ?? firstGroup);
		if (index > 0 && member.phone === null) parts.push(t.noPhone);
		return parts.join(' · ');
	}
</script>

<ul class="space-y-2">
	{#each members as member, index (member.form_key ?? member._id ?? index)}
		{@const editing = editingIndex === index}
		<li>
			<button
				type="button"
				class="flex min-h-14 w-full gap-3 rounded-xl {compact
					? 'items-start'
					: 'items-center'} border bg-white px-3 py-2.5 text-left shadow-2xs transition-colors focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 {editing
					? 'border-domain-registration-strong bg-domain-registration-subtle'
					: flagged.has(index)
						? 'border-red-200 hover:border-red-300'
						: 'border-slate-200/80 hover:border-domain-registration-border'}"
				aria-current={editing ? 'true' : undefined}
				data-testid="wizard-member-row"
				{disabled}
				onclick={() => onedit(index)}
			>
				<span
					class="flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-bold tabular-nums {editing
						? 'bg-domain-registration-strong text-white'
						: 'bg-domain-registration-subtle text-domain-registration-text'}"
				>
					{numberOffset + index + 1}
				</span>
				<span class="min-w-0 flex-1">
					<span
						class="block text-base font-semibold text-slate-900 {compact
							? 'break-words'
							: 'truncate'}">{rowName(member, index)}</span
					>
					{#if editing}
						<span class="block truncate text-sm text-slate-500">{t.statusEditing}</span>
					{:else if rowSummary(member, index)}
						<span class="block truncate text-sm text-slate-500">{rowSummary(member, index)}</span>
					{/if}
					{#if compact}
						<span class="mt-1 block">{@render statusPill(index)}</span>
					{/if}
				</span>
				{#if !compact}
					{@render statusPill(index)}
					<span
						class="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-domain-registration-text underline underline-offset-2"
					>
						<PencilLine class="size-3.5" aria-hidden="true" />
						{t.edit}
					</span>
				{/if}
			</button>
		</li>
	{/each}
</ul>

{#snippet statusPill(index: number)}
	{#if flagged.has(index)}
		<span
			class="inline-flex shrink-0 items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-900"
		>
			<CircleAlert class="size-3.5" aria-hidden="true" />
			{t.statusNeedsFix}
		</span>
	{:else if incomplete.has(index)}
		<span
			class="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-900"
		>
			<CircleAlert class="size-3.5" aria-hidden="true" />
			{t.statusIncomplete}
		</span>
	{:else}
		<span
			class="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-900"
		>
			<Check class="size-3.5" aria-hidden="true" />
			{t.statusComplete}
		</span>
	{/if}
{/snippet}
