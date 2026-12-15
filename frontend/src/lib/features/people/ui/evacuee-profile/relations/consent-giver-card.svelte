<script lang="ts">
	import FileCheck from '@lucide/svelte/icons/file-check';
	import Check from '@lucide/svelte/icons/check';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { useHouseholdMembers } from '../../../application/queries';
	import { consentGiverRelations } from '../../../domain/consent-giver-relations';
	import { formatPersonName, type Evacuee } from '../../../domain/people';
	import { RELATIONS_I18N } from './relations.i18n';

	let {
		evacuee,
		profileHref
	}: {
		evacuee: Evacuee;
		/** Route-specific profile URL of one evacuee. */
		profileHref: (evacueeId: string) => string;
	} = $props();

	const t = $derived(getTranslation(RELATIONS_I18N, langState.current).consentGiver);

	const membersQuery = useHouseholdMembers(() => evacuee.household_id ?? undefined);
	const relations = $derived(consentGiverRelations(evacuee, membersQuery.data ?? []));
	const givenBy = $derived(relations.givenBy);
	const givenByRole = $derived(
		givenBy.kind === 'guardian' || givenBy.kind === 'household_member' ? t.role[givenBy.kind] : null
	);
	const chipClass =
		'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-sm font-semibold';
</script>

<section class="space-y-4 rounded-xl border border-slate-200/80 bg-white p-5 shadow-2xs">
	<div class="flex items-center gap-2.5">
		<span
			class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700"
		>
			<FileCheck class="size-4.5" aria-hidden="true" />
		</span>
		<div class="min-w-0">
			<h3 class="text-base font-bold text-slate-900">{t.title}</h3>
			<span class="text-sm text-slate-500">{t.subtitle}</span>
		</div>
	</div>

	<div class="flex flex-col gap-2">
		<span class="text-sm font-semibold text-slate-700">{t.givenByHeading}</span>
		{#if givenBy.kind === 'self'}
			<span class="{chipClass} self-start border-emerald-200 bg-emerald-50 text-emerald-900">
				<Check class="size-3.5" aria-hidden="true" />
				{t.self}
			</span>
		{:else if givenBy.kind === 'backfill'}
			<span class="{chipClass} self-start border-slate-300 bg-slate-100 text-slate-800">
				{t.backfill}
			</span>
		{:else if givenBy.kind === 'none'}
			<span class="text-sm text-slate-500 italic">{t.none}</span>
		{:else}
			{@const giver = 'giver' in givenBy ? givenBy.giver : undefined}
			<div class="flex flex-wrap items-center gap-2">
				<span class="{chipClass} border-slate-300 bg-slate-100 text-slate-800">{givenByRole}</span>
				{#if giver}
					<a
						href={profileHref(giver._id)}
						class="rounded-sm text-[15px] font-semibold text-sky-700 underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
					>
						{formatPersonName(giver)}
					</a>
				{/if}
			</div>
		{/if}
	</div>

	<div class="flex flex-col gap-2 border-t border-slate-100 pt-4">
		<span class="text-sm font-semibold text-slate-700">
			{t.givesForHeading(relations.givesFor.length)}
		</span>
		{#if relations.givesFor.length === 0}
			<span class="text-sm text-slate-500 italic">{t.givesForEmpty}</span>
		{:else}
			<ul class="flex flex-col gap-2">
				{#each relations.givesFor as member (member._id)}
					<li
						class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg border border-slate-200/80 px-3 py-2.5"
					>
						<a
							href={profileHref(member._id)}
							class="min-w-0 rounded-sm text-[15px] font-semibold text-sky-700 underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
						>
							{formatPersonName(member)}
						</a>
						{#if t.role[member.consent?.given_by ?? '']}
							<span class="{chipClass} border-slate-300 bg-slate-100 text-slate-800">
								{t.role[member.consent?.given_by ?? '']}
							</span>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</div>
</section>
