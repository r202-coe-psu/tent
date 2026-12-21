<script lang="ts">
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { Button } from '$lib/components/ui/button/index.js';
	import { cn } from '$lib/utils/shadcn.js';
	import { isSameDestination, nextCameFrom, safeInternalPath } from './back-link';

	let {
		href,
		label,
		restore = true,
		fromParam = true,
		keepOriginAcrossQuery = false,
		anyPrevious = false,
		class: className
	}: {
		href: string;
		label: string;
		restore?: boolean;
		fromParam?: boolean;
		/**
		 * Opt-in: a navigation that only changes this page's query keeps the page the user came
		 * from. Only for pages whose same-path navigations are all `replaceState` (the referral
		 * create cards) — on a page that pushes them (shelter tabs), history.back() would land on
		 * the previous query instead of the destination.
		 */
		keepOriginAcrossQuery?: boolean;
		/** Go back one history step whenever the user arrived from inside the app, not only from the destination page. */
		anyPrevious?: boolean;
		class?: string;
	} = $props();

	const destination = $derived(
		(fromParam ? safeInternalPath(page.url.searchParams.get('from')) : null) ?? href
	);

	let cameFrom = $state<string | null>(null);
	afterNavigate(({ from, to }) => {
		cameFrom = keepOriginAcrossQuery
			? nextCameFrom(cameFrom, from?.url?.pathname, to?.url?.pathname)
			: (from?.url?.pathname ?? null);
	});

	const restoresPreviousPage = $derived(
		restore && (anyPrevious ? cameFrom !== null : isSameDestination(cameFrom, destination))
	);

	function onclick(event: MouseEvent) {
		if (!restoresPreviousPage) return;
		if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
			return;
		}
		event.preventDefault();
		history.back();
	}
</script>

<Button
	variant="ghost"
	href={destination}
	{onclick}
	data-back-link=""
	class={cn('min-h-11 gap-2 self-start px-3 md:min-h-12', className)}
>
	<ArrowLeft aria-hidden="true" />
	{label}
</Button>
