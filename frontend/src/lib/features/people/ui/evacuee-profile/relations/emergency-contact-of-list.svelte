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

<!-- Design .card + .lrow rows: teal phone tile, title with the matched number, one row per person -->
<section
	class="flex min-w-0 flex-col gap-4 rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-[0_1px_1px_rgba(15,23,42,0.04)] max-[640px]:gap-3 max-[640px]:p-4"
>
	<div class="flex items-center gap-2.5">
		<span
			class="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-[#CCFBF1] text-[#0F766E]"
		>
			<Phone class="size-[18px]" aria-hidden="true" />
		</span>
		<div class="min-w-0">
			<h3 class="m-0 text-[17px] font-bold break-words text-[#0F172A]">{t.title}</h3>
			{#if phone}
				<span class="text-[13px] text-[#64748B] tabular-nums"
					>{t.subtitle(phoneDisplay, rows.length)}</span
				>
			{/if}
		</div>
	</div>

	{#if !phone}
		<p
			class="rounded-[10px] border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-4 py-4 text-sm text-[#475569]"
		>
			{t.noPhone}
		</p>
	{:else if rows.length === 0}
		<p
			class="rounded-[10px] border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-4 py-4 text-sm text-[#475569]"
		>
			{t.empty}
		</p>
	{:else}
		<ul class="m-0 flex list-none flex-col gap-2 p-0">
			{#each rows as row (row._id)}
				<li
					class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-[10px] border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5"
				>
					<a
						href={profileHref(row._id)}
						class="min-w-0 text-[15px] font-semibold text-[#124481] no-underline hover:text-[#0B2647] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7]"
					>
						{formatPersonName(row)}
					</a>
					{#if row.emergency_contact?.relation}
						<span class="text-[13px] text-[#475569]"
							>{t.relation(row.emergency_contact.relation)}</span
						>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</section>
