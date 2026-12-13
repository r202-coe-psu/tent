<script lang="ts">
	import FileText from '@lucide/svelte/icons/file-text';
	import MapPin from '@lucide/svelte/icons/map-pin';
	import X from '@lucide/svelte/icons/x';
	import { formatPersonName, type Evacuee } from '$lib/features/people';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { EVACUEE_PROFILE_I18N } from '../_constants/evacuee-profile.i18n';
	import EvacueeDialogFrame from './evacuee-dialog-frame.svelte';
	import EvacueeProfileAvatar from './evacuee-profile-avatar.svelte';

	interface StatusInfo {
		label: string;
		shortLabel: string;
		colorClass: string;
		dotClass: string;
	}

	let {
		open = $bindable(false),
		evacuee,
		statusInfo,
		zoneText = '',
		hasHealthAlert = false,
		onOpenZoneModal,
		onOpenStatusModal,
		onOpenHandoverSlip
	}: {
		open: boolean;
		evacuee: Evacuee;
		statusInfo: StatusInfo | null;
		/** Resolved zone name for the zone chip; chip hidden when empty. */
		zoneText?: string;
		/** Shows the "health watch" chip. */
		hasHealthAlert?: boolean;
		onOpenZoneModal: () => void;
		onOpenStatusModal: () => void;
		onOpenHandoverSlip: () => void;
	} = $props();

	const lang = $derived(getTranslation(EVACUEE_PROFILE_I18N, langState.current));
	const t = $derived(lang.actionsSheet);
	const shell = $derived(lang.editShell);
	const displayName = $derived(formatPersonName(evacuee));

	function runAction(action: () => void) {
		open = false;
		action();
	}

	const chip =
		'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-[3px] text-xs font-semibold whitespace-nowrap';
	const actionButton =
		'flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] border text-base font-semibold focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none';
</script>

<EvacueeDialogFrame
	show={open}
	titleId="evacuee-actions-modal-title"
	widthClass="max-w-[440px]"
	onClose={() => (open = false)}
>
	<div class="mb-4 flex items-start justify-between gap-3">
		<div class="min-w-0">
			<h2 id="evacuee-actions-modal-title" class="text-lg font-bold text-[#0F172A]">{t.title}</h2>
			<p class="sr-only">{t.description(displayName)}</p>
		</div>
		<button
			type="button"
			aria-label={shell.close}
			title={shell.close}
			onclick={() => (open = false)}
			class="-mt-2 -mr-2.5 inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-[10px] text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
		>
			<X class="size-5" />
		</button>
	</div>

	<div class="flex items-start gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
		<EvacueeProfileAvatar
			photoId={evacuee.photo}
			name={displayName}
			size={48}
			radius={12}
			fontSize={20}
		/>
		<div class="flex min-w-0 flex-col gap-1.5">
			<span class="text-base font-bold break-words text-[#0F172A]">{displayName}</span>
			<span class="flex flex-wrap gap-1.5">
				{#if statusInfo}
					<span class="{chip} {statusInfo.colorClass}">
						<span class="size-1.5 rounded-full {statusInfo.dotClass}"></span>
						{statusInfo.shortLabel}
					</span>
				{/if}
				{#if zoneText}
					<span class="{chip} border-[#E2E8F0] bg-white text-[#334155]">
						<MapPin class="size-3" />
						{t.zone(zoneText)}
					</span>
				{/if}
				{#if hasHealthAlert}
					<span class="{chip} border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]">{t.healthWatch}</span>
				{/if}
			</span>
		</div>
	</div>

	<div class="mt-[18px] flex flex-col gap-2">
		<p class="text-xs font-bold tracking-[0.04em] text-[#64748B]">{t.operations}</p>
		<button
			type="button"
			onclick={() => runAction(onOpenZoneModal)}
			class="{actionButton} border-[#FBBF24] bg-transparent text-[#92400E]"
		>
			{t.changeZone}
		</button>
		<button
			type="button"
			onclick={() => runAction(onOpenStatusModal)}
			class="{actionButton} {statusInfo?.colorClass ?? 'border-[#CBD5E1] bg-white text-[#0F172A]'}"
		>
			<span class="size-1.5 rounded-full {statusInfo?.dotClass ?? 'bg-slate-400'}"></span>
			{t.changeStatus}
		</button>
		<button
			type="button"
			onclick={() => runAction(onOpenHandoverSlip)}
			class="{actionButton} border-[#CBD5E1] bg-white text-[#0F172A]"
		>
			<FileText class="size-4" />
			{t.printSlip}
		</button>
		<button
			type="button"
			onclick={() => (open = false)}
			class="{actionButton} border-transparent bg-transparent text-[#475569]"
		>
			{t.close}
		</button>
	</div>
</EvacueeDialogFrame>
