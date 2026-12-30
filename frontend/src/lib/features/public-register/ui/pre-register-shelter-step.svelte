<script lang="ts">
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import Info from '@lucide/svelte/icons/info';
	import LocateFixed from '@lucide/svelte/icons/locate-fixed';
	import MapPin from '@lucide/svelte/icons/map-pin';
	import Search from '@lucide/svelte/icons/search';
	import X from '@lucide/svelte/icons/x';
	import { tick } from 'svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { langState } from '$lib/states/i18n.svelte';
	import { getTranslation } from '$lib/utils/i18n';
	import { REGISTRATION_WIZARD_I18N } from '$lib/constants/i18n';
	import { nextEnabledIndex, radioGroupKeyboard } from '$lib/utils/radio-group';
	import {
		distanceKm,
		listPublicShelters,
		toPublicShelterCard,
		type PublicShelterCardModel,
		type SearchOrigin
	} from '$lib/features/public-portal';
	import type { ShelterChoice } from '$lib/features/people';
	import { fetchShelterOccupancy } from '../data/public-register.api';
	import {
		SHELTER_SEARCH_DEBOUNCE_MS,
		highlightParts,
		isShelterFull,
		isShelterSearchQuery,
		pickableShelters,
		recommendShelters,
		visibleShelterCount
	} from '../domain/shelter-picker';

	type ShelterOption = PublicShelterCardModel & { available: number | null };
	type RankedOption = ShelterOption & { occupied: number | null; distanceKm: number | null };

	let {
		choice = $bindable<ShelterChoice>('unassigned'),
		selected,
		locked = false,
		unavailableNotice = null,
		showRequiredError = false,
		refusedFullCodes = [],
		onpick,
		onunassigned,
		onclear
	}: {
		choice?: ShelterChoice;
		selected: ShelterOption | null;
		locked?: boolean;
		unavailableNotice?: string | null;
		showRequiredError?: boolean;
		refusedFullCodes?: readonly string[];
		onpick: (shelter: ShelterOption) => void;
		onunassigned: () => void;
		onclear?: () => void;
	} = $props();

	const t = $derived(getTranslation(REGISTRATION_WIZARD_I18N, langState.current));
	const ids = $props.id();
	const listboxId = `${ids}-listbox`;
	const errorId = `${ids}-error`;
	const inputId = `${ids}-search`;

	let query = $state('');
	let results = $state.raw<RankedOption[]>([]);
	let searchStatus = $state<'idle' | 'loading' | 'done' | 'error'>('idle');
	let pages = $state(1);
	let activeIndex = $state(-1);
	let origin = $state<SearchOrigin | null>(null);
	let locationState = $state<'unknown' | 'granted' | 'denied'>('unknown');
	let retrySeq = $state(0);
	let browsing = $state(false);
	let recommended = $state.raw<RankedOption[]>([]);

	const showSearch = $derived(choice === 'specific' && !locked && (browsing || !selected));
	const shownCount = $derived(visibleShelterCount(results.length, pages));
	const shownResults = $derived(results.slice(0, shownCount));
	const requiredError = $derived(showRequiredError && choice === 'specific' && !selected);
	const recommendBy = $derived<'distance' | 'occupancy'>(origin ? 'distance' : 'occupancy');
	/** Options the keyboard walks: recommendations before a search, results after. */
	const listOptions = $derived(searchStatus === 'idle' ? recommended : shownResults);

	async function loadOptions(q: string, from: SearchOrigin | null): Promise<RankedOption[]> {
		const res = await listPublicShelters({
			...(q ? { q } : {}),
			...(from ? { lat: from.lat, lng: from.lng } : {})
		});
		const cards = pickableShelters((res?.shelters ?? []).map((item) => toPublicShelterCard(item)));
		const occupancy = await fetchShelterOccupancy(cards.map((card) => card.code)).catch(
			() => ({}) as Record<string, number | null>
		);
		return cards.map((card) => {
			const used = occupancy[card.code];
			const occupied = typeof used === 'number' ? used : null;
			return {
				...card,
				available: occupied === null ? null : Math.max(0, card.capacity - occupied),
				occupied,
				distanceKm: distanceKm(from, card.geo)
			};
		});
	}

	$effect(() => {
		if (!showSearch) return;
		const from = origin;
		const by = recommendBy;
		const refused = refusedFullCodes;
		let ignore = false;
		loadOptions('', from)
			.then((options) => {
				if (ignore) return;
				recommended = recommendShelters(options, by, refused);
				if (searchStatus === 'idle') activeIndex = -1;
			})
			.catch(() => {
				if (ignore) return;
				recommended = [];
				if (searchStatus === 'idle') activeIndex = -1;
			});
		return () => {
			ignore = true;
		};
	});

	$effect(() => {
		if (!showSearch) return;
		const q = query.trim();
		const from = origin;
		void retrySeq;
		if (!isShelterSearchQuery(q)) {
			results = [];
			searchStatus = 'idle';
			activeIndex = -1;
			return;
		}
		searchStatus = 'loading';
		let ignore = false;
		const timer = setTimeout(() => {
			void (async () => {
				try {
					const options = await loadOptions(q, from);
					if (ignore) return;
					results = options;
					pages = 1;
					activeIndex = -1;
					searchStatus = 'done';
				} catch {
					if (ignore) return;
					results = [];
					searchStatus = 'error';
				}
			})();
		}, SHELTER_SEARCH_DEBOUNCE_MS);
		return () => {
			ignore = true;
			clearTimeout(timer);
		};
	});

	function requestLocation() {
		if (typeof navigator === 'undefined' || !navigator.geolocation) {
			locationState = 'denied';
			return;
		}
		navigator.geolocation.getCurrentPosition(
			(position) => {
				origin = { lat: position.coords.latitude, lng: position.coords.longitude };
				locationState = 'granted';
			},
			() => {
				locationState = 'denied';
			},
			{ timeout: 10000, maximumAge: 300000 }
		);
	}

	function chooseUnassigned() {
		if (locked) return;
		choice = 'unassigned';
		browsing = false;
		onunassigned();
	}

	function chooseSpecific() {
		if (locked) return;
		choice = 'specific';
		browsing = !selected;
		if (locationState === 'unknown') requestLocation();
	}

	async function clearSelection() {
		browsing = true;
		onclear?.();
		await tick();
		document.getElementById(inputId)?.focus();
	}

	function pick(shelter: ShelterOption) {
		if (isShelterFull(shelter, refusedFullCodes)) return;
		browsing = false;
		query = '';
		onpick(shelter);
	}

	/** Code · capacity · district province · distance — the line under a shelter's name. */
	function shelterMeta(shelter: ShelterOption): string {
		return [
			shelter.code,
			shelter.capacity > 0 ? t.capacityTotal(shelter.capacity) : null,
			[shelter.district, shelter.province].filter(Boolean).join(' '),
			distanceText(shelter)
		]
			.filter(Boolean)
			.join(' · ');
	}

	function distanceText(shelter: ShelterOption): string | null {
		const km = distanceKm(origin, shelter.geo);
		return km === null ? null : t.distanceKm(km.toFixed(1));
	}

	function onSearchKeydown(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			event.preventDefault();
			const shelter = listOptions[activeIndex];
			if (shelter) pick(shelter);
			return;
		}
		if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
		if (listOptions.length === 0) return;
		event.preventDefault();
		activeIndex = nextEnabledIndex(
			listOptions.map((shelter) => isShelterFull(shelter, refusedFullCodes)),
			activeIndex,
			event.key === 'ArrowDown' ? 1 : -1
		);
	}
