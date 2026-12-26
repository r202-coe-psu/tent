<script lang="ts">
	import Search from '@lucide/svelte/icons/search';
	import MapPin from '@lucide/svelte/icons/map-pin';
	import Clock from '@lucide/svelte/icons/clock';
	import CheckCircle from '@lucide/svelte/icons/check-circle';
	import Button from '$lib/components/ui/button/button.svelte';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import {
		clearConfirmedSearchConsent,
		familySearch,
		getConfirmedSearchConsent,
		normalizeFamilySearchQuery,
		PublicApiError,
		SearchConsentDialog,
		storeConfirmedSearchConsent,
		searchResultKey,
		validateFamilySearchQuery,
		PublicPageShell,
		ShelterClosedBadge,
		StayStatusChip,
		type FamilySearchResult,
		type SearchConsent
	} from '$lib/features/public-portal';

	import { getTranslation } from '$lib/utils/i18n';
	import { formatThaiDateTime } from '$lib/utils/date';
	import { PUBLIC_SEARCH_I18N } from '$lib/constants/i18n';
	import { langState } from '$lib/states/i18n.svelte';

	let query = $state('');
	let isLoading = $state(false);
	let results = $state<FamilySearchResult[] | null>(null);
	let error = $state('');
	/** Input guidance (fixable by the user) is a hint, not a failure. */
	let isHint = $state(false);

	let currentPage = $state(1);
	const itemsPerPage = 5;

	const t = $derived(getTranslation(PUBLIC_SEARCH_I18N, langState.current));

	let paginatedResults = $derived(
		results ? results.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage) : null
	);
	let totalPages = $derived(results ? Math.ceil(results.length / itemsPerPage) : 0);

	onMount(() => {
		const q = page.url.searchParams.get('q');
		if (q) {
			query = q;
			requestSearch();
		}
	});

	let consentOpen = $state(false);

	/** CR-231 FR-2: validate first, then ask for consent only when the session has none. */
	function requestSearch() {
		const issue = validateFamilySearchQuery(query);
		if (issue) {
			error =
				issue === 'tooShort'
					? t.errorMinChars
					: issue === 'tooManyWords'
						? t.errorTooManyWords
						: issue === 'tooLong'
							? t.errorTooLong
							: t.errorIncompletePhone;
			isHint = true;
			return;
		}
		const consent = getConfirmedSearchConsent();
		if (consent) void runSearch(consent);
		else consentOpen = true;
	}

	function confirmConsent(consent: SearchConsent) {
		storeConfirmedSearchConsent(consent);
		consentOpen = false;
		void runSearch(consent);
	}

	async function runSearch(consent: SearchConsent) {
		isLoading = true;
		error = '';
		isHint = false;
		results = null;

		try {
			const data = await familySearch(normalizeFamilySearchQuery(query), consent);
			results = data.results;
			currentPage = 1;
		} catch (e) {
			if (!(e instanceof PublicApiError)) {
				error = t.errorConnect;
			} else if (e.kind === 'validation') {
				error = t.errorIncompletePhone;
				isHint = true;
				// The query passed client validation, so a 422 here may be a stale/rejected consent
				// (e.g. an old cached bundle): drop it and ask again instead of looping on 422.
				clearConfirmedSearchConsent();
				consentOpen = true;
			} else if (e.kind === 'rateLimited') {
				error = t.errorRateLimited;
			} else if (e.kind === 'unavailable') {
				error = t.errorUnavailable;
			} else {
				error = t.errorGeneric;
			}
		} finally {
			isLoading = false;
		}
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Enter') requestSearch();
	}

	function formatDateTime(isoString: string) {
		if (!isoString) return t.notSpecifiedTime;
		return formatThaiDateTime(isoString);
	}

	// function genderLabel(gender: string | null | undefined) {
	// 	if (gender === 'male') return t.genderMale;
	// 	if (gender === 'female') return t.genderFemale;
	// 	return t.genderOther;
	// }
</script>

<svelte:head>
	<title>{t.pageTitle}</title>
</svelte:head>

