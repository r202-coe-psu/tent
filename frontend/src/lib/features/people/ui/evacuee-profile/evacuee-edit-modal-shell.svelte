<script lang="ts">
	import type { Snippet } from 'svelte';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import Pencil from '@lucide/svelte/icons/pencil';
	import X from '@lucide/svelte/icons/x';
	import { TAB_TONE_CLASS, type TabTone } from '$lib/components/folder-tabs';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { EVACUEE_PROFILE_I18N } from '../_constants/evacuee-profile.i18n';
	import { Dialog } from 'bits-ui';

	let {
		show,
		title,
		description = '',
		tone = 'sky',
		cancelLabel,
		submitLabel,
		savingLabel = submitLabel,
		closeLabel,
		saving = false,
		submitDisabled = false,
		escapeDisabled = false,
		submitType = 'button',
		centered = false,
		titleId,
		onClose,
		onSubmit,
		children
	}: {
		show: boolean;
		title: string;
		description?: string;
		tone?: TabTone;
		cancelLabel: string;
		submitLabel: string;
		savingLabel?: string;
		/** Defaults to the shared "Close" label. */
		closeLabel?: string;
		saving?: boolean;
		submitDisabled?: boolean;
		/** Block Escape while a nested dialog (e.g. a scanner) is open. */
		escapeDisabled?: boolean;
		/** `submit` lets a wrapping `<form>` handle the click (keep the shell inside that form). */
		submitType?: 'button' | 'submit';
		/** Keep the centred window below 768px too, instead of the full-screen sheet. */
		centered?: boolean;
		titleId: string;
		onClose: () => void;
		onSubmit?: () => void;
		children: Snippet;
	} = $props();

	const shell = $derived(getTranslation(EVACUEE_PROFILE_I18N, langState.current).editShell);

	const secondaryButton =
		'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-[10px] border border-slate-300 bg-white px-4 text-sm font-semibold whitespace-nowrap text-slate-900 transition-colors hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50';
	const primaryButton =
		'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-[10px] border border-[#0A2647] bg-[#0A2647] px-4 text-sm font-semibold whitespace-nowrap text-white transition-colors hover:bg-[#0A2647]/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50';
</script>

<!--
	bits-ui owns focus trap, initial / returned focus and the body scroll lock. The portal is off so
	a caller's wrapping <form> (submitType="submit") still contains the submit buttons.
-->
<Dialog.Root
	open={show}
	onOpenChange={(open) => {
		if (!open) onClose();
	}}
