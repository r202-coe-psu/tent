<script lang="ts">
	import type { Snippet } from 'svelte';
	import X from '@lucide/svelte/icons/x';
	import EvacueeDialogFrame from '../evacuee-profile/evacuee-dialog-frame.svelte';

	let {
		title,
		description = '',
		titleId,
		widthClass = 'max-w-[460px]',
		busy = false,
		keepOpen = false,
		stickyFooter = false,
		error = '',
		onClose,
		children,
		footer
	}: {
		title: string;
		description?: string;
		titleId: string;
		widthClass?: string;
		/** A save is running: the window cannot be closed under it. */
		busy?: boolean;
		/** Only Escape and the buttons close it, not a click beside it. */
		keepOpen?: boolean;
		/** Keep the footer in view while a long window scrolls. */
		stickyFooter?: boolean;
		/** Shown inside the window; a toast would sit on top of it. */
		error?: string;
		onClose: () => void;
		children: Snippet;
		footer?: Snippet;
	} = $props();
</script>

<EvacueeDialogFrame
	show
	{titleId}
	{widthClass}
	escapeDisabled={busy}
	outsideDisabled={busy || keepOpen}
	{onClose}
>
	<div class="flex flex-col gap-4">
		<div class="flex items-start justify-between gap-3">
			<div class="min-w-0">
				<h2 id={titleId} class="m-0 text-xl font-bold break-words text-[#0F172A]">{title}</h2>
				{#if description}
					<p class="mt-0.5 text-[15px] break-words text-[#64748B]">{description}</p>
				{/if}
			</div>
			<button
				type="button"
				aria-label="ปิด"
				title="ปิด"
				disabled={busy}
				onclick={onClose}
				class="-mt-2 -mr-2.5 inline-flex size-[46px] shrink-0 cursor-pointer items-center justify-center rounded-[10px] text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-45"
			>
				<X class="size-5" />
			</button>
		</div>
		{@render children()}
		{#if error}
			<p
				role="alert"
				class="m-0 rounded-[10px] border border-red-200 bg-red-50 px-3 py-2.5 text-[15px] break-words text-red-900"
			>
				{error}
			</p>
		{/if}
		{#if footer}
			<div
				class={[
					'flex flex-wrap justify-end gap-2.5',
					stickyFooter
						? 'sticky -bottom-5 z-10 -mx-5 -mb-5 border-t border-[#E2E8F0] bg-white px-5 py-3.5'
						: 'pt-1'
				]}
			>
				{@render footer()}
			</div>
		{/if}
	</div>
</EvacueeDialogFrame>
