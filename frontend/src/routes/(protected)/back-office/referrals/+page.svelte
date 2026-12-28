<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { buttonVariants } from '$lib/components/ui/button/index.js';
	import Plus from '@lucide/svelte/icons/plus';

	import {
		useReferralPages,
		ReferralList,
		buildReferralListHref,
		parseReferralListParams,
		referralCreatePath,
		referralListTypeOptions,
		referralChannelFilterApplies,
		referralTypesForRoles,
		type DispatchMode,
		type ReferralDirectionFilter,
		type ReferralStatus,
		type ReferralType
	} from '$lib/features/referrals';
	import { authStore } from '$lib/stores/auth.svelte';
	import { getShelterCode } from '$lib/db/shelter';

	// Tab, status, type, channel, search and page live in the URL so back, refresh and share keep them.
	const params = $derived(parseReferralListParams(page.url.searchParams));

	// SA / SM filter hospital / transfer (resource is M6's); medical_staff get no type filter.
	const typeOptions = $derived(
		referralListTypeOptions(referralTypesForRoles(authStore.user?.roles ?? [], getShelterCode()))
	);

	// A channel left in the URL from the hospital type is ignored once another type is picked.
	const channelApplies = $derived(referralChannelFilterApplies(params.referralType, typeOptions));

	let listSection = $state<HTMLElement>();

	// Filters replace the history entry; page turns push one so browser back steps to the previous
	// page, scroll to the top and move focus to the list so keyboard users start at its first row
	// instead of on the pager button at the bottom.
	async function updateParams(next: Partial<typeof params>, { pageTurn = false } = {}) {
		await goto(buildReferralListHref({ ...params, ...next }), {
			replaceState: !pageTurn,
			keepFocus: true,
			noScroll: !pageTurn
		});
		if (pageTurn) listSection?.focus({ preventScroll: true });
	}

	const listQuery = useReferralPages(() => ({
		direction: params.direction,
		status: params.status === 'all' ? undefined : params.status,
		referralType: params.referralType === 'all' ? undefined : params.referralType,
		dispatchMode: channelApplies && params.channel !== 'all' ? params.channel : undefined
	}));
	// One API page per screen; pages already fetched stay cached so "previous" needs no refetch.
	const pages = $derived(listQuery.data?.pages ?? []);
	// A cold load (refresh) has no bookmarks yet, so `?page=N` clamps to the last fetched page.
	const pageIndex = $derived(Math.max(0, Math.min(params.page, pages.length) - 1));
	const referrals = $derived(pages[pageIndex]?.items ?? []);
	const hasNext = $derived(pageIndex < pages.length - 1 || listQuery.hasNextPage);

	// Cursor paging cannot jump to page N, so a stale `?page=` (refresh, shared link) is rewritten
	// to the page actually shown instead of leaving the URL and the footer disagreeing.
	$effect(() => {
		if (listQuery.isSuccess && !listQuery.isFetching && params.page > pages.length) {
			void updateParams({ page: pages.length });
		}
	});

	async function goNext() {
		// Snapshot before the await: if the tab, status or page changed mid-fetch, stay where the user is.
		const from = params;
		const nextPage = pageIndex + 2; // 0-based index → 1-based number of the following page
		if (pageIndex >= pages.length - 1) {
			const res = await listQuery.fetchNextPage();
			if (res.isFetchNextPageError) return;
		}
		if (
			params.direction !== from.direction ||
			params.status !== from.status ||
			params.referralType !== from.referralType ||
			params.channel !== from.channel ||
			params.page !== from.page
		) {
			return;
		}
		void updateParams({ page: nextPage }, { pageTurn: true });
	}
</script>

<div
	class="flex flex-col justify-between gap-4 border-b border-border/60 pb-5 sm:flex-row sm:items-center"
>
	<div class="min-w-0 flex-1 space-y-1">
		<h1 class="text-2xl leading-snug font-bold tracking-tight text-slate-900 md:text-3xl">
			ระบบส่งต่อผู้เข้าพัก
		</h1>
		<p class="text-sm text-muted-foreground">
			ส่งผู้ป่วยไปโรงพยาบาล และย้ายผู้เข้าพักไปศูนย์อื่น —
			คำขอย้ายศูนย์จะปรากฏที่ศูนย์ปลายทางหลังกดส่ง และย้ายผู้เข้าพักเมื่อปลายทางตอบรับเท่านั้น
		</p>
	</div>

	<a
		href={referralCreatePath()}
		class={buttonVariants({ class: 'h-11 shrink-0 gap-2 font-semibold shadow-sm' })}
	>
		<Plus class="h-4.5 w-4.5" aria-hidden="true" />
		สร้างรายการส่งต่อ
	</a>
</div>

<section
	bind:this={listSection}
	tabindex="-1"
	aria-label="รายการส่งตัวทั้งหมด"
	class="space-y-3 outline-none"
>
	<ReferralList
		{referrals}
		direction={params.direction}
		onDirectionChange={(next: ReferralDirectionFilter) =>
			updateParams({ direction: next, page: 1 })}
		status={params.status}
		onStatusChange={(next: 'all' | ReferralStatus) => updateParams({ status: next, page: 1 })}
		referralType={params.referralType}
		{typeOptions}
		onReferralTypeChange={(next: 'all' | ReferralType) =>
			updateParams({
				referralType: next,
				// D-11: a type change always resets the channel, so a hidden stale one is not revived.
				channel: 'all',
				page: 1
			})}
		channel={params.channel}
		onChannelChange={(next: 'all' | DispatchMode) => updateParams({ channel: next, page: 1 })}
		search={params.q}
		onSearchChange={(next) => updateParams({ q: next })}
		isLoading={listQuery.isPending}
		isError={listQuery.isError && referrals.length === 0}
		onRetry={() => listQuery.refetch()}
		page={pageIndex + 1}
		hasPrev={pageIndex > 0}
		{hasNext}
		isFetchingNext={listQuery.isFetchingNextPage}
		isNextError={listQuery.isFetchNextPageError && pageIndex === pages.length - 1}
		onPrev={() => updateParams({ page: pageIndex }, { pageTurn: true })}
		onNext={goNext}
	/>
</section>
