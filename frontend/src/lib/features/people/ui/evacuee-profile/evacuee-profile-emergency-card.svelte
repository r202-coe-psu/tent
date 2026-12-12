<script lang="ts">
	import Pencil from '@lucide/svelte/icons/pencil';
	import ShieldAlert from '@lucide/svelte/icons/shield-alert';
	import type { Evacuee } from '$lib/features/people';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { EVACUEE_PROFILE_I18N } from '../_constants/evacuee-profile.i18n';

	let {
		evacuee,
		readonly,
		onOpenEdit
	}: { evacuee: Evacuee; readonly: boolean; onOpenEdit: () => void } = $props();

	const t = $derived(getTranslation(EVACUEE_PROFILE_I18N, langState.current).emergencyCard);
	const contact = $derived(evacuee.emergency_contact);
</script>

<!-- Design: amber tile, 3-column name / phone / relationship -->
<section
	class="flex min-w-0 flex-col gap-4 rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-[0_1px_1px_rgba(15,23,42,0.04)] max-[640px]:gap-3 max-[640px]:p-4"
>
	<div class="flex items-center justify-between gap-3">
		<div class="flex min-w-0 items-center gap-2.5">
			<span
				class="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-[#FEF3C7] text-[#B45309]"
			>
				<ShieldAlert class="size-[18px]" />
			</span>
			<h3 class="m-0 text-[17px] font-bold text-[#0F172A]">{t.title}</h3>
		</div>
		{#if !readonly}
			<button
				type="button"
				aria-label={t.editAria}
				title={t.editAria}
				aria-haspopup="dialog"
				onclick={onOpenEdit}
				class="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-[10px] text-[#475569] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F172A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7]"
			>
				<Pencil class="size-[18px]" />
			</button>
		{/if}
	</div>
	<div class="grid min-w-0 grid-cols-3 gap-x-4 gap-y-3 max-[640px]:grid-cols-1">
		<div class="min-w-0">
			<span class="block text-[13px] font-medium text-[#64748B]">{t.contactName}</span>
			<span class="mt-0.5 block text-base font-semibold break-words text-[#0F172A]">
				{contact?.name || t.noContactName}
			</span>
		</div>
		<div class="min-w-0">
			<span class="block text-[13px] font-medium text-[#64748B]">{t.contactPhone}</span>
			<span class="mt-0.5 block text-base font-semibold break-words text-[#0F172A] tabular-nums">
				{contact?.phone || t.noPhone}
			</span>
		</div>
		<div class="min-w-0">
			<span class="block text-[13px] font-medium text-[#64748B]">{t.relation}</span>
			<span class="mt-0.5 block text-base font-semibold break-words text-[#0F172A]">
				{contact?.relation || t.noPhone}
			</span>
		</div>
	</div>
</section>
