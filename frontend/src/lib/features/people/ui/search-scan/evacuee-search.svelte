<script lang="ts">
	import Search from '@lucide/svelte/icons/search';
	import UserPlus from '@lucide/svelte/icons/user-plus';
	import Check from '@lucide/svelte/icons/check';
	import Loader2 from '@lucide/svelte/icons/loader-2';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as Alert from '$lib/components/ui/alert/index.js';
	import {
		isAwaitingReportIn,
		useSearchEvacuees,
		STATUS_LABELS,
		formatPersonName
	} from '$lib/features/people';
	import { getTranslation } from '$lib/utils/i18n';
	import { languageStore } from '$lib/stores/language.svelte';
	import { EVACUEE_SEARCH_I18N } from '../_constants/evacuee-search.i18n';

	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Cpu from '@lucide/svelte/icons/cpu';
	import type { Evacuee } from '$lib/features/people';

	let {
		onNext,
		onSelectDraft
	}: {
		onNext: () => void;
		onSelectDraft?: (evacuee: Evacuee) => void;
	} = $props();

	const t = $derived(getTranslation(EVACUEE_SEARCH_I18N, languageStore.current));

	let query = $state('');
	let debouncedQuery = $state('');

	let debounceTimer: ReturnType<typeof setTimeout>;

	$effect(() => {
		const q = query.trim();
		clearTimeout(debounceTimer);
		if (!q) {
			debouncedQuery = '';
			return;
		}
		debounceTimer = setTimeout(() => {
			debouncedQuery = q;
		}, 300);
		return () => clearTimeout(debounceTimer);
	});

	function safeQuery<T>(fn: () => T, fallback: T): T {
		try {
			return fn();
		} catch {
			return fallback;
		}
	}

	const searchQuery = safeQuery(
		() =>
			useSearchEvacuees(
				() => debouncedQuery,
				() => !!debouncedQuery
			),
		{ data: [], isFetching: false } as unknown as ReturnType<typeof useSearchEvacuees>
	);

	const searchResults = $derived(searchQuery.data ?? []);
	const isSearching = $derived(searchQuery.isFetching && !!debouncedQuery);
	const hasSearched = $derived(
		!!debouncedQuery && !searchQuery.isFetching && searchQuery.data !== undefined
	);

	function viewEvacueeDetail(id: string) {
		goto(resolve(`/onsite/people/evacuee-profile-view/${id}`));
	}
</script>

