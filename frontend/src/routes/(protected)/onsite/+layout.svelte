<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import House from '@lucide/svelte/icons/house';
	import { STAFF_REGISTRATION_DESK_I18N } from '$lib/constants/i18n/staff-registration-desk';
	import type { LayoutProps } from './$types';
	import ShelterNavbar from '$lib/components/shelter-navbar.svelte';
	import { resolveOnsiteStation } from '$lib/features/portal';
	import { colors } from '$lib/tokens';
	import { STAFF_CHROME_I18N } from '$lib/constants/i18n/staff-chrome';
	import { langState } from '$lib/states/i18n.svelte';
	import { getTranslation } from '$lib/utils/i18n';

	let { children }: LayoutProps = $props();

	const station = $derived(resolveOnsiteStation(page.url.pathname));
	const tone = $derived(station ? colors.station[station.id] : null);
	const t = $derived(getTranslation(STAFF_CHROME_I18N, langState.current).onsite);
	const walkIn = $derived(getTranslation(STAFF_REGISTRATION_DESK_I18N, langState.current).walkIn);
	const plainChrome = $derived(page.url.pathname.replace(/\/+$/, '') === '/onsite/people/new');
	const stationLabel = $derived(
		station ? (langState.current === 'th' ? tone?.name : t.stationNames[station.id]) : ''
	);
	const stickyTop = $derived(plainChrome ? '7.25rem' : station ? '5.5rem' : '3.25rem');
</script>

<!--
	--registration-sticky-top: ShelterNavbar + station band when the page is a station
	(h-[52px] = 3.25rem, band = 2.25rem). Protected app bar is hidden on /onsite.
	Keep in sync if either height changes.
-->
<div
	class="flex w-full flex-1 flex-col items-stretch text-foreground {tone && !plainChrome
		? tone.canvas
		: 'bg-muted/30'}"
	style="--registration-sticky-top: {stickyTop}"
>
	<!-- z-40: above registration sticky chrome (spy nav z-30) so chips never cover the shelter bar -->
	<div class="sticky top-0 z-40">
		<ShelterNavbar />
		{#if station && plainChrome}
			<nav
				aria-label={stationLabel}
				class="flex h-16 min-h-16 items-center gap-2 border-b border-sidebar-border bg-card px-4 sm:px-6"
			>
				<House class="size-4 shrink-0 text-primary" aria-hidden="true" />
				<a
					href={resolve(station.path as '/')}
					class="shrink-0 rounded text-sm font-bold text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 focus-visible:outline-none"
				>
					{stationLabel}
				</a>
				<span class="text-sm font-bold text-muted-foreground" aria-hidden="true">/</span>
				<span class="truncate text-sm font-bold text-foreground" aria-current="page">
					{walkIn.heading}
				</span>
			</nav>
		{:else if station && tone}
			<div
				class="flex h-9 items-center justify-center gap-2 px-4 text-sm font-bold tracking-wide {tone.band}"
			>
				<span class="truncate"
					>{langState.current === 'th' ? tone.name : t.stationNames[station.id]}</span
				>
			</div>
		{/if}
	</div>
	<div class="w-full flex-1 flex-col">
		{@render children()}
	</div>
</div>
