<script lang="ts">
	import type { Snippet } from 'svelte';
	import Check from '@lucide/svelte/icons/check';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import Camera from '@lucide/svelte/icons/camera';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import QrCode from '@lucide/svelte/icons/qr-code';
	import {
		evacueeAgeYears,
		formatPersonName,
		genderLabel,
		type Evacuee,
		type Household
	} from '$lib/features/people';
	import EvacueeProfileAvatar from './evacuee-profile-avatar.svelte';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { EVACUEE_PROFILE_I18N } from '../_constants/evacuee-profile.i18n';

	interface StatusInfo {
		label: string;
		shortLabel: string;
		colorClass: string;
		dotClass: string;
	}

	let {
		evacuee,
		household,
		statusInfo,
		zoneText,
		readonly,
		fullProfileHref,
		backLink,
		onOpenPhoto,
		onOpenQr,
		onOpenActions
	}: {
		evacuee: Evacuee;
		household: Household | null;
		statusInfo: StatusInfo | null;
		/** Already-resolved zone name (staff language) shown in the meta row. */
		zoneText: string;
		readonly: boolean;
		/** Unresolved full-profile path for the readonly mode; `null` hides the button (already there). */
		fullProfileHref: string | null;
		/** Route-provided back link, rendered at the top of the band. */
		backLink?: Snippet;
		onOpenPhoto: () => void;
		onOpenQr: () => void;
		onOpenActions: () => void;
	} = $props();

	const t = $derived(getTranslation(EVACUEE_PROFILE_I18N, langState.current).header);
	const displayName = $derived(formatPersonName(evacuee));
	const showCheck = $derived(
		evacuee.current_stay.status === 'active' || evacuee.current_stay.status === 'room_confirmed'
	);
	const ageYears = $derived(evacueeAgeYears(evacuee));
	const householdRole = $derived.by(() => {
		if (!evacuee.household_id) return null;
		return household?.head_evacuee_id === evacuee._id ? t.roleHead : t.roleMember;
	});

	const outlineButton =
		'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-[10px] border px-4 text-sm font-semibold whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-primary focus-visible:outline-none';
</script>

<header class="min-w-0 bg-primary text-primary-foreground">
	<div
		class="mx-auto flex w-full max-w-7xl flex-col gap-2 px-4 pt-3 pb-5 max-[640px]:pt-1 max-[640px]:pb-4 sm:px-6 lg:px-8"
	>
		{@render backLink?.()}
		<div class="flex flex-wrap items-center justify-between gap-4">
			<div class="flex min-w-0 flex-[1_1_420px] items-center gap-4">
				<div class="relative size-16 shrink-0">
					<EvacueeProfileAvatar
						photoId={evacuee.photo}
						name={displayName}
						size={64}
						radius={12}
						fontSize={24}
					/>
					{#if !readonly}
						<button
							type="button"
							aria-label={t.editPhotoAria}
							aria-haspopup="dialog"
							onclick={onOpenPhoto}
							class="absolute -right-[15px] -bottom-[15px] flex size-11 cursor-pointer items-center justify-center rounded-full focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-primary focus-visible:outline-none"
						>
							<!-- 44px hit area around the 30px badge of the design -->
							<span
								class="flex size-[30px] items-center justify-center rounded-full border-2 border-white bg-[#0A2647] text-white shadow-[0_1px_3px_rgba(15,23,42,0.25)]"
							>
								<Camera class="size-3.5" />
							</span>
						</button>
					{/if}
				</div>

				<div class="flex min-w-0 flex-col gap-1">
					<div class="flex flex-wrap items-center gap-2.5">
						<h1
							class="min-w-0 text-[26px] leading-[1.25] font-extrabold break-words text-white max-[640px]:text-[22px]"
						>
							{displayName}
							{#if evacuee.nickname}
								<span class="text-base font-medium text-white/80">({evacuee.nickname})</span>
							{/if}
						</h1>
						{#if statusInfo}
							<span
								class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-[3px] text-xs font-semibold whitespace-nowrap {statusInfo.colorClass}"
							>
								{#if showCheck}
									<Check class="size-3 stroke-[2.6]" />
								{:else}
									<span class="size-1.5 rounded-full {statusInfo.dotClass}"></span>
								{/if}
								{statusInfo.shortLabel}
							</span>
						{/if}
						{#if householdRole}
							<span
								class="inline-flex items-center rounded-full border border-[#CBD5E1] bg-[#F1F5F9] px-2.5 py-[3px] text-xs font-semibold whitespace-nowrap text-[#1E293B]"
							>
								{householdRole}
							</span>
						{/if}
					</div>
					<p class="flex flex-wrap gap-x-4 gap-y-1 text-sm">
						<span class="inline-flex gap-1">
							<span class="text-white/80">{t.gender}</span>
							<span class="font-semibold text-white"
								>{genderLabel(evacuee.gender, langState.current)}</span
							>
						</span>
						<span class="inline-flex gap-1">
							<span class="text-white/80">{t.age}</span>
							<span class="font-semibold text-white tabular-nums">
								{ageYears !== null ? t.ageYears(ageYears) : t.unspecified}
							</span>
						</span>
						<span class="inline-flex gap-1">
							<span class="text-white/80">{t.phone}</span>
							<span class="font-semibold text-white tabular-nums">{evacuee.phone || t.noPhone}</span
							>
						</span>
						<span class="inline-flex gap-1">
							<span class="text-white/80">{t.zone}</span>
							<span class="font-semibold text-white">{zoneText}</span>
						</span>
						{#if household}
							<span class="inline-flex gap-1">
								<span class="text-white/80">{t.household}</span>
								<span class="font-semibold text-white tabular-nums">{household.label}</span>
							</span>
						{/if}
					</p>
				</div>
			</div>

			<div class="flex flex-wrap gap-2 max-[640px]:w-full">
				{#if !readonly}
					<button
						type="button"
						aria-haspopup="dialog"
						onclick={onOpenQr}
						class="{outlineButton} border-white/60 bg-transparent text-white hover:bg-white/10 max-[640px]:flex-1"
					>
						<QrCode class="size-4" />
						{t.qr}
					</button>
					<button
						type="button"
						aria-haspopup="dialog"
						onclick={onOpenActions}
						class="{outlineButton} border-white bg-white text-primary hover:bg-white/90 max-[640px]:flex-1"
					>
						{t.actions}
						<ChevronDown class="size-4" />
					</button>
				{:else if fullProfileHref}
					<button
						type="button"
						onclick={() => goto(resolve(fullProfileHref as '/'))}
						class="{outlineButton} border-white bg-white text-primary hover:bg-white/90"
					>
						<ExternalLink class="size-4" />
						{t.viewFull}
					</button>
				{/if}
			</div>
		</div>
	</div>
</header>