>
	<Dialog.Portal disabled>
		<!-- <768px: full-screen sheet (MobileEdit); >=768px: centred 640px dialog (EditModal) -->
		<Dialog.Overlay
			class={[
				'fixed inset-0 z-50',
				centered ? 'bg-slate-900/50' : 'bg-[#F1F5F9] md:bg-slate-900/50'
			]}
		/>
		<Dialog.Content
			aria-labelledby={titleId}
			escapeKeydownBehavior={saving || escapeDisabled ? 'ignore' : 'close'}
			interactOutsideBehavior="ignore"
			class={centered
				? 'fixed top-1/2 left-1/2 z-50 flex max-h-[92vh] min-h-0 w-[calc(100%-2rem)] max-w-[640px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl bg-white shadow-md outline-none'
				: 'fixed inset-0 z-50 flex min-h-0 w-full flex-col overflow-hidden bg-[#F1F5F9] outline-none md:inset-auto md:top-1/2 md:left-1/2 md:max-h-[92vh] md:w-[calc(100%-3rem)] md:max-w-[640px] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-2xl md:bg-white md:shadow-md'}
		>
			<!-- One heading names the dialog at every width; the visible titles below are aria-hidden copies. -->
			<h2 id={titleId} class="sr-only">{title}</h2>

			{#if !centered}
				<!-- Mobile top bar: cancel · title/desc · save -->
				<div
					class="grid min-h-[52px] shrink-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center border-b border-[#E2E8F0] bg-white px-2 md:hidden"
				>
					<button
						type="button"
						onclick={onClose}
						disabled={saving}
						class="min-h-11 cursor-pointer rounded-md px-2 text-base text-[#0369A1] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50"
					>
						{cancelLabel}
					</button>
					<div class="min-w-0 text-center" aria-hidden="true">
						<div class="truncate text-base font-bold text-[#0F172A]">{title}</div>
						{#if description}
							<div class="truncate text-xs text-[#64748B]">{description}</div>
						{/if}
					</div>
					<button
						type={submitType}
						onclick={onSubmit}
						disabled={saving || submitDisabled}
						class="min-h-11 cursor-pointer justify-self-end rounded-md px-2 text-base font-bold text-[#0369A1] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50"
					>
						{saving ? savingLabel : submitLabel}
					</button>
				</div>
			{/if}

			<!-- Desktop header: icon tile · title/desc · close -->
			<div
				class={[
					'items-start justify-between gap-3 border-b border-[#E2E8F0] px-5 pt-5 pb-3',
					centered ? 'flex' : 'hidden md:flex'
				]}
			>
				<div class="flex min-w-0 items-center gap-3">
					<span
						class="flex size-9 shrink-0 items-center justify-center rounded-[10px] {TAB_TONE_CLASS[
							tone
						].soft}"
					>
						<Pencil class="size-[18px]" />
					</span>
					<div class="min-w-0" aria-hidden="true">
						<p class="text-xl font-bold break-words text-[#0F172A]">{title}</p>
						{#if description}
							<p class="mt-0.5 text-sm break-words text-[#64748B]">{description}</p>
						{/if}
					</div>
				</div>
				<button
					type="button"
					aria-label={closeLabel ?? shell.close}
					title={closeLabel ?? shell.close}
					onclick={onClose}
					disabled={saving}
					class="-mt-1.5 -mr-2 inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-[10px] text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50"
				>
					<X class="size-5" />
				</button>
			</div>

			<div
				class={[
					'min-h-0 flex-1 overflow-y-auto',
					centered ? 'p-5' : 'max-md:p-4 max-md:pb-10 md:p-5'
				]}
			>
				<div
					class={[
						'evacuee-edit-fields',
						!centered &&
							'max-md:rounded-xl max-md:border max-md:border-[#E2E8F0] max-md:bg-white max-md:p-4'
					]}
				>
					{@render children()}
				</div>
			</div>

			<!-- Desktop footer -->
			<div
				class={[
					'justify-end gap-2 border-t border-[#E2E8F0] bg-[#F8FAFC] px-5 py-3.5',
					centered ? 'flex' : 'hidden md:flex'
				]}
			>
				<button type="button" class={secondaryButton} onclick={onClose} disabled={saving}>
					{cancelLabel}
				</button>
				<button
					type={submitType}
					class={primaryButton}
					onclick={onSubmit}
					disabled={saving || submitDisabled}
				>
					{#if saving}
						<LoaderCircle class="size-4 animate-spin" />
					{/if}
					{saving ? savingLabel : submitLabel}
				</button>
			</div>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>

<!--
	Design field chrome for every form block inside the shell (EditModal / MobileEdit): label 14/600
	ink, controls 44px (48px on the mobile sheet) with a 10px radius and #CBD5E1 border, hint 13px
	slate. Scoped to this wrapper so the same field components keep their registration look elsewhere.
-->
<style>
	.evacuee-edit-fields :global(label),
	.evacuee-edit-fields :global([data-slot='label']) {
		font-size: 14px;
		font-weight: 600;
		line-height: 1.4;
		color: #0f172a;
	}
	.evacuee-edit-fields :global(input:not([type='checkbox'], [type='radio'], [type='file'])),
	.evacuee-edit-fields :global(textarea),
	.evacuee-edit-fields :global([data-slot='select-trigger']),
	.evacuee-edit-fields :global(button[data-name]) {
		box-sizing: border-box;
		min-height: 48px;
		border: 1px solid #cbd5e1;
		border-radius: 10px;
		background-color: #fff;
		font-size: 16px;
		color: #0f172a;
	}
	.evacuee-edit-fields :global(input:not([type='checkbox'], [type='radio'], [type='file'])),
	.evacuee-edit-fields :global([data-slot='select-trigger']),
	.evacuee-edit-fields :global(button[data-name]) {
		height: 48px;
	}
	.evacuee-edit-fields :global(textarea) {
		min-height: 96px;
		line-height: 1.5;
	}
	@media (min-width: 768px) {
		.evacuee-edit-fields :global(input:not([type='checkbox'], [type='radio'], [type='file'])),
		.evacuee-edit-fields :global(textarea),
		.evacuee-edit-fields :global([data-slot='select-trigger']),
		.evacuee-edit-fields :global(button[data-name]) {
			min-height: 44px;
			font-size: 15px;
		}
		.evacuee-edit-fields :global(input:not([type='checkbox'], [type='radio'], [type='file'])),
		.evacuee-edit-fields :global([data-slot='select-trigger']),
		.evacuee-edit-fields :global(button[data-name]) {
			height: 44px;
		}
		.evacuee-edit-fields :global(textarea) {
			min-height: 88px;
		}
	}
	.evacuee-edit-fields :global(.text-2xs.text-muted-foreground) {
		font-size: 13px;
		color: #64748b;
	}
	.evacuee-edit-fields :global(.text-2xs.text-destructive) {
		font-size: 13px;
	}
</style>
