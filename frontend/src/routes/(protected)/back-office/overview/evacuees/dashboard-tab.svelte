<script lang="ts">
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Alert, AlertDescription, AlertTitle } from '$lib/components/ui/alert';
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import Users from '@lucide/svelte/icons/users';
	import Globe from '@lucide/svelte/icons/globe';
	import * as Dialog from '$lib/components/ui/dialog/index.js';

	import {
		useDashboardOccupancy,
		useDashboardDemographics,
		registrationRangeParams,
		DEFAULT_REGISTRATION_RANGE_PRESET,
		type RegistrationRangePreset
	} from '$lib/features/dashboard';
	import { ConsulateExportButton, DashboardExportButton } from '$lib/features/data-export';
	import { bangkokToday } from '$lib/utils/date';

	import DashboardKpiCards from './dashboard-kpi-cards.svelte';
	import DashboardRegistrationCard from './dashboard-registration-card.svelte';
	import DashboardAgeChart from './dashboard-age-chart.svelte';
	import DashboardNationalityList from './dashboard-nationality-list.svelte';
	import DashboardStationTimesSection from './dashboard-station-times-section.svelte';
	import DashboardZoneOccupancyCard from './dashboard-zone-occupancy-card.svelte';

	let { shelterCode }: { shelterCode: string } = $props();

	// KPIs and demographics — keyed via dashboardKeys so the cache stays consistent with the
	// shelter-list occupancy cell. The registration chart owns its query, range and loading
	// state, so changing its range never blanks these cards (CR-170 FR-6).
	const occupancyQuery = useDashboardOccupancy(() => shelterCode);
	const demographicsQuery = useDashboardDemographics(() => shelterCode);

	// Branch on `status`, not the isPending/isError flags: those alone never re-render the cards
	// once both queries settle, leaving the skeleton up until a refresh (#1114, same as #1313).
	const status = $derived.by(() => {
		const occ = occupancyQuery.status;
		const demo = demographicsQuery.status;
		if (occ === 'error' || demo === 'error') return 'error';
		if (occ === 'pending' || demo === 'pending') return 'pending';
		return 'success';
	});

	// Date range shared by the registration chart and the station-times section (CR-170 / CR-192).
	// The page keys this tab per shelter, so it resets when the shelter changes.
	const today = bangkokToday();
	let rangePreset = $state<RegistrationRangePreset>(DEFAULT_REGISTRATION_RANGE_PRESET);
	let customRange = $state<{ from: string; to: string } | undefined>();
	const rangeParams = $derived(registrationRangeParams(rangePreset, today, customRange));
</script>

<div class="space-y-4 p-4 sm:p-6">
	<div class="flex justify-end">
		<DashboardExportButton {shelterCode} params={rangeParams} />
	</div>

	{#if status === 'error'}
		<Alert variant="destructive">
			<AlertCircle class="h-4 w-4" />
			<AlertTitle>เกิดข้อผิดพลาด</AlertTitle>
			<AlertDescription>ไม่สามารถโหลดข้อมูลสถิติได้ กรุณาลองใหม่อีกครั้ง</AlertDescription>
		</Alert>
	{:else if status === 'pending'}
		<Skeleton class="h-40 w-full" />
	{:else if occupancyQuery.data}
		<DashboardKpiCards occupancy={occupancyQuery.data} />
	{/if}

	<DashboardZoneOccupancyCard {shelterCode} />

	<DashboardRegistrationCard
		{shelterCode}
		bind:preset={rangePreset}
		bind:customRange
		params={rangeParams}
	/>

	{#if status === 'pending'}
		<div class="grid min-w-0 grid-cols-1 gap-6 md:grid-cols-2">
			<Skeleton class="h-[300px] w-full" />
			<Skeleton class="h-[300px] w-full" />
		</div>
	{:else if status === 'success'}
		<div class="grid min-w-0 grid-cols-1 gap-6 md:grid-cols-2">
			<!-- Age Range -->
			<div class="min-w-0 rounded-xl border bg-card p-4 shadow-sm sm:p-6">
				<div class="mb-4 flex items-center gap-2">
					<Users class="h-4 w-4 text-primary" />
					<h3 class="leading-none font-semibold tracking-tight">ช่วงอายุผู้เข้าพักทั้งหมด</h3>
				</div>
				{#if demographicsQuery.data}
					<DashboardAgeChart data={demographicsQuery.data.age_groups} />
				{/if}
			</div>

			<!-- Nationality Top 5 -->
			<div
				class="flex min-w-0 flex-col justify-between rounded-xl border bg-card p-4 shadow-sm sm:p-6"
			>
				<div>
					<div class="mb-4 flex items-center gap-2">
						<Globe class="h-4 w-4 text-primary" />
						<h3 class="leading-none font-semibold tracking-tight">ประเทศผู้เข้าพัก</h3>
					</div>
					{#if demographicsQuery.data}
						<DashboardNationalityList data={demographicsQuery.data.countries} />
					{/if}
				</div>
				<div class="mt-6 flex flex-col gap-2">
					<ConsulateExportButton {shelterCode} />
					<Dialog.Root>
						<Dialog.Trigger
							class="w-full rounded-md border border-input bg-background py-2 text-sm font-medium text-foreground hover:bg-accent hover:text-accent-foreground"
						>
							ดูประเทศทั้งหมด
						</Dialog.Trigger>
						<Dialog.Content class="max-h-[85vh] overflow-y-auto sm:max-w-[500px]">
							<Dialog.Header>
								<Dialog.Title>ประเทศทั้งหมด</Dialog.Title>
							</Dialog.Header>
							<div class="py-4">
								{#if demographicsQuery.data}
									<DashboardNationalityList
										data={demographicsQuery.data.countries}
										limit={null}
										enableSearch={true}
									/>
								{/if}
							</div>
						</Dialog.Content>
					</Dialog.Root>
				</div>
			</div>
		</div>
	{/if}

	<DashboardStationTimesSection {shelterCode} params={rangeParams} />
</div>
