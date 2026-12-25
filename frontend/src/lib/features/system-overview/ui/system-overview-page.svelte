<script lang="ts">
	import { STAFF_SYSTEM_OVERVIEW_I18N } from '$lib/constants/i18n/staff-system-overview';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { Alert, AlertDescription, AlertTitle } from '$lib/components/ui/alert';
	import StaffPageShell from '$lib/components/staff-page-shell.svelte';
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import {
		defaultMovementDateRange,
		overviewFiltersSchema,
		type OverviewFilters
	} from '../domain/schemas';
	import {
		useOverviewSummary,
		useOverviewSites,
		useOverviewOrigin,
		useOverviewDemographics
	} from '../application/queries';
	import OverviewFilterBar from './overview-filter-bar.svelte';
	import OverviewSiteKindStrip from './overview-site-kind-strip.svelte';
	import OverviewPhaseStrip from './overview-phase-strip.svelte';
	import OverviewOriginSection from './overview-origin-section.svelte';
	import OverviewDemographicsSection from './overview-demographics-section.svelte';
	import OverviewSitesSection from './overview-sites-section.svelte';

	const t = $derived(getTranslation(STAFF_SYSTEM_OVERVIEW_I18N, langState.current));

	const defaultRange = defaultMovementDateRange();
	let filters = $state<OverviewFilters>(
		overviewFiltersSchema.parse({
			movement_from: defaultRange.from,
			movement_to: defaultRange.to
		})
	);

	const summaryQuery = useOverviewSummary(() => filters);
	// Site-kind cards are fleet-wide totals: deliberately NOT driven by the filter bar.
	const siteKindSummaryQuery = useOverviewSummary(() => ({}));
	const SITES_PAGE_SIZE = 20;
	let sitesOffset = $state(0);
	const sitesQuery = useOverviewSites(() => ({
		...filters,
		limit: SITES_PAGE_SIZE,
		offset: sitesOffset
	}));
	const ORIGIN_PAGE_SIZE = 20;
	let originOffset = $state(0);
	const originQuery = useOverviewOrigin(() => ({
		...filters,
		limit: ORIGIN_PAGE_SIZE,
		offset: originOffset
	}));
	const demographicsQuery = useOverviewDemographics(() => filters);

	const isError = $derived(
		summaryQuery.isError ||
			summaryQuery.data?.unassigned_members === null ||
			siteKindSummaryQuery.isError ||
			sitesQuery.isError ||
			originQuery.isError ||
			demographicsQuery.isError
	);
</script>

<StaffPageShell title={t.pageTitle} description={t.pageDescription}>
	<OverviewSiteKindStrip
		summary={siteKindSummaryQuery.data}
		loading={siteKindSummaryQuery.isPending}
	/>

	{#if isError}
		<Alert variant="destructive">
			<AlertCircle class="h-4 w-4" />
			<AlertTitle>{t.errorTitle}</AlertTitle>
			<AlertDescription>{t.errorBody}</AlertDescription>
		</Alert>
	{/if}

	<OverviewPhaseStrip summary={summaryQuery.data} loading={summaryQuery.isPending} />

	<OverviewFilterBar
		{filters}
		showSearch={false}
		showPublicVisibilityFilter={true}
		onChange={(next) => {
			filters = next;
			sitesOffset = 0; // any filter change restarts the site table on page 1 (#1502)
			originOffset = 0;
		}}
	/>

	<OverviewSitesSection
		sites={sitesQuery.data?.sites}
		total={sitesQuery.data?.total}
		hiddenTotal={sitesQuery.data?.hidden_total}
		limit={SITES_PAGE_SIZE}
		offset={sitesQuery.isPlaceholderData ? sitesOffset : (sitesQuery.data?.offset ?? sitesOffset)}
		onOffsetChange={(next) => (sitesOffset = next)}
		loading={sitesQuery.isPending}
		failed={sitesQuery.isError}
		stale={sitesQuery.isPlaceholderData}
		movementFrom={filters.movement_from ?? defaultRange.from}
		movementTo={filters.movement_to ?? defaultRange.to}
		onMovementRangeChange={(next) => {
			filters = { ...filters, ...next };
			sitesOffset = 0;
		}}
	/>

	<div class="grid grid-cols-1 gap-6 lg:grid-cols-2">
		<OverviewOriginSection
			buckets={originQuery.data?.buckets}
			total={originQuery.data?.total}
			limit={ORIGIN_PAGE_SIZE}
			offset={originQuery.isPlaceholderData
				? originOffset
				: (originQuery.data?.offset ?? originOffset)}
			onOffsetChange={(next) => (originOffset = next)}
			loading={originQuery.isPending}
			failed={originQuery.isError}
			stale={originQuery.isPlaceholderData}
		/>
		<OverviewDemographicsSection
			age_groups={demographicsQuery.data?.age_groups}
			countries={demographicsQuery.data?.countries}
			age_by_country={demographicsQuery.data?.age_by_country}
			loading={demographicsQuery.isPending}
			failed={demographicsQuery.isError}
		/>
	</div>
</StaffPageShell>
