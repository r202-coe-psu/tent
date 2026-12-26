<script lang="ts">
	import { page } from '$app/state';
	import { onMount, type Snippet } from 'svelte';
	import { pruneExpiredTickets } from '$lib/features/public-register';
	import PublicNavbar from '$lib/components/public-navbar.svelte';
	import PublicFooter from '$lib/components/public-footer.svelte';
	import type { LayoutData } from './$types';

	let { data, children }: { data: LayoutData; children?: Snippet } = $props();
	// Booking tickets leave this device after 30 days: drop expired ones whenever the public site
	// opens, not only when the booking page reads them (#1516).
	onMount(() => pruneExpiredTickets());
	// `/shelters` is one full viewport (#1419): the map fills the screen, so no footer under it.
	const isShelterSearch = $derived(
		page.url.pathname === '/shelters' || page.url.pathname === '/shelters/'
	);
	// Partner logos sit above the footer on the home page only (#1730).
	const isHome = $derived(page.url.pathname === '/');
	const isVolunteerPortal = $derived(
		page.url.pathname === '/volunteer/portal' ||
			page.url.pathname === '/volunteers/portal' ||
			page.url.pathname.startsWith('/volunteers/portal/')
	);
</script>

{#if isVolunteerPortal}
	{@render children?.()}
{:else}
	<!-- Keep the public registration form below the sticky navbar chrome. -->
	<div
		class="flex min-h-svh flex-col bg-muted/30 pb-[var(--testing-banner-height)] text-foreground antialiased"
		style="--registration-sticky-top: 4rem"
	>
		<PublicNavbar announcements={data.announcements} />
		<main class="flex-1">
			{@render children?.()}
		</main>
		{#if !isShelterSearch}
			<PublicFooter configData={data.configData} showPartners={isHome} />
		{/if}
	</div>
{/if}
