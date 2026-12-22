<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import { EVACUEE_PROFILE_I18N } from '$lib/features/people';
	import EvacueeProfilePage from '$lib/components/evacuee-profile-page.svelte';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';

	let { data } = $props();

	const t = $derived(getTranslation(EVACUEE_PROFILE_I18N, langState.current).page);
</script>

<svelte:head>
	<title>{t.documentTitle}</title>
</svelte:head>

<!-- ShelterNavbar is 52px whatever the root font size, but the layout variable counts it as 3.25rem. -->
<div
	class="contents"
	style="--profile-sticky-top: calc(var(--registration-sticky-top) - 3.25rem + 52px)"
>
	<EvacueeProfilePage evacueeId={data.id}>
		{#snippet backLink()}
			<button
				type="button"
				onclick={() => {
					const from = page.url.searchParams.get('from');
					goto(resolve((from?.trim() || '/onsite/people') as '/onsite/people'));
				}}
				class="inline-flex min-h-11 cursor-pointer items-center gap-1 self-start text-sm font-medium text-white/90 transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
			>
				<ArrowLeft class="size-4" />
				<span>{t.back}</span>
			</button>
		{/snippet}
	</EvacueeProfilePage>
</div>