</script>

<div class="space-y-5" id="shelter-choice">
	<div>
		<h2 class="text-xl font-bold text-slate-900 sm:text-2xl">{t.stepShelter}</h2>
		<p class="mt-1 text-base text-slate-600">{t.shelterDesc}</p>
	</div>

	<div class="space-y-3" role="radiogroup" aria-label={t.shelterTitle} {@attach radioGroupKeyboard}>
		<button
			type="button"
			role="radio"
			aria-checked={choice === 'unassigned'}
			disabled={locked}
			onclick={chooseUnassigned}
			class="flex w-full items-start gap-3 rounded-xl border p-4 text-left transition-colors focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 {choice ===
			'unassigned'
				? 'border-domain-registration-strong bg-domain-registration-subtle'
				: 'border-slate-200/80 bg-white hover:border-domain-registration-border'}"
		>
			{@render radioDot(choice === 'unassigned')}
			<span class="min-w-0">
				<span class="flex flex-wrap items-center gap-2">
					<span class="text-base font-semibold text-slate-900">{t.shelterOptUnassigned}</span>
					<span
						class="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-xs font-semibold text-slate-600"
					>
						{t.shelterDefaultBadge}
					</span>
				</span>
				<span class="mt-0.5 block text-sm text-slate-600">{t.shelterOptUnassignedHint}</span>
			</span>
		</button>

		<div
			class="rounded-xl border p-4 transition-colors {requiredError
				? 'border-red-300 bg-white'
				: choice === 'specific'
					? 'border-domain-registration-strong bg-domain-registration-subtle'
					: 'border-slate-200/80 bg-white'}"
		>
			<button
				type="button"
				role="radio"
				aria-checked={choice === 'specific'}
				aria-describedby={requiredError ? errorId : undefined}
				disabled={locked && choice !== 'specific'}
				onclick={chooseSpecific}
				class="flex w-full items-start gap-3 rounded-lg text-left focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 focus-visible:outline-none"
			>
				{@render radioDot(choice === 'specific')}
				<span class="min-w-0">
					<span class="block text-base font-semibold text-slate-900">{t.shelterOptSpecific}</span>
					<span class="mt-0.5 block text-sm text-slate-600">{t.shelterOptSpecificHint}</span>
				</span>
			</button>

			{#if choice === 'specific'}
				<div class="mt-4 space-y-3 pl-8">
					{#if unavailableNotice && !selected}
						<p
							class="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
							role="status"
							data-testid="shelter-unavailable"
						>
							<CircleAlert class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
							{unavailableNotice}
						</p>
					{/if}
					{#if selected && !showSearch}
						<div
							class="flex items-start justify-between gap-2 rounded-xl border border-slate-200/80 bg-white p-3 shadow-2xs"
							data-testid="shelter-picked"
						>
							<div class="min-w-0">
								<p class="text-xs font-semibold text-slate-500">{t.shelterSelected}</p>
								<p class="text-base font-semibold text-slate-900">{selected.name}</p>
								<p class="text-sm text-slate-600">{shelterMeta(selected)}</p>
								{#if selected.available !== null}
									{@render capacityBadge(selected)}
								{/if}
							</div>
							{#if !locked}
								<button
									type="button"
									class="-mt-1 -mr-1 flex size-11 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:outline-none"
									data-testid="shelter-change"
									onclick={clearSelection}
								>
									<X class="size-5" aria-hidden="true" />
									<span class="sr-only">{t.shelterChange}</span>
								</button>
							{/if}
						</div>
					{:else if showSearch}
						<div class="flex flex-wrap items-center justify-between gap-2">
							<Label for={inputId} class="text-sm font-semibold text-slate-700">
								{t.shelterSearchLabel}
							</Label>
							<span class="text-xs font-semibold text-slate-500">
								{locationState === 'granted' ? t.shelterSortNearby : t.shelterSortName}
							</span>
						</div>
						<div class="relative">
							<Search
								class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400"
								aria-hidden="true"
							/>
							<Input
								id={inputId}
								type="search"
								autocomplete="off"
								role="combobox"
								aria-expanded={listOptions.length > 0}
								aria-controls={listboxId}
								aria-autocomplete="list"
								aria-activedescendant={activeIndex >= 0 ? `${listboxId}-${activeIndex}` : undefined}
								placeholder={t.shelterSearchPlaceholder}
								bind:value={query}
								onkeydown={onSearchKeydown}
								class="h-12 pr-12 pl-9 text-base"
							/>
							{#if query}
								<button
									type="button"
									class="absolute top-1/2 right-1 flex size-11 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:outline-none"
									onclick={() => (query = '')}
								>
									<X class="size-4" aria-hidden="true" />
									<span class="sr-only">{t.shelterClearSearch}</span>
								</button>
							{/if}
						</div>

						{#if locationState === 'denied'}
							<div
								class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50 p-3 text-sm text-slate-700"
							>
								<span class="flex items-center gap-2">
									<LocateFixed class="size-4 shrink-0 text-slate-500" aria-hidden="true" />
									{t.shelterEnableLocation}
								</span>
								<Button type="button" variant="outline" class="min-h-11" onclick={requestLocation}>
									{t.shelterAllowLocation}
								</Button>
							</div>
						{/if}

						{#if searchStatus === 'idle'}
							{#if recommended.length > 0}
								<div class="space-y-2" data-testid="shelter-recommended">
									<p class="text-sm font-semibold text-slate-700">
										{recommendBy === 'distance'
											? t.shelterRecommendedNearby
											: t.shelterRecommendedBusiest}
									</p>
									<ul
										id={listboxId}
										role="listbox"
										aria-label={t.shelterRecommendedLabel}
										class="space-y-2"
									>
										{#each recommended as shelter, index (shelter.code)}
											{@render optionRow(shelter, index)}
										{/each}
									</ul>
								</div>
							{/if}
							<p class="text-sm text-slate-500">{t.shelterSearchMinChars}</p>
						{:else if searchStatus === 'loading'}
							<div role="status" aria-live="polite" class="space-y-2">
								<span class="sr-only">{t.shelterSearching}</span>
								<p class="text-sm text-slate-500" aria-hidden="true">{t.shelterSearching}</p>
								{#each [0, 1, 2] as row (row)}
									<div class="h-14 animate-pulse rounded-xl bg-slate-100"></div>
								{/each}
							</div>
						{:else if searchStatus === 'error'}
							<div
								role="alert"
								class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900"
							>
								<span class="flex items-center gap-2">
									<CircleAlert class="size-4 shrink-0" aria-hidden="true" />
									{t.shelterSearchFailed}
								</span>
								<Button
									type="button"
									variant="outline"
									class="min-h-11"
									onclick={() => (retrySeq += 1)}
								>
									{t.retry}
								</Button>
							</div>
						{:else if results.length === 0}
							<div class="space-y-2 rounded-xl border border-slate-200/80 bg-white p-4 text-center">
								<p class="text-base font-semibold text-slate-900">
									{t.shelterNoResults(query.trim())}
								</p>
								<p class="text-sm text-slate-600">{t.shelterNoResultsHint}</p>
								<Button type="button" variant="outline" class="min-h-11" onclick={chooseUnassigned}>
									{t.shelterUseUnassignedInstead}
								</Button>
							</div>
						{:else}
							<ul id={listboxId} role="listbox" aria-label={t.shelterSearchLabel} class="space-y-2">
								{#each shownResults as shelter, index (shelter.code)}
									{@render optionRow(shelter, index)}
								{/each}
							</ul>
							<div class="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-500">
								<span
									>{t.shelterResultsFooter(results.length)} · {t.shelterShowing(shownCount)}</span
								>
								{#if shownCount < results.length}
									<Button
										type="button"
										variant="outline"
										class="min-h-11"
										onclick={() => (pages += 1)}
									>
										{t.shelterLoadMore}
									</Button>
								{/if}
							</div>
						{/if}
					{/if}
				</div>
			{/if}
		</div>

		{#if requiredError}
			<p
				id={errorId}
				class="flex items-center gap-1.5 text-sm font-semibold text-red-700"
				role="alert"
			>
				<CircleAlert class="size-4 shrink-0" aria-hidden="true" />
				{t.shelterRequired}
			</p>
		{/if}
	</div>

	<p
		class="flex items-start gap-2 rounded-xl border border-slate-200/80 bg-slate-50 p-3 text-sm text-slate-600"
	>
		<Info class="mt-0.5 size-4 shrink-0 text-slate-500" aria-hidden="true" />
		{t.shelterNotice}
	</p>
</div>

{#snippet radioDot(checked: boolean)}
	<span
		class="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border-2 {checked
			? 'border-domain-registration-strong'
			: 'border-slate-300'}"
		aria-hidden="true"
	>
		{#if checked}
			<span class="size-2.5 rounded-full bg-domain-registration-strong"></span>
		{/if}
	</span>
{/snippet}

{#snippet capacityBadge(shelter: ShelterOption)}
	<span
		class="mt-1 inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-900 tabular-nums"
	>
		<MapPin class="size-3.5" aria-hidden="true" />
		{t.capacityFree(shelter.available ?? 0)}
	</span>
{/snippet}

{#snippet highlighted(text: string)}
	{#each highlightParts(text, query) as part, index (index)}
		{#if part.match}
			<mark class="rounded bg-amber-100 px-0.5 text-inherit">{part.text}</mark>
		{:else}
			{part.text}
		{/if}
	{/each}
{/snippet}

{#snippet optionRow(shelter: RankedOption, index: number)}
	{@const full = isShelterFull(shelter, refusedFullCodes)}
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<li
		id="{listboxId}-{index}"
		role="option"
		aria-selected={activeIndex === index}
		aria-disabled={full || undefined}
		class="flex min-h-14 items-start justify-between gap-3 rounded-xl border bg-white px-3 py-2.5 {full
			? 'cursor-not-allowed border-slate-200 opacity-70'
			: activeIndex === index
				? 'cursor-pointer border-domain-registration-strong'
				: 'cursor-pointer border-slate-200/80 hover:border-domain-registration-border'}"
		onclick={() => pick(shelter)}
	>
		<span class="min-w-0">
			<span class="block text-base font-semibold text-slate-900"
				>{#if searchStatus === 'done'}{@render highlighted(
						shelter.name
					)}{:else}{shelter.name}{/if}</span
			>
			<span class="block text-sm text-slate-600">{shelterMeta(shelter)}</span>
		</span>
		{#if full}
			<span
				class="inline-flex shrink-0 items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-900"
			>
				<CircleAlert class="size-3.5" aria-hidden="true" />
				{t.shelterFull}
			</span>
		{:else if shelter.available !== null}
			{@render capacityBadge(shelter)}
		{/if}
	</li>
{/snippet}