<div class="w-full space-y-4">
	<div class="space-y-3">
		<div class="relative">
			{#if isSearching}
				<Loader2
					class="absolute top-1/2 left-3 h-5 w-5 -translate-y-1/2 animate-spin text-muted-foreground"
				/>
			{:else}
				<Search class="absolute top-1/2 left-3 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
			{/if}
			<Input
				type="text"
				placeholder={t.placeholder}
				bind:value={query}
				class="h-12 border-transparent bg-muted/50 pl-10 focus-visible:border-primary"
			/>
		</div>

		<Button
			type="button"
			variant="outline"
			class="flex h-12 w-full items-center justify-center gap-2 border-[#0C2D4E] text-base font-medium text-[#0C2D4E] hover:bg-[#0C2D4E]/10"
			onclick={onNext}
		>
			<UserPlus class="h-5 w-5" />
			{t.btnNewRegister}
		</Button>
	</div>

	{#if isSearching}
		<div class="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
			<Loader2 class="h-4 w-4 animate-spin" />
			{t.searching}
		</div>
	{:else if searchQuery.isError}
		<Alert.Root variant="destructive" class="border-destructive/40 bg-destructive/5">
			<CircleAlert class="size-4" />
			<Alert.Title class="font-semibold">{t.errorTitle}</Alert.Title>
			<Alert.Description class="space-y-3">
				<p>{t.errorDesc}</p>
				<Button type="button" variant="outline" size="sm" onclick={() => searchQuery.refetch()}>
					{t.retry}
				</Button>
			</Alert.Description>
		</Alert.Root>
	{:else if hasSearched}
		{#if searchResults.length > 0}
			<div class="space-y-3">
				<div class="flex items-center gap-2">
					<Check class="h-5 w-5 text-green-600" />
					<h3 class="font-bold text-green-800">{t.foundTitle(searchResults.length)}</h3>
				</div>

				<div class="space-y-2.5">
					{#each searchResults as evacuee (evacuee._id)}
						{@const isPreReg = isAwaitingReportIn(evacuee.current_stay.status)}
						{@const regVia = evacuee.registered_via}

						{#if isPreReg}
							{@const isKiosk = regVia === 'kiosk' || !!evacuee.card_snapshot}
							{@const isWeb = regVia === 'web'}
							{@const isBackoffice = regVia === 'backoffice'}

							<div
								class={`flex flex-col gap-3 rounded-xl border p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between ${
									isKiosk
										? 'border-amber-300 bg-amber-50/80 dark:border-amber-700 dark:bg-amber-950/30'
										: isWeb
											? 'border-purple-300 bg-purple-50/70 dark:border-purple-800 dark:bg-purple-950/30'
											: isBackoffice
												? 'border-indigo-300 bg-indigo-50/70 dark:border-indigo-800 dark:bg-indigo-950/30'
												: 'border-blue-300 bg-blue-50/70 dark:border-blue-800 dark:bg-blue-950/30'
								}`}
							>
								<div class="flex items-start gap-3">
									<div
										class={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl shadow-sm ${
											isKiosk
												? 'bg-amber-500 text-slate-950'
												: isWeb
													? 'bg-purple-600 text-white'
													: isBackoffice
														? 'bg-indigo-600 text-white'
														: 'bg-blue-600 text-white'
										}`}
									>
										{#if isKiosk}
											<Cpu class="h-5 w-5 stroke-[2.5]" />
										{:else if isWeb}
											<Sparkles class="h-5 w-5" />
										{:else}
											<UserPlus class="h-5 w-5" />
										{/if}
									</div>
									<div class="min-w-0">
										<div class="flex flex-wrap items-center gap-2">
											<p
												class={`font-bold ${
													isKiosk
														? 'text-amber-950 dark:text-amber-100'
														: isWeb
															? 'text-purple-950 dark:text-purple-100'
															: isBackoffice
																? 'text-indigo-950 dark:text-indigo-100'
																: 'text-blue-950 dark:text-blue-100'
												}`}
											>
												{formatPersonName(evacuee)}
											</p>
											<span
												class={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
													isKiosk
														? 'bg-amber-200/90 font-bold text-amber-900 dark:bg-amber-900/60 dark:text-amber-200'
														: isWeb
															? 'bg-purple-200/80 text-purple-800 dark:bg-purple-900/60 dark:text-purple-300'
															: isBackoffice
																? 'bg-indigo-200/80 text-indigo-800 dark:bg-indigo-900/60 dark:text-indigo-300'
																: 'bg-blue-200/80 text-blue-800 dark:bg-blue-900/60 dark:text-blue-300'
												}`}
											>
												{#if isKiosk}
													<Sparkles class="h-3 w-3" />
													🪪 สแกนบัตร Kiosk (รอคัดกรอง)
												{:else if isWeb}
													🌐 จองล่วงหน้า (Web)
												{:else if isBackoffice}
													💻 ลงทะเบียนล่วงหน้า (Backoffice)
												{:else if regVia === 'import'}
													📥 นำเข้าจากไฟล์
												{:else if regVia === 'paper'}
													📝 เอกสารกระดาษ
												{:else if regVia === 'api'}
													🏢 จองจาก EOC
												{:else if evacuee.current_stay.status === 'reserved'}
													🏢 {STATUS_LABELS.reserved}
												{:else}
													🏢 ลงทะเบียนล่วงหน้า (Staff)
												{/if}
											</span>
										</div>
										<p
											class={`mt-0.5 text-xs ${
												isKiosk
													? 'font-mono text-amber-900/80 dark:text-amber-300/80'
													: isWeb
														? 'text-purple-800/80 dark:text-purple-300/80'
														: isBackoffice
															? 'text-indigo-800/80 dark:text-indigo-300/80'
															: 'text-blue-800/80 dark:text-blue-300/80'
											}`}
										>
											{#if evacuee.person_id?.number}
												เลขบัตร: {evacuee.person_id.number}
											{/if}
											{#if evacuee.phone}
												· เบอร์โทร: {evacuee.phone}
											{/if}
											{#if evacuee.card_snapshot?.station_name}
												· จุดสแกน: {evacuee.card_snapshot.station_name}
											{/if}
										</p>
									</div>
								</div>
								<Button
									type="button"
									class={`h-11 w-full shrink-0 gap-1.5 font-semibold text-white shadow sm:h-9 sm:w-auto ${
										isKiosk
											? 'bg-amber-600 hover:bg-amber-700'
											: isWeb
												? 'bg-purple-700 hover:bg-purple-800'
												: isBackoffice
													? 'bg-indigo-700 hover:bg-indigo-800'
													: 'bg-blue-700 hover:bg-blue-800'
									}`}
									onclick={() => (onSelectDraft ? onSelectDraft(evacuee) : onNext())}
								>
									<span>ดำเนินการคัดกรองและรับเข้าพัก</span>
								</Button>
							</div>
						{:else}
							<!-- Regular Active / Other Status Evacuee Card -->
							<div
								class="flex flex-col gap-3 rounded-lg border border-green-200 bg-[#F0FDF4] px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-green-800 dark:bg-green-950/20"
							>
								<div class="min-w-0">
									<p class="truncate font-semibold text-green-900 dark:text-green-100">
										{formatPersonName(evacuee)}
									</p>
									<p class="text-xs text-green-700 dark:text-green-300">
										{t.statusLabel}
										{(t.statusLabels as Record<string, string>)[evacuee.current_stay.status] ??
											(STATUS_LABELS as Record<string, string>)[evacuee.current_stay.status] ??
											evacuee.current_stay.status}
										{#if evacuee.phone}
											· {evacuee.phone}
										{/if}
									</p>
								</div>
								<Button
									type="button"
									size="sm"
									class="h-11 w-full shrink-0 bg-domain-registration-strong font-semibold text-white hover:bg-domain-registration-text sm:h-9 sm:w-auto"
									onclick={() => viewEvacueeDetail(evacuee._id)}
								>
									{t.btnViewEdit}
								</Button>
							</div>
						{/if}
					{/each}
				</div>

				<Button
					type="button"
					variant="outline"
					class="h-12 w-full rounded-lg border border-green-200 bg-white font-semibold text-green-700 hover:bg-green-50"
					onclick={onNext}
				>
					<UserPlus class="h-4 w-4" />
					{t.btnRegisterInstead}
				</Button>
			</div>
		{:else}
			<div class="space-y-3 rounded-xl border border-blue-100 bg-[#F4F8FA] p-4">
				<h3 class="text-base font-bold text-[#0C2D4E]">{t.notFoundTitle}</h3>
				<p class="text-sm text-[#0C2D4E]/80">
					{t.notFoundDesc}
				</p>
				<Button
					type="button"
					class="h-12 w-full bg-[#0C2D4E] text-white hover:bg-[#0A2647]"
					onclick={onNext}
				>
					{t.btnNewRegister}
				</Button>
			</div>
		{/if}
	{/if}
</div>
