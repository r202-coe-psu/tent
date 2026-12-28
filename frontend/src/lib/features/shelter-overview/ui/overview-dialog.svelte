<script lang="ts">
	import type { Snippet } from 'svelte';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import { resolve } from '$app/paths';
	import * as Dialog from '$lib/components/ui/dialog';
	import type { OverviewHref } from '../domain/links';
	import { TEXT_LINK } from './styles';

	/** Read-only popup: what it lists, and one link to the page where the work is done. */
	let {
		title,
		description,
		href,
		linkLabel,
		onclose,
		children
	}: {
		title: string;
		description: string;
		href: OverviewHref;
		linkLabel: string;
		onclose: () => void;
		children: Snippet;
	} = $props();
</script>

<Dialog.Root open onOpenChange={(open) => !open && onclose()}>
	<Dialog.Content class="flex max-h-[85dvh] flex-col sm:max-w-[min(48rem,calc(100%-2rem))] sm:p-6">
		<Dialog.Header class="pr-8 text-left">
			<Dialog.Title class="text-lg font-semibold text-[#0A2647]">{title}</Dialog.Title>
			<Dialog.Description class="text-sm text-slate-600">{description}</Dialog.Description>
		</Dialog.Header>
		<div class="min-h-0 flex-1 overflow-auto">
			{@render children()}
		</div>
		<div class="border-t border-slate-200 pt-2">
			<a href={resolve(href as '/back-office/supply')} class={TEXT_LINK}>
				{linkLabel}
				<ChevronRight class="h-4 w-4" aria-hidden="true" />
			</a>
		</div>
	</Dialog.Content>
</Dialog.Root>