<PublicPageShell maxWidth="max-w-7xl" class="space-y-8 lg:px-8">
	<!-- <PublicHeroMetrics
		title={t.heroTitle}
		description={t.heroDesc}
		badgeText={t.heroBadge}
		badgeIcon={Search}
		showLivePing={false}
		bgClass="bg-primary-dark"
		showSearch={false}
	/> -->

	<!-- Search Box -->
	<div class="rounded-2xl border border-border bg-card p-6 shadow-sm">
		<h2 class="mb-2 text-center text-xl font-bold">{t.searchBoxTitle}</h2>
		<p class="mb-6 text-center text-sm text-muted-foreground">
			{t.searchBoxDesc}
		</p>

		<!-- Input -->
		<div class="flex flex-col gap-3 sm:flex-row">
			<div
				class="relative flex flex-1 items-center gap-3 rounded-xl border border-border bg-muted/50 px-4"
			>
				<Search class="h-5 w-5 text-muted-foreground/80" />
				<input
					type="text"
					bind:value={query}
					onkeydown={handleKeydown}
					placeholder={t.searchPlaceholder}
					class="h-12 w-full bg-transparent outline-none"
				/>
			</div>
			<Button
				onclick={requestSearch}
				disabled={isLoading}
				class="h-12 min-w-30 rounded-xl bg-primary text-white hover:bg-primary-dark"
			>
				{#if isLoading}
					{t.searchingBtn}
				{:else}
					{t.searchBtn}
				{/if}
			</Button>
		</div>

		{#if error}
			<p
				class="mt-3 text-center text-sm {isHint ? 'text-muted-foreground' : 'text-danger'}"
				role={isHint ? 'status' : 'alert'}
			>
				{error}
			</p>
		{/if}
	</div>

	<!-- Results -->
	{#if results !== null}
		{#if results.length > 0}
			<div>
				<div
					class="mb-4 flex items-center gap-2 rounded-lg bg-muted p-3 text-sm font-semibold text-foreground/90"
				>
					<CheckCircle class="h-5 w-5 text-primary" />
					{t.foundResults}
					{results.length}
					{t.itemsCount}
				</div>

				<div class="flex flex-col gap-6">
					{#each paginatedResults ?? [] as person, i (searchResultKey(person, (currentPage - 1) * itemsPerPage + i))}
						<!-- Check-out overwrites `current_stay.since`, so `checked_in_at` is then the leave time. -->
						{@const left = person.status === 'checked_out'}
						<div class="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
							<!-- Card Header -->
							<div
								class="items-start justify-between space-y-1 border-b border-border/50 p-5 md:flex"
							>
								<div>
									<h3 class="text-xl font-bold text-foreground">
										{person.name || t.unnamed}
									</h3>
									<!-- <div class="mt-2 gap-4 text-sm text-muted-foreground md:flex">
										<p>ID: <span class="font-mono">{person.national_id || '-'}</span></p>
										<p>{t.genderPrefix} {genderLabel(person.gender)}</p>
									</div> -->
								</div>

								<!-- Real stay status, labelled exactly as the backoffice labels it (CR-080). -->
								<StayStatusChip status={person.status} />
							</div>

							<!-- Card Body -->
							<div class="grid grid-cols-1 gap-6 bg-muted/50 p-5 sm:grid-cols-2">
								<div class="flex gap-3">
									<MapPin class="mt-0.5 h-5 w-5 text-muted-foreground/80" />
									<div>
										<div class="text-xs text-muted-foreground">
											{left ? t.lastStayedAt : t.stayingAt}
										</div>
										<div class="flex flex-wrap items-center gap-2">
											<span class="font-medium text-foreground">{person.shelter_name || '-'}</span>
											<ShelterClosedBadge shelterStatus={person.shelter_status} />
										</div>
										{#if person.shelter_address}
											<div class="mt-0.5 text-xs text-muted-foreground">
												{person.shelter_address}
											</div>
										{/if}
									</div>
								</div>
								<div class="flex gap-3">
									<Clock class="mt-0.5 h-5 w-5 text-muted-foreground/80" />
									<div>
										<div class="text-xs text-muted-foreground">
											{left ? t.checkoutTime : t.checkinTime}
										</div>
										<div class="font-medium text-foreground">
											{person.checked_in_at ? formatDateTime(person.checked_in_at) : '-'}
										</div>
									</div>
								</div>
							</div>
						</div>
					{/each}
				</div>

				<!-- Pagination -->
				{#if totalPages > 1}
					<div class="mt-8 flex items-center justify-center gap-4">
						<Button
							variant="outline"
							disabled={currentPage === 1}
							onclick={() => currentPage--}
							class="rounded-lg"
						>
							{t.prevBtn}
						</Button>
						<span class="text-sm font-bold text-muted-foreground">
							{t.page}
							{currentPage}
							{t.of}
							{totalPages}
						</span>
						<Button
							variant="outline"
							disabled={currentPage === totalPages}
							onclick={() => currentPage++}
							class="rounded-lg"
						>
							{t.nextBtn}
						</Button>
					</div>
				{/if}
			</div>
		{:else}
			<div
				class="rounded-2xl border border-dashed border-border bg-muted/50 p-12 text-center text-muted-foreground"
			>
				<div
					class="mx-auto mb-4 flex size-20 items-center justify-center rounded-full bg-card p-4 shadow-sm"
				>
					<Search class="size-10 text-muted-foreground" />
				</div>
				<h3 class="mb-2 text-lg font-bold text-foreground/90">{t.noResultsTitle}</h3>
				<p class="text-sm">{t.noResultsDesc}</p>
			</div>
		{/if}
	{:else}
		<div
			class="rounded-2xl border border-dashed border-border bg-muted/50 p-12 text-center text-muted-foreground"
		>
			<div
				class="mx-auto mb-4 flex size-20 items-center justify-center rounded-full bg-card p-4 shadow-sm"
			>
				<Search class="size-10 text-muted-foreground" />
			</div>
			<h3 class="mb-2 text-lg font-bold text-foreground/90">{t.startSearchTitle}</h3>
			<p class="text-sm">
				{t.startSearchDesc}
			</p>
		</div>
	{/if}
</PublicPageShell>

<SearchConsentDialog bind:open={consentOpen} onconfirm={confirmConsent} />
