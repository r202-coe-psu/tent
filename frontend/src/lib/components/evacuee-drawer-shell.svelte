<script lang="ts">
	import { Dialog } from 'bits-ui';
	import * as Sheet from '$lib/components/ui/sheet/index.js';
	import X from '@lucide/svelte/icons/x';
	import { cn } from '$lib/utils/shadcn.js';
	import type { Snippet } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';

	/**
	 * Evacuee-profile drawer chrome (IncidentDrawer / MobileIncident design): a 560px right sheet
	 * from `sm` up, a full-screen page with a "cancel · title · action" bar below it. Both headers
	 * are rendered and toggled by CSS; the action buttons submit the form `formId` from outside it.
	 */
	let {
		open = $bindable(false),
		title,
		subtitle,
		mobileSubtitle,
		iconClass,
		icon,
		formId,
		mobileAction,
		disabled = false,
		bodyClass = '',
		footer,
		bodyEnd,
		children
	}: {
		open?: boolean;
		title: string;
		subtitle: string;
		mobileSubtitle: string;
		/** Tint of the 36px header icon square, e.g. `bg-[#EDE9FE] text-[#6D28D9]`. */
		iconClass: string;
		icon: Snippet;
		formId: string;
		mobileAction: { label: string; value?: string; class?: string };
		/** A save is in flight: the mobile action is disabled so it cannot be submitted twice. */
		disabled?: boolean;
		/** Body spacing; mobile first, `sm:` for the sheet. */
		bodyClass?: string;
		/** Desktop footer buttons (right aligned). */
		footer: Snippet;
		/** Mobile-only content under the form (e.g. a secondary action). */
		bodyEnd?: Snippet;
		children: Snippet;
	} = $props();

	// Matches the `sm:` breakpoint of the mobile/desktop chrome below.
	const phone = new MediaQuery('max-width: 639px', false);

	const NAV_BUTTON =
		'inline-flex min-h-11 items-center gap-0.5 border-0 bg-transparent px-2 text-base font-medium text-[#124481] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#0284C7]';
</script>

<Sheet.Root bind:open>
	<Sheet.Portal>
		<Sheet.Overlay class="bg-[rgba(15,23,42,0.4)] max-sm:hidden" />
		<Dialog.Content
			class="fixed inset-0 z-50 flex flex-col bg-[#F1F5F9] outline-none data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right data-[state=open]:animate-in data-[state=open]:slide-in-from-right sm:left-auto sm:w-full sm:max-w-[560px] sm:bg-white sm:shadow-[-12px_0_32px_rgba(15,23,42,0.18)]"
		>
			<!-- Mobile bar -->
			<div
				class="grid min-h-[52px] flex-none grid-cols-[76px_minmax(0,1fr)_76px] items-center border-b border-[#E2E8F0] bg-white px-2 sm:hidden"
			>
				<Dialog.Close type="button" class={cn(NAV_BUTTON, 'justify-self-start')}
					>ยกเลิก</Dialog.Close
				>
				<div class="min-w-0 text-center">
					<Sheet.Title class="m-0 truncate text-base font-bold text-[#0F172A]">{title}</Sheet.Title>
					<p class="m-0 truncate text-xs text-[#64748B]">{mobileSubtitle}</p>
				</div>
				<!--
					Only rendered on a phone: a submit button hidden by CSS is still the form's *first*
					submit button, so on desktop Enter in a field would submit with this one's value.
				-->
				{#if phone.current}
					<button
						type="submit"
						form={formId}
						value={mobileAction.value}
						{disabled}
						class={cn(
							NAV_BUTTON,
							'justify-self-end font-bold disabled:opacity-50',
							mobileAction.class
						)}
					>
						{mobileAction.label}
					</button>
				{:else}
					<span></span>
				{/if}
			</div>

			<!-- Desktop header -->
			<div
				class="hidden flex-none items-start justify-between gap-3 border-b border-[#E2E8F0] p-5 sm:flex"
			>
				<div class="flex min-w-0 items-center gap-3">
					<span
						class="flex size-9 flex-none items-center justify-center rounded-[10px] {iconClass}"
					>
						{@render icon()}
					</span>
					<div class="min-w-0">
						<h2 class="m-0 text-[19px] font-bold text-[#0F172A]">{title}</h2>
						<p class="m-0 mt-0.5 text-sm text-[#64748B]">{subtitle}</p>
					</div>
				</div>
				<Sheet.Close
					aria-label="ปิด"
					class="-mt-1.5 -mr-2 inline-flex size-11 flex-none items-center justify-center rounded-[10px] text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7]"
				>
					<X class="size-5" aria-hidden="true" />
				</Sheet.Close>
			</div>

			<div class="flex flex-1 flex-col overflow-y-auto {bodyClass}">
				{@render children()}
				{@render bodyEnd?.()}
			</div>

			<div
				class="hidden flex-none justify-end gap-2 border-t border-[#E2E8F0] bg-[#F8FAFC] px-5 py-[14px] sm:flex"
			>
				{@render footer()}
			</div>
		</Dialog.Content>
	</Sheet.Portal>
</Sheet.Root>
