<script lang="ts">
	import Phone from '@lucide/svelte/icons/phone';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { useEvacueesNamingAsEmergencyContact } from '../../../application/queries';
	import { formatPersonName, type Evacuee } from '../../../domain/people';
	import { RELATIONS_I18N } from './relations.i18n';

	let {
		evacuee,
		profileHref
	}: {
		evacuee: Pick<Evacuee, '_id' | 'phone'>;
		/** Route-specific profile URL of one evacuee. */
		profileHref: (evacueeId: string) => string;
	} = $props();

	const t = $derived(getTranslation(RELATIONS_I18N, langState.current).emergencyContactOf);

	const namingQuery = useEvacueesNamingAsEmergencyContact(() => evacuee);
	const rows = $derived(namingQuery.data ?? []);
	const phone = $derived(evacuee.phone?.trim() ?? '');
	const phoneDisplay = $derived(
		/^0\d{9}$/.test(phone) ? `${phone.slice(0, 3)}-${phone.slice(3, 6)}-${phone.slice(6)}` : phone
	);
</script>

<section class="space-y-4 rounded-xl border border-slate-200/80 bg-white p-5 shadow-2xs">
	<div class="flex items-center gap-2.5">
		<span
			class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-teal-100 text-teal-700"
		>
			<Phone class="size-4.5" aria-hidden="true" />
		</span>
		<div class="min-w-0">
			<h3 class="text-base font-bold text-slate-900">{t.title}</h3>
			{#if phone}
				<span class="text-sm text-slate-500 tabular-nums"
					>{t.subtitle(phoneDisplay, rows.length)}</span
				>
			{/if}
		</div>
	</div>

	{#if !phone}
		<p
			class="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-4 text-sm text-slate-600"
		>
			{t.noPhone}
		</p>
	{:else if rows.length === 0}
		<p
			class="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-4 text-sm text-slate-600"
		>
			{t.empty}
		</p>
	{:else}
		<ul class="flex flex-col gap-2">
			{#each rows as row (row._id)}
				<li
					class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg border border-slate-200/80 px-3 py-2.5"
				>
					<a
						href={profileHref(row._id)}
						class="min-w-0 text-[15px] font-semibold text-sky-700 underline-offset-2 hover:underline"
					>
						{formatPersonName(row)}
					</a>
					{#if row.emergency_contact?.relation}
						<span class="text-sm text-slate-600">{t.relation(row.emergency_contact.relation)}</span>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</section>
